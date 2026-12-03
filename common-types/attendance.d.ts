export type AttendanceSemester = {
  id: string;
  name: string;
  isActive: boolean;
  startDate: string;
  endDate: string;
  createdAt: string;
  updatedAt: string;
};

export type AttendanceEventStatus = 'scheduled' | 'open' | 'closed' | 'cancelled';
export type AttendanceMemberStatus = 'present' | 'absent' | 'excused';

export type AttendanceEvent = {
  id: string;
  semesterId: string;
  date: string;
  label: string;
  status: AttendanceEventStatus;
  codeWord?: string;
  createdBy: string;
  createdAt: string;
  openedAt?: string;
  closedAt?: string;
  updatedAt: string;
  attendanceByNetId?: Record<string, AttendanceMemberStatus>;
};

export type AttendanceSummary = {
  semester: AttendanceSemester;
  events: AttendanceEvent[];
  memberCount: number;
  presentCount: number;
  presentCountByEventId: Record<string, number>;
  members: AttendanceRosterMember[];
  averageAttendance: number;
  membersWithThreeOrMoreAbsences: number;
};

export type AttendanceRosterMember = {
  netId: string;
  name: string;
  role: string;
  absences: number;
  attendanceByEventId: Partial<Record<string, AttendanceMemberStatus>>;
};

export type AttendanceRoster = {
  events: AttendanceEvent[];
  members: AttendanceRosterMember[];
};

export type MemberAttendance = {
  semester: AttendanceSemester;
  totals: {
    present: number;
    absent: number;
    excused: number;
  };
  history: Array<{
    event: AttendanceEvent;
    status: AttendanceMemberStatus | null;
    note?: string;
  }>;
};

export type CreateSemesterInput = Pick<AttendanceSemester, 'name' | 'startDate' | 'endDate'>;

export type CreateEventInput = Pick<AttendanceEvent, 'semesterId' | 'date' | 'label'>;

export type UpdateEventInput = Partial<
  Pick<AttendanceEvent, 'date' | 'label' | 'status' | 'codeWord'>
> & { location?: AttendanceLocation };

export type AttendanceLocation = { latitude: number; longitude: number };

export type CheckInInput = AttendanceLocation & {
  codeWord: string;
  accuracy?: number;
};

export type UpdateMemberAttendanceInput = {
  status: AttendanceMemberStatus;
  note?: string;
};
