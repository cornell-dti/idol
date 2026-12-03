import type { Request } from 'express';
import AttendanceDao from '../dao/AttendanceDao';
import PermissionsManager from '../utils/permissionsManager';
import { BadRequestError, PermissionError } from '../utils/errors';

type Handler = (req: Request, user: IdolMember) => Promise<Record<string, unknown>>;
const adminOnly =
  (handler: Handler): Handler =>
  async (req, user) => {
    if (!(await PermissionsManager.isAdmin(user)))
      throw new PermissionError('Attendance requires admin access.');
    return handler(req, user);
  };

export const listSemesters: Handler = async () => ({
  semesters: await AttendanceDao.listSemesters()
});
export const createSemester = adminOnly(async (req) => ({
  semester: await AttendanceDao.createSemester(req.body ?? {})
}));
export const getSummary = adminOnly(async (req) => ({
  summary: await AttendanceDao.summary(req.params.id)
}));
export const updateSemester = adminOnly(async (req) => ({
  semester: await AttendanceDao.updateSemester(req.params.id, req.body ?? {})
}));
export const createEvent = adminOnly(async (req, user) => ({
  event: await AttendanceDao.createEvent(req.body ?? {}, user.netid)
}));
export const updateEvent = adminOnly(async (req, user) => ({
  event: await AttendanceDao.updateEvent(req.params.id, req.body ?? {}, user.netid)
}));
export const checkIn: Handler = async (req, user) => ({
  event: await AttendanceDao.record(req.params.id, user.netid, user.netid, {
    checkIn: req.body ?? {}
  })
});
export const getRoster = adminOnly(async (req) => ({
  roster: await AttendanceDao.roster(req.params.id)
}));
export const editMember = adminOnly(async (req, user) => {
  const event = await AttendanceDao.record(req.params.id, req.params.userId, user.netid, {
    edit: req.body ?? {}
  });
  const { members } = await AttendanceDao.summary(event.semesterId);
  return { member: members.find((m) => m.netId === req.params.userId) };
});
export const getMyAttendance: Handler = async (req, user) => {
  if (typeof req.query.semesterId !== 'string')
    throw new BadRequestError('A semester ID is required.');
  return { attendance: await AttendanceDao.mine(req.query.semesterId, user.netid) };
};
