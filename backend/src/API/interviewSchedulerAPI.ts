import { LEAD_ROLES } from '../consts';
import InterviewSchedulerDao from '../dao/InterviewSchedulerDao';
import InterviewSlotDao from '../dao/InterviewSlotDao';
import { BadRequestError, NotFoundError, PermissionError } from '../utils/errors';
import PermissionsManager from '../utils/permissionsManager';
import { getMember } from './memberAPI';
import {
  sendInterviewInvite,
  sendInterviewCancellation,
  sendMemberInterviewInvite,
  sendMemberInterviewCancellation,
  sendLeadInterviewSummary
} from './mailAPI';
import detectEmailChanges, {
  detectLeadEmailChanges,
  groupSlotsByLead
} from '../utils/interviewSlotUtil';

const interviewSchedulerDao = new InterviewSchedulerDao();
const interviewSlotDao = new InterviewSlotDao();

const censoredApplicant: Applicant = {
  email: '',
  firstName: '',
  lastName: '',
  netid: ''
};

/**
 * Removes lead confirmation data (lead emails and thread IDs) before an instance is sent to
 * an applicant.
 */
const withoutLeadConfirmationData = ({
  leadConfirmationsSentAt,
  leadConfirmationThreads,
  ...instance
}: InterviewScheduler): InterviewScheduler => instance;

/**
 * Gets a lead's confirmation thread ID for an instance, if confirmations were sent to them.
 */
const getLeadThreadId = (scheduler: InterviewScheduler, email: string): string | undefined =>
  scheduler.leadConfirmationThreads?.find((thread) => thread.email === email)?.messageId;

/**
 * Gets all Applicants
 * @returns - emails of all applicants
 */
export const getAllApplicants = async (): Promise<string[]> => {
  const instances = await interviewSchedulerDao.getAllInstances();
  const applicants = new Set<string>();
  instances.forEach((inst) => inst.applicants.forEach((app) => applicants.add(app.email)));
  return Array.from(applicants);
};

/**
 * Creates a new Interview Scheduler
 * @param instane - newly created InterviewScheduler object
 * @param user - user who is creating the instance
 * @return - uuid of the created instance.
 * The user must be an admin to create instance
 */
export const createInterviewScheduler = async (
  instance: InterviewScheduler,
  user: IdolMember
): Promise<string> => {
  if (!(await PermissionsManager.isLeadOrAdmin(user)))
    throw new PermissionError(
      'User does not have permission to create new Candidate Decider instances.'
    );

  return interviewSchedulerDao.createInstance(instance);
};

/**
 * Gets all interview scheduler instances
 * If user is an applicant, filters instances to just instances they applied to
 * @param email - the users email
 * @param isApplicant - whether the user is an applicant
 * @returns - all interview scheduler instances
 */
export const getAllInterviewSchedulerInstances = async (
  email: string,
  isApplicant: boolean
): Promise<InterviewScheduler[]> => {
  const instances = await interviewSchedulerDao.getAllInstances();

  if (!isApplicant) {
    return instances;
  }

  const filteredInstances = instances
    .filter((instance) => instance.applicants.some((applicant) => applicant.email === email))
    .map((instance) => ({
      ...withoutLeadConfirmationData(instance),
      applicants: []
    }));
  return filteredInstances;
};

/**
 * Gets a specific interview scheduler instance
 * @param uuid - the instances uuid
 * @param email - the users email
 * @param isApplicant - whether the user is an applicant
 * @returns - the requested interview scheduler instance
 */
export const getInterviewSchedulerInstance = async (
  uuid: string,
  email: string,
  isApplicant: boolean
): Promise<InterviewScheduler> => {
  const instance = await interviewSchedulerDao.getInstance(uuid);

  if (!instance)
    throw new NotFoundError(`Interview scheduler instance with uuid ${uuid} does not exist!`);

  if (isApplicant) {
    if (instance.applicants.some((applicant) => applicant.email === email)) {
      return {
        ...withoutLeadConfirmationData(instance),
        applicants: instance.applicants.filter((applicant) => applicant.email === email)
      };
    }
    throw new PermissionError('User does not have permission to get interview scheduler instance');
  }

  return instance;
};

/**
 * Updates an interview scheduler instance
 * The user must be an admin or lead to update
 * @param user - member making the update
 * @param updates - the updates to apply to instance
 * @returns - the updated instance of interview scheduler
 */
export const updateInterviewSchedulerInstance = async (
  user: IdolMember,
  updates: InterviewSchedulerEdit
): Promise<InterviewScheduler> => {
  const isLeadOrAdmin = await PermissionsManager.isLeadOrAdmin(user);
  if (!isLeadOrAdmin)
    throw new PermissionError(
      'User does not have permission to update interview scheduler instance.'
    );

  const instance = await interviewSchedulerDao.getInstance(updates.uuid);

  if (!instance)
    throw new NotFoundError(
      `Interview scheduler instance with uuid ${updates.uuid} does not exist!`
    );

  const newInstance: InterviewScheduler = {
    ...instance,
    ...updates
  };

  return interviewSchedulerDao.updateInstance(newInstance);
};

