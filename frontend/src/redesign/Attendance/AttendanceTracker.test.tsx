import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import { AttendanceAPI } from '../../API/AttendanceAPI';
import { AttendanceMember, AttendanceTracker } from './AttendanceTracker';

jest.mock('../../API/AttendanceAPI', () => ({
  AttendanceAPI: {
    listSemesters: jest.fn(),
    getSummary: jest.fn(),
    getMyAttendance: jest.fn(),
    checkIn: jest.fn(),
    updateEvent: jest.fn()
  }
}));
const api = AttendanceAPI as jest.Mocked<typeof AttendanceAPI>;
const semester = {
  id: 'fall',
  name: 'Fall',
  isActive: true,
  startDate: '2026-09-01',
  endDate: '2026-12-01',
  createdAt: '',
  updatedAt: ''
};
const event = {
  id: 'session',
  semesterId: 'fall',
  date: '2026-10-10',
  label: 'All hands',
  status: 'open' as const,
  createdBy: 'admin',
  createdAt: '',
  updatedAt: ''
};
beforeEach(() => {
  jest.resetAllMocks();
  api.listSemesters.mockResolvedValue([semester]);
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: jest.fn((success) =>
        success({
          coords: { latitude: 42, longitude: -76, accuracy: 5 },
          timestamp: Date.now()
        })
      )
    }
  });
});

test('member submits browser coordinates and sees confirmation only after the server accepts', async () => {
  const history = {
    semester,
    totals: { present: 0, absent: 0, excused: 0 },
    history: [{ event, status: null }]
  };
  api.getMyAttendance.mockResolvedValue(history);
  api.checkIn
    .mockRejectedValueOnce(new Error('Incorrect code word.'))
    .mockImplementationOnce(async () => {
      api.getMyAttendance.mockResolvedValue({
        ...history,
        totals: { ...history.totals, present: 1 },
        history: [{ event, status: 'present' }]
      });
      return event;
    });
  render(<AttendanceMember />);
  fireEvent.change(await screen.findByLabelText('Code word'), { target: { value: 'waffle' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  expect(await screen.findByText('Incorrect code word.', { exact: false })).toBeVisible();
  expect(screen.queryByText('Attendance recorded')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
  expect(await screen.findByText('Attendance recorded')).toBeVisible();
  expect(AttendanceAPI.checkIn).toHaveBeenCalledWith(event.id, {
    codeWord: 'waffle',
    latitude: 42,
    longitude: -76
  });
});

test.each(['scheduled', 'closed'] as const)(
  'admin opens a %s event using their browser location and closes it by ID',
  async (status) => {
    const summary = {
      semester,
      events: [{ ...event, status }],
      members: [],
      memberCount: 0,
      presentCount: 0,
      presentCountByEventId: {},
      averageAttendance: 0,
      membersWithThreeOrMoreAbsences: 0
    };
    api.getSummary.mockResolvedValue(summary);
    api.updateEvent.mockImplementation(async (id, input) => {
      api.getSummary.mockResolvedValue({
        ...summary,
        events: [{ ...event, status: input.status ?? 'open' }]
      });
      return { ...event, codeWord: 'waffle' };
    });
    render(<AttendanceTracker />);
    await screen.findByText('Oct 10');
    fireEvent.click(screen.getByRole('button', { name: 'Start attendance' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Start attendance' }));
    expect(await screen.findByText('WAFFLE')).toBeVisible();
    expect(AttendanceAPI.updateEvent).toHaveBeenCalledWith(event.id, {
      status: 'open',
      codeWord: undefined,
      location: { latitude: 42, longitude: -76 }
    });
    fireEvent.click(screen.getByRole('button', { name: 'End attendance' }));
    await screen.findByRole('button', { name: 'Start attendance' });
    expect(AttendanceAPI.updateEvent).toHaveBeenCalledWith(event.id, { status: 'closed' });
  }
);
