/// <reference types="jest" />
import {
  deleteInterviewSlot,
  getInterviewSchedulerInstance,
  sendLeadConfirmations,
  updateInterviewSlot
} from '../src/API/interviewSchedulerAPI';
import {
  sendLeadInterviewSummary,
  sendMemberInterviewCancellation,
  sendMemberInterviewInvite
} from '../src/API/mailAPI';
import { getMember } from '../src/API/memberAPI';
import PermissionsManager from '../src/utils/permissionsManager';
import { NotFoundError, PermissionError } from '../src/utils/errors';

// Mock modules that send email or talk to Firestore, so these tests run without either.
jest.mock('../src/API/mailAPI', () => ({
  sendInterviewInvite: jest.fn(),
  sendInterviewCancellation: jest.fn(),
  sendMemberInterviewCancellation: jest.fn().mockResolvedValue({}),
  sendMemberInterviewInvite: jest.fn().mockResolvedValue({}),
  sendLeadInterviewSummary: jest.fn((email: string) => Promise.resolve(`<thread-${email}>`))
}));
jest.mock('../src/dao/InterviewSchedulerDao', () =>
  jest.fn().mockImplementation(() => ({
    getInstance: (uuid: string) => mockGetInstance(uuid),
    updateInstance: (instance: InterviewScheduler) => mockUpdateInstance(instance)
  }))
);
jest.mock('../src/dao/InterviewSlotDao', () =>
  jest.fn().mockImplementation(() => ({
    getSlotsForScheduler: (uuid: string) => mockGetSlotsForScheduler(uuid),
    getSlot: (uuid: string) => mockGetSlot(uuid),
    updateSlot: () => Promise.resolve(true),
    deleteSlot: () => Promise.resolve()
  }))
);
jest.mock('../src/utils/permissionsManager', () => ({ isLeadOrAdmin: jest.fn() }));
jest.mock('../src/API/memberAPI', () => ({ getMember: jest.fn() }));

const mockGetInstance = jest.fn();
const mockGetSlotsForScheduler = jest.fn();
const mockUpdateInstance = jest.fn();
const mockGetSlot = jest.fn();

const scheduler = { uuid: 'scheduler', name: 'Spring 2027 Interviews' } as InterviewScheduler;
const user = { email: 'admin@cornell.edu' } as IdolMember;
const slot = (uuid: string, leadEmail: string | null, startTime: number): InterviewSlot => ({
  interviewSchedulerUuid: 'scheduler',
  startTime,
  room: 'Gates G01',
  lead: leadEmail ? ({ email: leadEmail } as IdolMember) : null,
  members: [],
  applicant: null,
  uuid
});