/**
 * Deletes an interview scheduler instance
 * The user must be a lead or admin to delete
 * @param uuid - the uuid of the instance to delete
 * @param user - the user deleting the instance
 */
export const deleteInterviewSchedulerInstance = async (
  uuid: string,
  user: IdolMember
): Promise<void> => {
  const isLeadOrAdmin = await PermissionsManager.isLeadOrAdmin(user);
  if (!isLeadOrAdmin)
    throw new PermissionError(
      'User does not have permission to update interview scheduler instance.'
    );

  const slots = await getInterviewSlots(uuid, user.email, false);
  await Promise.all(slots.map((slot) => interviewSlotDao.deleteSlot(slot.uuid)));
  return interviewSchedulerDao.deleteInstance(uuid);
};

/**
 * Gets interview slots for a given scheduler
 * @param uuid - the uuid of the scheduler
 * @param email - the email of user
 * @param isApplicant - whether the user is an applicant
 * @returns - list of interview slots
 */
export const getInterviewSlots = async (
  uuid: string,
  email: string,
  isApplicant: boolean
): Promise<InterviewSlot[]> => {
  const slots = await interviewSlotDao.getSlotsForScheduler(uuid);

  if (isApplicant) {
    return slots.map((slot) => ({
      ...slot,
      lead: null,
      members: slot.members.map((_) => null),
      applicant:
        slot.applicant === null || slot.applicant.email === email
          ? slot.applicant
          : censoredApplicant
    }));
  }

  return slots;
};

/**
 * Updates an interview slot
 * Users can't update slots that are occupied or if they aren't an applicant of the scheduler instance
 * @param edits - the updates or edits to apply
 * @param email - email of the user
 * @param isApplicant - whether the user is an applicant
 * @returns - whether the update was successful
 */
export const updateInterviewSlot = async (
  edits: InterviewSlotEdit,
  email: string,
  isApplicant: boolean
): Promise<boolean> => {
  const slot = await interviewSlotDao.getSlot(edits.uuid);

  if (!slot) throw new NotFoundError(`Interview slot with uuid ${edits.uuid} does not exist!`);
  const scheduler = await getInterviewSchedulerInstance(edits.interviewSchedulerUuid, email, false);

  const user = await getMember(email);
  const isLeadOrAdmin = user !== undefined && (await PermissionsManager.isLeadOrAdmin(user));
  const isLead = user !== undefined && LEAD_ROLES.includes(user.role);

  if (!isLeadOrAdmin && !scheduler.isOpen)
    throw new BadRequestError('This interview scheduler is closed.');

  if (isApplicant && scheduler.applicants.every((applicant) => applicant.email !== email))
    throw new PermissionError('User does not have permission to edit this interview scheduler.');

  if ((!isLead && edits.lead) || (isApplicant && edits.members))
    throw new PermissionError('User does not have permission to edit this interview slot.');

  const newSlot: InterviewSlot = {
    ...slot,
    ...edits
  };

  // TODO(Oscar): Ideally we should use a message queue to send emails so that we don't block the request
  try {
    const updateSuccess = await interviewSlotDao.updateSlot(newSlot, isLead, email);
    if (updateSuccess) {
      await handleSlotUpdateNotifications(slot, newSlot, scheduler);
    }
    return updateSuccess;
  } catch (error) {
    return false;
  }
};

/**
 * Deletes a specific interview slot
 * User must be a lead of admin to delete
 * @param uuid - the uuid of slot
 * @param user - the user deleting the slot
 */
export const deleteInterviewSlot = async (uuid: string, user: IdolMember): Promise<void> => {
  const isLeadOrAdmin = await PermissionsManager.isLeadOrAdmin(user);
  if (!isLeadOrAdmin)
    throw new PermissionError('User does not have permission to update interview slots.');

  const slot = await interviewSlotDao.getSlot(uuid);
  if (slot) {
    const scheduler = await interviewSchedulerDao.getInstance(slot.interviewSchedulerUuid);
    if (scheduler) {
      const notifications: Promise<unknown>[] = [];
      if (slot.applicant?.email) {
        notifications.push(sendInterviewCancellation(slot.applicant.email, scheduler, slot));
      }
      notifications.push(
        ...slot.members
          .filter((m): m is IdolMember => m !== null && !!m.email)
          .map((m) => sendMemberInterviewCancellation(m.email, scheduler, slot))
      );
      if (scheduler.leadConfirmationsSentAt && slot.lead?.email) {
        const leadEmail = slot.lead.email;
        notifications.push(
          sendMemberInterviewCancellation(
            leadEmail,
            scheduler,
            slot,
            getLeadThreadId(scheduler, leadEmail)
          )
        );
      }
      await Promise.all(notifications);
    }
  }

  return interviewSlotDao.deleteSlot(uuid);
};

/**
 * Adds new interview slots to instance
 * User must be an admin or lead to add slots, slots are added to database
 * @param slots - the slots to add
 * @param user - the user adding the slots
 * @returns - the new interview slots
 */
