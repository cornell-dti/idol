import { randomBytes, createHash, timingSafeEqual } from 'crypto';
import type {
  AttendanceEvent,
  AttendanceLocation,
  AttendanceSemester,
  AttendanceRosterMember,
  AttendanceMemberStatus,
  AttendanceSummary,
  MemberAttendance,
  CreateSemesterInput,
  CreateEventInput,
  UpdateEventInput,
  CheckInInput,
  UpdateMemberAttendanceInput
} from 'common-types/attendance';
import { db, memberCollection } from '../firebase';
import { BadRequestError, NotFoundError, PermissionError } from '../utils/errors';

const semesters = db.collection('attendance_semesters');
const events = db.collection('attendance_events');
const records = db.collection('event_attendance');
type StoredEvent = AttendanceEvent & { codeWordHash?: string; location?: AttendanceLocation };
type Row = Pick<AttendanceRosterMember, 'netId' | 'name' | 'role'>;
type Entry = {
  eventId: string;
  semesterId: string;
  userId: string;
  status: AttendanceMemberStatus;
  source: 'code_word' | 'admin' | 'close';
  updatedBy: string;
  updatedAt: string;
  note?: string;
};

function required<T>(snapshot: FirebaseFirestore.DocumentSnapshot): T {
  if (!snapshot.exists) throw new NotFoundError('Attendance resource not found.');
  return snapshot.data() as T;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(value))
    throw new BadRequestError('Invalid attendance identifier.');
  return value;
}
function label(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 512)
    throw new BadRequestError(`Invalid ${field}.`);
  return value.trim();
}
function date(value: string) {
  const parsed = new Date(value);
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    throw new BadRequestError('Expected a valid YYYY-MM-DD date.');
  return value;
}
function eventDate(value: string, semester: AttendanceSemester) {
  if (date(value) < semester.startDate || value > semester.endDate)
    throw new BadRequestError('Event date is outside the semester.');
  return value;
}
function withActiveSemester(semester: AttendanceSemester) {
  const today = new Date().toISOString().slice(0, 10);
  return { ...semester, isActive: semester.startDate <= today && today <= semester.endDate };
}
function publicEvent({ codeWordHash, location, ...event }: StoredEvent): AttendanceEvent {
  return event;
}
function hash(eventId: string, word: string) {
  return createHash('sha256').update(`${eventId}:${word.trim().toLowerCase()}`).digest();
}
function rosterRef(semesterId: string) {
  return semesters.doc(semesterId).collection('metadata').doc('roster');
}
function coordinates(point?: AttendanceLocation): AttendanceLocation {
  const { latitude, longitude } = point ?? {};
  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180
  )
    throw new BadRequestError('A valid check-in location is required.');
  return { latitude, longitude };
}
function checkLocation(input: CheckInInput, location?: AttendanceLocation) {
  const { latitude, longitude } = coordinates(input);
  const { latitude: lat, longitude: lon } = coordinates(location);
  const rad = Math.PI / 180;
  const a =
    Math.sin(((latitude - lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(latitude * rad) * Math.sin(((longitude - lon) * rad) / 2) ** 2;
  if (12742000 * Math.asin(Math.sqrt(Math.min(1, a))) > 100)
    throw new PermissionError('Check in at the all-hands location.');
}

export default class AttendanceDao {
  static async listSemesters() {
    return (await semesters.orderBy('startDate', 'desc').get()).docs.map((d) =>
      withActiveSemester(required<AttendanceSemester>(d))
    );
  }

  static async createSemester(input: CreateSemesterInput) {
    const name = label(input.name, 'semester name');
    const startDate = date(input.startDate);
    const endDate = date(input.endDate);
    if (startDate > endDate) throw new BadRequestError('Semester ends before it starts.');
    const ref = semesters.doc();
    const now = new Date().toISOString();
    const semester: AttendanceSemester = {
      id: ref.id,
      name,
      startDate,
      endDate,
      isActive: startDate <= now.slice(0, 10) && now.slice(0, 10) <= endDate,
      createdAt: now,
      updatedAt: now
    };
    const members: Row[] = (await memberCollection.get()).docs.map((d) => {
      const m = d.data();
      return { netId: m.netid, name: `${m.firstName} ${m.lastName}`, role: m.role };
    });
    const batch = db.batch();
    batch.create(ref, semester);
    batch.create(rosterRef(ref.id), { members });
    await batch.commit();
    return semester;
  }

  static async updateSemester(semesterId: string, input: Partial<CreateSemesterInput>) {
    const ref = semesters.doc(id(semesterId));
    return db.runTransaction(async (tx) => {
      const previous = required<AttendanceSemester>(await tx.get(ref));
      const semester = withActiveSemester({
        ...previous,
        name: input.name === undefined ? previous.name : label(input.name, 'semester name'),
        startDate: input.startDate === undefined ? previous.startDate : date(input.startDate),
        endDate: input.endDate === undefined ? previous.endDate : date(input.endDate),
        updatedAt: new Date().toISOString()
      });
      if (semester.startDate > semester.endDate)
        throw new BadRequestError('Semester ends before it starts.');
      if (semester.startDate !== previous.startDate || semester.endDate !== previous.endDate) {
        const existing = await tx.get(events.where('semesterId', '==', semesterId));
        existing.docs.forEach((d) => eventDate(required<StoredEvent>(d).date, semester));
      }
      tx.set(ref, semester);
      return semester;
    });
  }

  static async createEvent(input: CreateEventInput, admin: string) {
    return db.runTransaction(async (tx) => {
      const semester = required<AttendanceSemester>(
        await tx.get(semesters.doc(id(input.semesterId)))
      );
      const ref = events.doc();
      const now = new Date().toISOString();
      const event: AttendanceEvent = {
        id: ref.id,
        semesterId: semester.id,
        date: eventDate(input.date, semester),
        label: label(input.label, 'event label'),
        status: 'scheduled',
        createdBy: admin,
        createdAt: now,
        updatedAt: now
      };
      tx.create(ref, event);
      return event;
    });
  }

  static async updateEvent(eventId: string, input: UpdateEventInput, actor: string) {
    const ref = events.doc(id(eventId));
    return db.runTransaction(async (tx) => {
      const event = required<StoredEvent>(await tx.get(ref));
      const status = input.status === undefined ? event.status : input.status;
      if (
        status !== event.status &&
        !(
          (event.status === 'scheduled' && (status === 'open' || status === 'cancelled')) ||
          (event.status === 'open' && (status === 'closed' || status === 'cancelled')) ||
          (event.status === 'closed' && (status === 'open' || status === 'cancelled'))
        )
      )
        throw new BadRequestError(
          `Invalid attendance event transition: cannot change from "${event.status}" to "${status}".`
        );
      if (input.codeWord !== undefined && status !== 'open')
        throw new BadRequestError('Open attendance to set a code word.');
      if (input.date !== undefined)
        event.date = eventDate(input.date, required(await tx.get(semesters.doc(event.semesterId))));
      if (input.label !== undefined) event.label = label(input.label, 'event label');
      const now = new Date().toISOString();
      let codeWord: string | undefined;
      if (status === 'open' && (event.status !== status || input.codeWord !== undefined)) {
        codeWord =
          input.codeWord === undefined
            ? randomBytes(5).toString('hex')
            : label(input.codeWord, 'code word');
        event.codeWordHash = hash(event.id, codeWord).toString('hex');
      }
      if (status === 'open' && event.status !== 'open') {
        event.openedAt = now;
        delete event.closedAt;
        event.location = coordinates(input.location);
        const concurrent = await tx.get(events.where('semesterId', '==', event.semesterId));
        if (concurrent.docs.some((d) => d.data().status === 'open'))
          throw new BadRequestError('Another attendance session is open.');
      }
      if (status !== 'open') {
        delete event.codeWordHash;
        delete event.location;
      }
      if (status === 'closed' && event.status !== status) {
        const roster = required<{ members: Row[] }>(await tx.get(rosterRef(event.semesterId)));
        const existing = await tx.get(records.where('eventId', '==', eventId));
        const marked = new Set(existing.docs.map((d) => d.data().userId));
        for (const member of roster.members) {
          if (!marked.has(member.netId)) {
            const absence: Entry = {
              eventId,
              semesterId: event.semesterId,
              userId: member.netId,
              status: 'absent',
              source: 'close',
              updatedBy: actor,
              updatedAt: now
            };
            tx.create(records.doc(`${eventId}_${member.netId}`), absence);
          }
        }
        event.closedAt = now;
      }
      event.status = status;
      event.updatedAt = now;
      tx.set(ref, event);
      return { ...publicEvent(event), codeWord };
    });
  }

  static async record(
    eventId: string,
    netId: string,
    actor: string,
    action: { edit: UpdateMemberAttendanceInput } | { checkIn: CheckInInput }
  ) {
    const ref = events.doc(id(eventId));
    const recordRef = records.doc(`${ref.id}_${id(netId)}`);
    return db.runTransaction(async (tx) => {
      const event = required<StoredEvent>(await tx.get(ref));
      const roster = required<{ members: Row[] }>(await tx.get(rosterRef(event.semesterId)));
      if (!roster.members.some((m) => m.netId === netId))
        throw new PermissionError('Member is outside this semester roster.');
      const previous = (await tx.get(recordRef)).data() as Entry | undefined;
      const entry: Entry = {
        eventId,
        semesterId: event.semesterId,
        userId: netId,
        status: 'present',
        source: 'code_word',
        updatedBy: actor,
        updatedAt: new Date().toISOString()
      };
      if ('checkIn' in action) {
        if (event.status !== 'open' || !event.codeWordHash)
          throw new BadRequestError('Attendance is not open.');
        if (
          !timingSafeEqual(
            hash(eventId, label(action.checkIn.codeWord, 'code word')),
            Buffer.from(event.codeWordHash, 'hex')
          )
        )
          throw new PermissionError('Incorrect code word.');
        checkLocation(action.checkIn, event.location);
        if (previous?.status === 'present') return publicEvent(event);
        if (previous?.source === 'admin')
          throw new PermissionError('Contact an admin to change your attendance.');
      } else {
        const { status, note } = action.edit;
        if (event.status === 'cancelled' || !['present', 'absent', 'excused'].includes(status))
          throw new BadRequestError('Invalid attendance edit.');
        if (note !== undefined && (typeof note !== 'string' || note.length > 2000))
          throw new BadRequestError('Invalid note.');
        Object.assign(entry, { status, source: 'admin', note: note?.trim() });
        tx.create(db.collection('attendance_edits').doc(), {
          ...entry,
          previousStatus: previous?.status ?? null
        });
      }
      tx.set(recordRef, entry);
      return publicEvent(event);
    });
  }

  static async semesterEvents(semesterId: string) {
    const snapshot = await events.where('semesterId', '==', id(semesterId)).get();
    return snapshot.docs
      .map((d) => publicEvent(required<StoredEvent>(d)))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  static async summary(semesterId: string): Promise<AttendanceSummary> {
    const ref = semesters.doc(id(semesterId));
    const [doc, semesterEvents, roster, entries] = await Promise.all([
      ref.get(),
      this.semesterEvents(ref.id),
      rosterRef(ref.id).get(),
      records.where('semesterId', '==', ref.id).get()
    ]);
    const members = required<{ members: Row[] }>(roster).members.map(
      (m): AttendanceRosterMember => ({ ...m, absences: 0, attendanceByEventId: {} })
    );
    const byId = new Map(members.map((m) => [m.netId, m]));
    const counted = new Set(
      semesterEvents.filter((e) => e.status !== 'cancelled').map((e) => e.id)
    );
    const presentCountByEventId: Record<string, number> = Object.fromEntries(
      semesterEvents.map((e) => [e.id, 0])
    );
    let presentCount = 0;
    let absentCount = 0;
    entries.docs.forEach((d) => {
      const entry = required<Entry>(d);
      const member = byId.get(entry.userId);
      if (!member) return;
      member.attendanceByEventId[entry.eventId] = entry.status;
      if (!counted.has(entry.eventId)) return;
      if (entry.status === 'present') {
        presentCount += 1;
        presentCountByEventId[entry.eventId] += 1;
      }
      if (entry.status === 'absent') {
        absentCount += 1;
        member.absences += 1;
      }
    });
    return {
      semester: withActiveSemester(required(doc)),
      events: semesterEvents,
      members,
      memberCount: members.length,
      presentCount,
      presentCountByEventId,
      averageAttendance:
        presentCount + absentCount ? (100 * presentCount) / (presentCount + absentCount) : 0,
      membersWithThreeOrMoreAbsences: members.filter((m) => m.absences >= 3).length
    };
  }

  static async roster(eventId: string) {
    const event = publicEvent(required(await events.doc(id(eventId)).get()));
    const { members } = await this.summary(event.semesterId);
    return { events: [event], members };
  }

  static async mine(semesterId: string, netId: string): Promise<MemberAttendance> {
    const [doc, semesterEvents] = await Promise.all([
      semesters.doc(id(semesterId)).get(),
      this.semesterEvents(semesterId)
    ]);
    const semester = withActiveSemester(required(doc));
    const totals = { present: 0, absent: 0, excused: 0 };
    const history = await Promise.all(
      semesterEvents.map(async (event) => {
        const entry = (await records.doc(`${event.id}_${id(netId)}`).get()).data() as
          | Entry
          | undefined;
        const status = event.status === 'cancelled' ? null : entry?.status ?? null;
        if (status) totals[status] += 1;
        return { event, status, note: entry?.note };
      })
    );
    return { semester, totals, history };
  }
}