describe('sendLeadConfirmations', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (PermissionsManager.isLeadOrAdmin as jest.Mock).mockResolvedValue(true);
    mockGetInstance.mockResolvedValue(scheduler);
    mockUpdateInstance.mockImplementation((instance) => Promise.resolve(instance));
  });

  test('throws if the user is not a lead or admin', async () => {
    (PermissionsManager.isLeadOrAdmin as jest.Mock).mockResolvedValue(false);
    await expect(sendLeadConfirmations('scheduler', user)).rejects.toThrow(PermissionError);
    expect(sendLeadInterviewSummary).not.toHaveBeenCalled();
  });

  test('throws if the instance does not exist', async () => {
    mockGetInstance.mockResolvedValue(null);
    await expect(sendLeadConfirmations('missing', user)).rejects.toThrow(NotFoundError);
  });

  test('sends one summary per lead and threads each invite onto it', async () => {
    mockGetSlotsForScheduler.mockResolvedValue([
      slot('a2', 'lead1@cornell.edu', 200),
      slot('b1', 'lead2@cornell.edu', 150),
      slot('a1', 'lead1@cornell.edu', 100),
      slot('none', null, 50)
    ]);

    const invitesSent = await sendLeadConfirmations('scheduler', user);

    expect(invitesSent).toBe(3);
    expect(sendLeadInterviewSummary).toHaveBeenCalledTimes(2);
    expect(sendLeadInterviewSummary).toHaveBeenCalledWith('lead1@cornell.edu', scheduler, [
      expect.objectContaining({ uuid: 'a1' }),
      expect.objectContaining({ uuid: 'a2' })
    ]);

    const invites = (sendMemberInterviewInvite as jest.Mock).mock.calls.map(
      ([email, , s, threadId]) => [email, s.uuid, threadId]
    );
    expect(invites).toHaveLength(3);
    // lead1's invites are in time order and reply to lead1's summary
    expect(invites.filter(([email]) => email === 'lead1@cornell.edu')).toEqual([
      ['lead1@cornell.edu', 'a1', '<thread-lead1@cornell.edu>'],
      ['lead1@cornell.edu', 'a2', '<thread-lead1@cornell.edu>']
    ]);
    expect(invites).toContainEqual(['lead2@cornell.edu', 'b1', '<thread-lead2@cornell.edu>']);
  });

  test('sends nothing when no slot has a lead', async () => {
    mockGetSlotsForScheduler.mockResolvedValue([slot('none', null, 50)]);
    expect(await sendLeadConfirmations('scheduler', user)).toBe(0);
    expect(sendLeadInterviewSummary).not.toHaveBeenCalled();
    expect(sendMemberInterviewInvite).not.toHaveBeenCalled();
  });
});

describe('sendLeadConfirmations saves what was sent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (PermissionsManager.isLeadOrAdmin as jest.Mock).mockResolvedValue(true);
    mockUpdateInstance.mockImplementation((instance) => Promise.resolve(instance));
  });

  test("records the send time and each lead's thread, keeping threads for other leads", async () => {
    mockGetInstance.mockResolvedValue({
      ...scheduler,
      leadConfirmationThreads: [
        { email: 'lead1@cornell.edu', messageId: '<old-lead1>' },
        { email: 'lead3@cornell.edu', messageId: '<old-lead3>' }
      ]
    });
    mockGetSlotsForScheduler.mockResolvedValue([
      slot('a', 'lead1@cornell.edu', 100),
      slot('b', 'lead2@cornell.edu', 200)
    ]);

    await sendLeadConfirmations('scheduler', user);

    const saved: InterviewScheduler = mockUpdateInstance.mock.calls[0][0];
    expect(saved.leadConfirmationsSentAt).toEqual(expect.any(Number));
    expect(saved.leadConfirmationThreads).toEqual(
      expect.arrayContaining([
        { email: 'lead1@cornell.edu', messageId: '<thread-lead1@cornell.edu>' },
        { email: 'lead2@cornell.edu', messageId: '<thread-lead2@cornell.edu>' },
        { email: 'lead3@cornell.edu', messageId: '<old-lead3>' }
      ])
    );
    expect(saved.leadConfirmationThreads).toHaveLength(3);
  });
});