export const addInterviewSlots = async (
  slots: InterviewSlot[],
  user: IdolMember
): Promise<InterviewSlot[]> => {
  const isLeadOrAdmin = await PermissionsManager.isLeadOrAdmin(user);
  if (!isLeadOrAdmin)
    throw new PermissionError('User does not have permission to create interview slots.');

  return interviewSlotDao.addSlots(slots);
};

/**
 * Sends each lead one email thread: a summary of every slot they are leading, then a
 * calendar invite for each slot as a reply in that thread.
 * Leads don't get emails while the scheduler is being filled, so this is sent once it's final.
 * User must be a lead or admin.
 * @param uuid - the uuid of the scheduler instance
 * @param user - the user sending the confirmations
 * @returns - the number of confirmation emails sent
 */
export const sendLeadConfirmations = async (uuid: string, user: IdolMember): Promise<number> => {
  const isLeadOrAdmin = await PermissionsManager.isLeadOrAdmin(user);
  if (!isLeadOrAdmin)
    throw new PermissionError('User does not have permission to send lead confirmations.');

  const scheduler = await interviewSchedulerDao.getInstance(uuid);
  if (!scheduler)
    throw new NotFoundError(`Interview scheduler instance with uuid ${uuid} does not exist!`);

  const slots = await interviewSlotDao.getSlotsForScheduler(uuid);
  const slotsByLead = groupSlotsByLead(slots);

  const threads = await Promise.all(
    Array.from(slotsByLead.entries()).map(async ([email, leadSlots]) => {
      const threadId = await sendLeadInterviewSummary(email, scheduler, leadSlots);
      // Send invites one at a time so they show up in the thread in time order.
      await leadSlots.reduce(
        (previous, slot) =>
          previous.then(() => sendMemberInterviewInvite(email, scheduler, slot, threadId)),
        Promise.resolve<unknown>(undefined)
      );
      return { email, messageId: threadId };
    })
  );

  // Remember that confirmations were sent, so later lead changes email the affected leads.
  // Keep threads for leads not emailed this time so their later emails still thread.
  const newThreadEmails = new Set(threads.map((thread) => thread.email));
  await interviewSchedulerDao.updateInstance({
    ...scheduler,
    leadConfirmationsSentAt: Date.now(),
    leadConfirmationThreads: [
      ...(scheduler.leadConfirmationThreads ?? []).filter(
        (thread) => !newThreadEmails.has(thread.email)
      ),
      ...threads
    ]
  });

  return Array.from(slotsByLead.values()).reduce((count, leadSlots) => count + leadSlots.length, 0);
};

/**
 * Handles sending notifications when interview slots are updated
 * @param oldSlot - The previous state of the slot
 * @param newSlot - The updated state of the slot
 * @param scheduler - The interview scheduler instance
 */
const handleSlotUpdateNotifications = async (
  oldSlot: InterviewSlot,
  newSlot: InterviewSlot,
  scheduler: InterviewScheduler
): Promise<void> => {
  const {
    cancelledApplicantEmails,
    signedUpApplicantEmails,
    cancelledMemberEmails,
    signedUpMemberEmails
  } = detectEmailChanges(oldSlot, newSlot);
  await Promise.all([
    ...cancelledApplicantEmails.map((email) =>
      sendInterviewCancellation(email, scheduler, oldSlot)
    ),
    ...signedUpApplicantEmails.map((email) => sendInterviewInvite(email, scheduler, newSlot)),
    ...cancelledMemberEmails.map((email) =>
      sendMemberInterviewCancellation(email, scheduler, oldSlot)
    ),
    ...signedUpMemberEmails.map((email) => sendMemberInterviewInvite(email, scheduler, newSlot)),
    ...(scheduler.leadConfirmationsSentAt
      ? leadChangeNotifications(oldSlot, newSlot, scheduler)
      : [])
  ]);
};

/**
 * After lead confirmations are sent, emails only the leads affected by a lead change on a
 * slot: the old lead gets a cancellation and the new lead gets an invite.
 * @param oldSlot - The previous state of the slot
 * @param newSlot - The updated state of the slot
 * @param scheduler - The interview scheduler instance
 */
const leadChangeNotifications = (
  oldSlot: InterviewSlot,
  newSlot: InterviewSlot,
  scheduler: InterviewScheduler
): Promise<unknown>[] => {
  const { cancelledLeadEmail, invitedLeadEmail } = detectLeadEmailChanges(oldSlot, newSlot);
  return [
    ...(cancelledLeadEmail
      ? [
          sendMemberInterviewCancellation(
            cancelledLeadEmail,
            scheduler,
            oldSlot,
            getLeadThreadId(scheduler, cancelledLeadEmail)
          )
        ]
      : []),
    ...(invitedLeadEmail
      ? [
          sendMemberInterviewInvite(
            invitedLeadEmail,
            scheduler,
            newSlot,
            getLeadThreadId(scheduler, invitedLeadEmail)
          )
        ]
      : [])
  ];
};
