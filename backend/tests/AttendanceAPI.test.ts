import type { Request } from 'express';
import axios from 'axios';
import * as api from '../src/API/attendanceAPI';
import { db, memberCollection, adminCollection } from '../src/firebase';
import AttendanceDao from '../src/dao/AttendanceDao';
import { BadRequestError, PermissionError } from '../src/utils/errors';

jest.mock('../src/firebase', () => {
  if (process.env.ATTENDANCE_EMULATOR_TEST === '1') {
    if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? ''))
      throw new Error('Expected local emulator');
    const { Firestore } = jest.requireActual('@google-cloud/firestore');
    const emulator = new Firestore({
      projectId: 'demo-attendance',
      ignoreUndefinedProperties: true
    });
    return {
      db: emulator,
      memberCollection: emulator.collection('members'),
      adminCollection: emulator.collection('admins')
    };
  }
  const store = new Map();
  let sequence = 0;
  const nextId = () => {
    sequence += 1;
    return String(sequence);
  };
  const snap = (key: string) => ({
    exists: store.has(key),
    data: () => JSON.parse(JSON.stringify(store.get(key) ?? null))
  });
  const collection = (path: string) => ({
    doc: (id = nextId()) => ({
      id,
      path: `${path}/${id}`,
      get: async () => snap(`${path}/${id}`),
      create: async (value: unknown) => store.set(`${path}/${id}`, value),
      collection: (child: string) => collection(`${path}/${id}/${child}`)
    }),
    where: (field: string, op: string, value: unknown) => ({
      get: async () => ({
        docs: Array.from(store)
          .filter(([key, v]) => key.startsWith(`${path}/`) && v[field] === value)
          .map(([key]) => snap(key))
      })
    })
  });
  const writes = {
    get: (ref) => ref.get(),
    set: (ref, v) => store.set(ref.path, v),
    create: (ref, v) => store.set(ref.path, v),
    commit: async () => {}
  };
  return {
    adminCollection: {
      doc: (email: string) => ({
        get: async () => ({ data: () => (email === 'admin1@cornell.edu' ? {} : undefined) })
      })
    },
    db: { collection, batch: () => writes, runTransaction: (fn) => fn(writes) },
    memberCollection: {
      get: async () => ({
        docs: ['abc1', 'abc2', 'abc3', 'abc4'].map((netid) => ({
          data: () => ({ netid, firstName: 'Test', lastName: netid, role: 'dev' })
        }))
      })
    }
  };
});