describe('lead emails after a slot changes', () => {
  const lead = { email: 'editor@cornell.edu', role: 'dev-lead' } as IdolMember;
  const sentScheduler: InterviewScheduler = {
    ...scheduler,
    leadConfirmationsSentAt: 1,
    leadConfirmationThreads: [
      { email: 'lead1@cornell.edu', messageId: '<thread-1>' },
      { email: 'lead2@cornell.edu', messageId: '<thread-2>' }
    ]
  };
  const leadEmails = (mock: jest.Mock) =>
    mock.mock.calls.map(([email, , , threadId]) => [email, threadId]);

  beforeEach(() => {
    jest.clearAllMocks();
    (PermissionsManager.isLeadOrAdmin as jest.Mock).mockResolvedValue(true);
    (getMember as jest.Mock).mockResolvedValue(lead);
  });

  test('swapping leads cancels the old lead and invites the new one, in their threads', async () => {
    mockGetInstance.mockResolvedValue(sentScheduler);
    mockGetSlot.mockResolvedValue(slot('a', 'lead1@cornell.edu', 100));

    await updateInterviewSlot(
      {
        uuid: 'a',
        interviewSchedulerUuid: 'scheduler',
        lead: { email: 'lead2@cornell.edu' } as IdolMember
      },
      lead.email,
      false
    );

    expect(leadEmails(sendMemberInterviewCancellation as jest.Mock)).toEqual([
      ['lead1@cornell.edu', '<thread-1>']
    ]);
    expect(leadEmails(sendMemberInterviewInvite as jest.Mock)).toEqual([
      ['lead2@cornell.edu', '<thread-2>']
    ]);
  });

  test('a lead with no thread yet gets a standalone invite', async () => {
    mockGetInstance.mockResolvedValue(sentScheduler);
    mockGetSlot.mockResolvedValue(slot('a', null, 100));

    await updateInterviewSlot(
      {
        uuid: 'a',
        interviewSchedulerUuid: 'scheduler',
        lead: { email: 'newlead@cornell.edu' } as IdolMember
      },
      lead.email,
      false
    );

    expect(sendMemberInterviewCancellation).not.toHaveBeenCalled();
    expect(leadEmails(sendMemberInterviewInvite as jest.Mock)).toEqual([
      ['newlead@cornell.edu', undefined]
    ]);
  });

  test('changes that do not touch the lead email no leads', async () => {
    mockGetInstance.mockResolvedValue(sentScheduler);
    mockGetSlot.mockResolvedValue(slot('a', 'lead1@cornell.edu', 100));

    await updateInterviewSlot(
      { uuid: 'a', interviewSchedulerUuid: 'scheduler', members: [] },
      lead.email,
      false
    );

    expect(sendMemberInterviewCancellation).not.toHaveBeenCalled();
    expect(sendMemberInterviewInvite).not.toHaveBeenCalled();
  });

  test('lead changes send nothing before confirmations are sent', async () => {
    mockGetInstance.mockResolvedValue(scheduler);
    mockGetSlot.mockResolvedValue(slot('a', 'lead1@cornell.edu', 100));

    await updateInterviewSlot(
      {
        uuid: 'a',
        interviewSchedulerUuid: 'scheduler',
        lead: { email: 'lead2@cornell.edu' } as IdolMember
      },
      lead.email,
      false
    );

    expect(sendMemberInterviewCancellation).not.toHaveBeenCalled();
    expect(sendMemberInterviewInvite).not.toHaveBeenCalled();
  });

  test("deleting a slot cancels its lead's interview in their thread", async () => {
    mockGetInstance.mockResolvedValue(sentScheduler);
    mockGetSlot.mockResolvedValue(slot('a', 'lead1@cornell.edu', 100));

    await deleteInterviewSlot('a', lead);

    expect(leadEmails(sendMemberInterviewCancellation as jest.Mock)).toEqual([
      ['lead1@cornell.edu', '<thread-1>']
    ]);
  });

  test('deleting a slot before confirmations are sent does not email the lead', async () => {
    mockGetInstance.mockResolvedValue(scheduler);
    mockGetSlot.mockResolvedValue(slot('a', 'lead1@cornell.edu', 100));

    await deleteInterviewSlot('a', lead);

    expect(sendMemberInterviewCancellation).not.toHaveBeenCalled();
  });
});

describe('applicants cannot see lead confirmation data', () => {
  test('getInterviewSchedulerInstance strips lead emails and threads for applicants', async () => {
    const applicant = { email: 'applicant@cornell.edu' } as Applicant;
    mockGetInstance.mockResolvedValue({
      ...scheduler,
      applicants: [applicant],
      leadConfirmationsSentAt: 1,
      leadConfirmationThreads: [{ email: 'lead1@cornell.edu', messageId: '<thread-1>' }]
    });

    const instance = await getInterviewSchedulerInstance('scheduler', applicant.email, true);

    expect(instance).not.toHaveProperty('leadConfirmationsSentAt');
    expect(instance).not.toHaveProperty('leadConfirmationThreads');
    expect(instance.applicants).toEqual([applicant]);
  });
});
