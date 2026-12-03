import type {
  AttendanceSemester,
  AttendanceEvent,
  AttendanceSummary,
  AttendanceRoster,
  AttendanceRosterMember,
  MemberAttendance,
  CreateSemesterInput,
  CreateEventInput,
  UpdateEventInput,
  CheckInInput,
  UpdateMemberAttendanceInput
} from 'common-types/attendance';
import { backendURL } from '../environment';
import APIWrapper from './APIWrapper';

export type {
  AttendanceSemester,
  AttendanceEventStatus,
  AttendanceMemberStatus,
  AttendanceEvent,
  AttendanceSummary,
  AttendanceRosterMember,
  AttendanceRoster,
  MemberAttendance,
  CreateSemesterInput,
  CreateEventInput,
  UpdateEventInput,
  AttendanceLocation,
  CheckInInput,
  UpdateMemberAttendanceInput
} from 'common-types/attendance';

export class AttendanceAPI {
  static async listSemesters(): Promise<AttendanceSemester[]> {
    const { data } = await APIWrapper.get(`${backendURL}/attendance/semesters`);
    if (data?.error || !Array.isArray(data?.semesters)) {
      throw new Error(data?.error || 'Could not load attendance semesters.');
    }
    return data.semesters;
  }

  static async createSemester(input: CreateSemesterInput): Promise<AttendanceSemester> {
    const { data } = await APIWrapper.post(`${backendURL}/attendance/semesters`, input);
    if (data?.error || !data?.semester) {
      throw new Error(data?.error || 'Could not create the semester.');
    }
    return data.semester;
  }

  static async updateSemester(
    semesterId: string,
    input: Partial<CreateSemesterInput>
  ): Promise<AttendanceSemester> {
    const { data } = await APIWrapper.patch(
      `${backendURL}/attendance/semesters/${encodeURIComponent(semesterId)}`,
      input
    );
    if (data?.error || !data?.semester)
      throw new Error(data?.error || 'Could not update the semester.');
    return data.semester;
  }

  static async getSummary(semesterId: string): Promise<AttendanceSummary> {
    const { data } = await APIWrapper.get(
      `${backendURL}/attendance/semesters/${semesterId}/summary`
    );
    if (data?.error || !data?.summary) {
      throw new Error(data?.error || 'Could not load the attendance summary.');
    }
    return data.summary;
  }

  static async createEvent(input: CreateEventInput): Promise<AttendanceEvent> {
    const { data } = await APIWrapper.post(`${backendURL}/attendance/events`, input);
    if (data?.error || !data?.event) {
      throw new Error(data?.error || 'Could not create the event.');
    }
    return data.event;
  }

  static async updateEvent(eventId: string, input: UpdateEventInput): Promise<AttendanceEvent> {
    const { data } = await APIWrapper.patch(`${backendURL}/attendance/events/${eventId}`, input);
    if (data?.error || !data?.event) {
      throw new Error(data?.error || 'Could not update the event.');
    }
    return data.event;
  }

  static async checkIn(eventId: string, input: CheckInInput): Promise<AttendanceEvent> {
    const { data } = await APIWrapper.post(
      `${backendURL}/attendance/events/${eventId}/check-in`,
      input
    );
    if (data?.error || !data?.event) {
      throw new Error(data?.error || 'Could not check in.');
    }
    return data.event;
  }

  static async getRoster(eventId: string): Promise<AttendanceRoster> {
    const { data } = await APIWrapper.get(`${backendURL}/attendance/events/${eventId}/roster`);
    if (data?.error || !data?.roster) {
      throw new Error(data?.error || 'Could not load the roster.');
    }
    return data.roster;
  }

  static async updateMemberAttendance(
    eventId: string,
    userId: string,
    input: UpdateMemberAttendanceInput
  ): Promise<AttendanceRosterMember> {
    const { data } = await APIWrapper.patch(
      `${backendURL}/attendance/events/${eventId}/members/${userId}`,
      input
    );
    if (data?.error || !data?.member) {
      throw new Error(data?.error || 'Could not update member attendance.');
    }
    return data.member;
  }

  static async getMyAttendance(semesterId: string): Promise<MemberAttendance> {
    const { data } = await APIWrapper.get(
      `${backendURL}/attendance/me?semesterId=${encodeURIComponent(semesterId)}`
    );
    if (data?.error || !data?.attendance) {
      throw new Error(data?.error || 'Could not load your attendance.');
    }
    return data.attendance;
  }
}