test('authenticated attendance lifecycle, private history, and audited corrections', async () => {
  const admin = { netid: 'admin1', email: 'admin1@cornell.edu' } as IdolMember;
  const member = { netid: 'abc1', email: 'abc1@cornell.edu' } as IdolMember;
  if (process.env.ATTENDANCE_EMULATOR_TEST === '1') {
    await adminCollection.doc(admin.email).set({ admin: true });
    await Promise.all(
      ['abc1', 'abc2', 'abc3', 'abc4'].map((netid) =>
        memberCollection
          .doc(`${netid}@cornell.edu`)
          .set({ netid, firstName: 'Test', lastName: netid, role: 'dev' } as IdolMember)
      )
    );
  }
  const semester = await AttendanceDao.createSemester({
    name: 'Fall',
    startDate: '2026-08-01',
    endDate: '2026-12-31'
  });
  const event = await AttendanceDao.createEvent(
    { semesterId: semester.id, date: '2026-10-10', label: 'All hands' },
    admin.netid
  );
  const req = {
    params: { id: event.id },
    body: { status: 'open', codeWord: 'Waffle', location: { latitude: 42, longitude: -76 } }
  } as unknown as Request;
  await expect(api.updateEvent(req, member)).rejects.toBeInstanceOf(PermissionError);
  await expect(api.updateEvent(req, admin)).resolves.toMatchObject({
    event: { codeWord: 'Waffle' }
  });

  req.body = { codeWord: 'wrong', latitude: 42, longitude: -76 };
  await expect(api.checkIn(req, member)).rejects.toBeInstanceOf(PermissionError);
  req.body = { codeWord: ' WAFFLE ', latitude: 42.00091, longitude: -76 };
  await expect(api.checkIn(req, member)).rejects.toBeInstanceOf(PermissionError);
  req.body = { codeWord: ' WAFFLE ', latitude: 42.00089, longitude: -76, userId: 'abc2' };
  await api.checkIn(req, member);
  await api.checkIn(req, member);
  expect((await AttendanceDao.summary(semester.id)).presentCount).toBe(1);
  expect((await AttendanceDao.mine(semester.id, 'abc2')).history[0].status).toBeNull();
  if (process.env.ATTENDANCE_EMULATOR_TEST === '1') {
    const url = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-attendance/databases/(default)/documents/`;
    await Promise.all(
      [
        `attendance_events/${event.id}`,
        `attendance_semesters/${semester.id}/metadata/roster`,
        `event_attendance/${event.id}_abc1`,
        'attendance_edits/example'
      ].map(async (path) => {
        const claims = {
          sub: 'abc1',
          user_id: 'abc1',
          aud: 'demo-attendance',
          iss: 'https://securetoken.google.com/demo-attendance',
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600
        };
        const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
        const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`;
        const config = {
          headers: { Authorization: `Bearer ${token}` },
          validateStatus: () => true
        };
        expect((await axios.get(url + path, config)).status).toBe(403);
        expect((await axios.patch(url + path, { fields: {} }, config)).status).toBe(403);
      })
    );
  }
  const mine = await AttendanceDao.mine(semester.id, member.netid);
  expect(mine.history[0].event).not.toHaveProperty('codeWordHash');
  req.body = { codeWord: 'waffle', latitude: 42, longitude: -76 };
  await api.checkIn(req, { ...member, netid: 'abc4', email: 'abc4@cornell.edu' });
  req.params.userId = member.netid;
  req.body = { status: 'absent', note: 'Correction' };
  await api.editMember(req, admin);
  expect((await AttendanceDao.summary(semester.id)).members[0].absences).toBe(1);
  req.params.userId = 'abc3';
  req.body = { status: 'excused' };
  await api.editMember(req, admin);
  req.body = { status: 'closed' };
  await api.updateEvent(req, admin);
  await api.updateEvent(req, admin);
  expect(
    await api.getMyAttendance({ query: { semesterId: semester.id } } as unknown as Request, {
      ...member,
      netid: 'abc4'
    })
  ).toMatchObject({ attendance: { totals: { present: 1 } } });
  if (process.env.ATTENDANCE_EMULATOR_TEST === '1') {
    const edits = await db.collection('attendance_edits').where('eventId', '==', event.id).get();
    expect(edits.docs.map((d) => d.data())).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          updatedBy: admin.netid,
          userId: member.netid,
          note: 'Correction',
          previousStatus: 'present'
        })
      ])
    );
  }
  expect((await AttendanceDao.mine(semester.id, 'abc2')).totals.absent).toBe(1);
  expect((await AttendanceDao.mine(semester.id, 'abc3')).totals.excused).toBe(1);
  await expect(api.checkIn(req, member)).rejects.toBeInstanceOf(BadRequestError);
  req.body = { status: 'open', codeWord: 'pancake', location: { latitude: 43, longitude: -76 } };
  await api.updateEvent(req, admin);
  req.body = { codeWord: 'waffle', latitude: 43, longitude: -76 };
  const lateMember = { ...member, netid: 'abc2' };
  await expect(api.checkIn(req, lateMember)).rejects.toBeInstanceOf(PermissionError);
  req.body.codeWord = 'pancake';
  await api.checkIn(req, lateMember);
  await expect(api.checkIn(req, member)).rejects.toBeInstanceOf(PermissionError);
  await AttendanceDao.updateEvent(event.id, { status: 'closed' }, admin.netid);
  expect((await AttendanceDao.mine(semester.id, 'abc2')).totals.present).toBe(1);
  expect((await AttendanceDao.mine(semester.id, 'abc3')).totals.excused).toBe(1);
  await AttendanceDao.updateEvent(event.id, { status: 'cancelled' }, admin.netid);
  expect((await AttendanceDao.mine(semester.id, member.netid)).totals.absent).toBe(0);
});
afterAll(async () => {
  if (process.env.ATTENDANCE_EMULATOR_TEST === '1') await db.terminate();
});
