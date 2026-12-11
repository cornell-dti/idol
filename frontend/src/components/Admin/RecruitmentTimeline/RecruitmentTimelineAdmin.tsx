import React, { useEffect, useMemo, useState } from 'react';
import { Button, Card, Dropdown, Form, Loader, Message, Modal } from 'semantic-ui-react';
import { Emitters } from '../../../utils';
import RecruitmentTimelineAPI, {
  RecruitmentTimelineWebsitePreview
} from '../../../API/RecruitmentTimelineAPI';
import styles from './RecruitmentTimelineAdmin.module.css';

type Cycle = 'freshmen' | 'upperclassmen' | 'spring';

type CycleDateForm = {
  startDate: string;
  endDate: string;
  time: string;
  isTentative: boolean;
};

type TimelineEventForm = {
  title: string;
  description: string;
  location: string;
  isLocationTentative: boolean;
  link: string;
  type: string;
  cycles: Record<Cycle, boolean>;
  cycleDates: Record<Cycle, CycleDateForm>;
};

const cycleOptions = [
  { key: 'upperclassmen', text: 'Upperclassmen', value: 'upperclassmen' },
  { key: 'freshmen', text: 'Freshmen/Transfer', value: 'freshmen' },
  { key: 'spring', text: 'Spring', value: 'spring' }
];

const eventTypeOptions = [
  { key: 'application', text: 'Application', value: 'application' },
  { key: 'deadline', text: 'Deadline', value: 'deadline' },
  { key: 'info', text: 'Info Session', value: 'info' },
  { key: 'interview', text: 'Interview', value: 'interview' },
  { key: 'offer', text: 'Offer', value: 'offer' },
  { key: 'workshop', text: 'Workshop', value: 'workshop' }
];

const emptyEventForm: TimelineEventForm = {
  title: '',
  description: '',
  location: '',
  isLocationTentative: false,
  link: '',
  type: 'info',
  cycles: { freshmen: false, upperclassmen: false, spring: false },
  cycleDates: {
    freshmen: { startDate: '', endDate: '', time: '', isTentative: false },
    upperclassmen: { startDate: '', endDate: '', time: '', isTentative: false },
    spring: { startDate: '', endDate: '', time: '', isTentative: false }
  }
};

const cycleLabels: Record<Cycle, string> = {
  upperclassmen: 'Upperclassmen',
  freshmen: 'Freshmen/Transfer',
  spring: 'Spring'
};

const formatDisplayDate = (startDate: string): string => {
  if (!startDate) return '';

  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${startDate}T00:00:00Z`));
};

const formatEventDate = (startDate?: string, endDate?: string, fallbackDate = ''): string => {
  if (!startDate) return fallbackDate;

  const formattedStartDate = formatDisplayDate(startDate);
  if (!endDate) return formattedStartDate;

  const formattedEndDate = formatDisplayDate(endDate);
  const startMonth = formattedStartDate.split(' ')[0];
  const endDay = formattedEndDate.startsWith(`${startMonth} `)
    ? formattedEndDate.slice(startMonth.length + 1)
    : formattedEndDate;
  return `${formattedStartDate}-${endDay}`;
};

const renderDiff = (diff: string): JSX.Element => {
  const lines = diff.split('\n');

  return (
    <pre>
      {lines.map((line, index) => {
        let lineClass: string | undefined;
        if (line.startsWith('+') && !line.startsWith('+++')) lineClass = styles.diffAdded;
        if (line.startsWith('-') && !line.startsWith('---')) lineClass = styles.diffRemoved;

        return (
          <span className={lineClass} key={`${index}-${line}`}>
            {line}
            {index < lines.length - 1 ? '\n' : ''}
          </span>
        );
      })}
    </pre>
  );
};

const convertTo24Hr = (time: string): string => {
  const match = time.match(/^(\d{1,2})(?::(\d{2}))?(AM|PM)$/i);
  if (!match) throw new Error('Invalid time');

  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2] ?? '00', 10);
  if (hour < 1 || hour > 12 || minute > 59) throw new Error('Invalid time');
  if (match[3].toUpperCase() === 'PM' && hour !== 12) hour += 12;
  if (match[3].toUpperCase() === 'AM' && hour === 12) hour = 0;

  return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
};

const parseTimeRange = (input: string): void => {
  const match = input.match(/^(.+?)-(.+?)(AM|PM)$/i);
  if (!match) throw new Error('Invalid time range');

  const [, startRaw, endRaw, meridiem] = match;
  const start = startRaw.match(/AM|PM/i) ? startRaw : startRaw + meridiem;
  const end = endRaw + meridiem;
  convertTo24Hr(start);
  convertTo24Hr(end);
};

type CycleDateFieldsProps = {
  form: TimelineEventForm;
  setForm: (form: TimelineEventForm) => void;
};

const CycleDateFields = ({ form, setForm }: CycleDateFieldsProps): JSX.Element => (
  <>
    {(Object.keys(form.cycles) as Cycle[])
      .filter((cycle) => form.cycles[cycle])
      .map((cycle) => {
        const cycleDate = form.cycleDates[cycle];
        const updateCycleDate = (updates: Partial<CycleDateForm>): void => {
          setForm({
            ...form,
            cycleDates: { ...form.cycleDates, [cycle]: { ...cycleDate, ...updates } }
          });
        };

        return (
          <Form.Field key={cycle}>
            <label>{cycleLabels[cycle]} date details</label>
            <Form.Group widths="equal">
              <Form.Input
                label="Date"
                type="date"
                required
                value={cycleDate.startDate}
                onChange={(_, data) => updateCycleDate({ startDate: data.value })}
              />
              <Form.Input
                label="End date (optional)"
                type="date"
                value={cycleDate.endDate}
                min={cycleDate.startDate}
                onChange={(_, data) => updateCycleDate({ endDate: data.value })}
              />
              <Form.Input
                label="Time"
                placeholder="9:00am-12:00pm"
                value={cycleDate.time}
                onChange={(_, data) => updateCycleDate({ time: data.value })}
              />
            </Form.Group>
            <Form.Checkbox
              label="Tentative date"
              checked={cycleDate.isTentative}
              onChange={(_, data) => updateCycleDate({ isTentative: Boolean(data.checked) })}
            />
          </Form.Field>
        );
      })}
  </>
);

type TimelineEventFormFieldsProps = {
  form: TimelineEventForm;
  setForm: (form: TimelineEventForm) => void;
  onSubmit: () => void;
  submitLabel: string;
  isSaving: boolean;
  onCancel?: () => void;
};

const TimelineEventFormFields = ({
  form,
  setForm,
  onSubmit,
  submitLabel,
  isSaving,
  onCancel
}: TimelineEventFormFieldsProps): JSX.Element => (
  <Form onSubmit={onSubmit}>
    <Form.Input
      label="Event Title"
      placeholder="Information Session 1"
      required
      value={form.title}
      onChange={(_, data) => setForm({ ...form, title: data.value })}
    />
    <Form.TextArea
      label="Description"
      placeholder="Describe what applicants should know about this event."
      required
      value={form.description}
      onChange={(_, data) => setForm({ ...form, description: data.value as string })}
    />
    <Form.Group widths="equal">
      <Form.Input
        label="Location"
        placeholder="Gates Hall"
        value={form.location}
        onChange={(_, data) => setForm({ ...form, location: data.value })}
      />
      <Form.Input
        label="Link"
        placeholder="https://..."
        value={form.link}
        onChange={(_, data) => setForm({ ...form, link: data.value })}
      />
    </Form.Group>
    <Form.Checkbox
      label="Tentative location"
      checked={form.isLocationTentative}
      onChange={(_, data) => setForm({ ...form, isLocationTentative: Boolean(data.checked) })}
    />
    <Form.Field required>
      <label>Event Type</label>
      <Dropdown
        selection
        options={eventTypeOptions}
        value={form.type}
        onChange={(_, data) => setForm({ ...form, type: data.value as string })}
      />
    </Form.Field>
    <Form.Group grouped>
      <label>
        Cycles <span style={{ color: '#db2828' }}>*</span>
      </label>
      <Form.Checkbox
        label="Upperclassmen"
        checked={form.cycles.upperclassmen}
        onChange={(_, data) =>
          setForm({
            ...form,
            cycles: { ...form.cycles, upperclassmen: Boolean(data.checked) }
          })
        }
      />
      <Form.Checkbox
        label="Freshmen/Transfer"
        checked={form.cycles.freshmen}
        onChange={(_, data) =>
          setForm({ ...form, cycles: { ...form.cycles, freshmen: Boolean(data.checked) } })
        }
      />
      <Form.Checkbox
        label="Spring"
        checked={form.cycles.spring}
        onChange={(_, data) =>
          setForm({ ...form, cycles: { ...form.cycles, spring: Boolean(data.checked) } })
        }
      />
    </Form.Group>
    <CycleDateFields form={form} setForm={setForm} />
    <Button primary type="submit" loading={isSaving} disabled={isSaving}>
      {submitLabel}
    </Button>
    {onCancel && (
      <Button type="button" disabled={isSaving} onClick={onCancel}>
        Cancel
      </Button>
    )}
  </Form>
);

const RecruitmentTimelineAdmin = (): JSX.Element => {
  const [events, setEvents] = useState<RecruitmentTimelineEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCycle, setSelectedCycle] = useState<Cycle>('upperclassmen');
  const [form, setForm] = useState<TimelineEventForm>(emptyEventForm);
  const [editingEvent, setEditingEvent] = useState<RecruitmentTimelineEvent | null>(null);
  const [editForm, setEditForm] = useState<TimelineEventForm>(emptyEventForm);
  const [isSaving, setIsSaving] = useState(false);
  const [eventToDelete, setEventToDelete] = useState<RecruitmentTimelineEvent | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isCreatingWebsitePR, setIsCreatingWebsitePR] = useState(false);
  const [isWebsitePRConfirmationOpen, setIsWebsitePRConfirmationOpen] = useState(false);
  const [websitePreview, setWebsitePreview] = useState<RecruitmentTimelineWebsitePreview | null>(
    null
  );

  useEffect(() => {
    RecruitmentTimelineAPI.getAllRecruitmentTimelineEvents()
      .then((recruitmentEvents) => {
        setEvents(Array.isArray(recruitmentEvents) ? recruitmentEvents : []);
      })
      .catch((error) => {
        Emitters.generalError.emit({
          headerMsg: 'Error loading recruitment timeline events',
          contentMsg: error?.message ?? 'Something went wrong'
        });
      })
      .finally(() => setIsLoading(false));
  }, []);

  const cycleEvents = useMemo(
    () =>
      events
        .filter((event) => event[selectedCycle])
        .sort((eventA, eventB) => {
          const firstStartDate = eventA[selectedCycle]?.startDate;
          const secondStartDate = eventB[selectedCycle]?.startDate;
          if (!firstStartDate && !secondStartDate) {
            return eventA.title.localeCompare(eventB.title);
          }
          if (!firstStartDate) return 1;
          if (!secondStartDate) return -1;
          return (
            firstStartDate.localeCompare(secondStartDate) ||
            eventA.title.localeCompare(eventB.title)
          );
        }),
    [events, selectedCycle]
  );

  const createTimelineEvent = async (
    eventForm = form,
    eventToUpdate = editingEvent
  ): Promise<void> => {
    if (!eventForm.title.trim() || !eventForm.description.trim()) {
      Emitters.generalError.emit({
        headerMsg: 'Missing event details',
        contentMsg: 'Title and description are required.'
      });
      return;
    }

    if (!Object.values(eventForm.cycles).some(Boolean)) {
      Emitters.generalError.emit({
        headerMsg: 'Select a cycle',
        contentMsg: 'Choose at least one recruitment cycle for this event.'
      });
      return;
    }

    const selectedCycleWithoutDates = (Object.keys(eventForm.cycles) as Cycle[]).find(
      (cycle) => eventForm.cycles[cycle] && !eventForm.cycleDates[cycle].startDate
    );
    if (selectedCycleWithoutDates) {
      Emitters.generalError.emit({
        headerMsg: 'Missing event date',
        contentMsg: `Enter a date for ${cycleLabels[selectedCycleWithoutDates]}.`
      });
      return;
    }

    const cycleWithInvalidDateRange = (Object.keys(eventForm.cycles) as Cycle[]).find(
      (cycle) =>
        eventForm.cycles[cycle] &&
        eventForm.cycleDates[cycle].endDate &&
        eventForm.cycleDates[cycle].endDate < eventForm.cycleDates[cycle].startDate
    );
    if (cycleWithInvalidDateRange) {
      Emitters.generalError.emit({
        headerMsg: 'Invalid event date range',
        contentMsg: `End date cannot be before the start date for ${cycleLabels[cycleWithInvalidDateRange]}.`
      });
      return;
    }

    const invalidTimeCycle = (Object.keys(eventForm.cycles) as Cycle[]).find((cycle) => {
      const { time } = eventForm.cycleDates[cycle];
      if (!eventForm.cycles[cycle] || !time) return false;

      try {
        parseTimeRange(time);
        return false;
      } catch {
        return true;
      }
    });
    if (invalidTimeCycle) {
      Emitters.generalError.emit({
        headerMsg: 'Invalid event time',
        contentMsg: `Enter a time range for ${cycleLabels[invalidTimeCycle]} in the format 9:00am-12:00pm.`
      });
      return;
    }

    const event: RecruitmentTimelineEvent = {
      ...(eventToUpdate ?? { id: '' }),
      title: eventForm.title.trim(),
      description: eventForm.description.trim(),
      type: eventForm.type,
      ...(eventForm.location.trim()
        ? {
            location: eventForm.location.trim(),
            isLocationTentative: eventForm.isLocationTentative
          }
        : {}),
      ...(eventForm.link.trim() ? { link: eventForm.link.trim() } : {})
    };

    (Object.keys(eventForm.cycles) as Cycle[]).forEach((cycle) => {
      if (eventForm.cycles[cycle]) {
        const cycleDate = eventForm.cycleDates[cycle];
        event[cycle] = {
          date: formatEventDate(cycleDate.startDate, cycleDate.endDate),
          startDate: cycleDate.startDate,
          ...(cycleDate.endDate ? { endDate: cycleDate.endDate } : {}),
          ...(cycleDate.time.trim() ? { time: cycleDate.time.trim() } : {}),
          isTentative: cycleDate.isTentative
        };
      } else {
        delete event[cycle];
      }
    });

    if (!eventForm.location.trim()) delete event.location;
    if (!eventForm.location.trim()) delete event.isLocationTentative;
    if (!eventForm.link.trim()) delete event.link;

    setIsSaving(true);
    try {
      const savedEvent = await RecruitmentTimelineAPI.createTimelineEvent(event);
      setEvents((currentEvents) => {
        const eventIndex = currentEvents.findIndex(({ id }) => id === savedEvent.id);
        const updatedEvents =
          eventIndex === -1
            ? [...currentEvents, savedEvent]
            : currentEvents.map((currentEvent) =>
                currentEvent.id === savedEvent.id ? savedEvent : currentEvent
              );

        return updatedEvents;
      });
      if (eventToUpdate) setEditForm(emptyEventForm);
      else setForm(emptyEventForm);
      setEditingEvent(null);
    } catch (error) {
      Emitters.generalError.emit({
        headerMsg: 'Error saving recruitment timeline event',
        contentMsg: error instanceof Error ? error.message : 'Something went wrong'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const editTimelineEvent = (event: RecruitmentTimelineEvent): void => {
    setEditingEvent(event);
    setEditForm({
      title: event.title,
      description: event.description,
      location: event.location ?? '',
      isLocationTentative: event.isLocationTentative ?? false,
      link: event.link ?? '',
      type: event.type,
      cycles: {
        freshmen: Boolean(event.freshmen),
        upperclassmen: Boolean(event.upperclassmen),
        spring: Boolean(event.spring)
      },
      cycleDates: {
        freshmen: {
          startDate: event.freshmen?.startDate ?? '',
          endDate: event.freshmen?.endDate ?? '',
          time: event.freshmen?.time ?? '',
          isTentative: event.freshmen?.isTentative ?? false
        },
        upperclassmen: {
          startDate: event.upperclassmen?.startDate ?? '',
          endDate: event.upperclassmen?.endDate ?? '',
          time: event.upperclassmen?.time ?? '',
          isTentative: event.upperclassmen?.isTentative ?? false
        },
        spring: {
          startDate: event.spring?.startDate ?? '',
          endDate: event.spring?.endDate ?? '',
          time: event.spring?.time ?? '',
          isTentative: event.spring?.isTentative ?? false
        }
      }
    });
  };

  const deleteTimelineEvent = async (): Promise<void> => {
    if (!eventToDelete) return;

    setIsDeleting(true);
    try {
      await RecruitmentTimelineAPI.deleteTimelineEvent(eventToDelete.id);
      setEvents((currentEvents) =>
        currentEvents.filter((currentEvent) => currentEvent.id !== eventToDelete.id)
      );
      setEventToDelete(null);
    } catch (error) {
      Emitters.generalError.emit({
        headerMsg: 'Error deleting recruitment timeline event',
        contentMsg: error instanceof Error ? error.message : 'Something went wrong'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const runWithLoading = async (
    setLoading: (value: boolean) => void,
    errorHeader: string,
    fn: () => Promise<void>
  ): Promise<void> => {
    setLoading(true);
    try {
      await fn();
    } catch (error) {
      Emitters.generalError.emit({
        headerMsg: errorHeader,
        contentMsg: error instanceof Error ? error.message : 'Something went wrong'
      });
    } finally {
      setLoading(false);
    }
  };

  const previewWebsiteChanges = (): Promise<void> =>
    runWithLoading(
      setIsPreviewing,
      'Error previewing recruitment timeline website changes',
      async () => setWebsitePreview(await RecruitmentTimelineAPI.previewWebsiteChanges())
    );

  const createWebsitePR = (): Promise<void> =>
    runWithLoading(
      setIsCreatingWebsitePR,
      'Error creating recruitment timeline website pull request',
      async () => {
        const { hasChanges } = await RecruitmentTimelineAPI.createWebsitePR();
        Emitters.generalSuccess.emit({
          headerMsg: hasChanges ? 'Website update workflow started' : 'No changes to publish',
          contentMsg: hasChanges
            ? 'The bot will create or update the recruitment timeline pull request shortly.'
            : 'The website recruitment timeline already matches the current IDOL timeline.'
        });
      }
    );

  const renderTimelineEvents = (): JSX.Element => {
    if (isLoading) return <Loader active inline />;
    if (cycleEvents.length === 0) {
      return <Message>There are currently no recruitment timeline events for this cycle.</Message>;
    }

    return (
      <Card.Group>
        {cycleEvents.map((event) => {
          const cycleDate = event[selectedCycle];
          return (
            <Card key={event.id}>
              <Card.Content>
                <Card.Header>{event.title}</Card.Header>
                <Card.Meta className={styles.eventMeta}>
                  <span>
                    {cycleDate?.endDate
                      ? formatEventDate(cycleDate.startDate, cycleDate.endDate, cycleDate.date)
                      : cycleDate?.date}
                    {cycleDate?.time ? `, ${cycleDate.time}` : ''}
                    {cycleDate?.isTentative ? ' (tentative)' : ''}
                  </span>
                  <span>Type: {event.type}</span>
                  {event.location && (
                    <span>
                      Location: {event.location}
                      {event.isLocationTentative ? ' (tentative)' : ''}
                    </span>
                  )}
                </Card.Meta>
                <Card.Description>{event.description}</Card.Description>
              </Card.Content>
              <Card.Content extra>
                <div className={styles.eventActions}>
                  <Button basic color="blue" type="button" onClick={() => editTimelineEvent(event)}>
                    Edit
                  </Button>
                  <Button basic color="red" type="button" onClick={() => setEventToDelete(event)}>
                    Delete
                  </Button>
                </div>
              </Card.Content>
            </Card>
          );
        })}
      </Card.Group>
    );
  };

  return (
    <div>
      <div className={[styles.formWrapper, styles.wrapper].join(' ')}>
        <div style={{ paddingBottom: '1rem', lineHeight: '2rem' }}>
          <h1>Create a Recruitment Timeline Event</h1>
          <text>
            Events are first saved in Firebase, and only updated on the website after the “Create
            PR” button at the bottom is pressed.{' '}
          </text>
        </div>
        <TimelineEventFormFields
          form={form}
          setForm={setForm}
          onSubmit={() => createTimelineEvent()}
          submitLabel="Add Event"
          isSaving={isSaving}
        />
      </div>

      <div className={styles.wrapper}>
        <h2>View All Recruitment Timeline Events</h2>
        <div className={styles.cycleControls}>
          <Dropdown
            selection
            options={cycleOptions}
            value={selectedCycle}
            onChange={(_, data) => setSelectedCycle(data.value as Cycle)}
          />
        </div>
        {renderTimelineEvents()}
        <div className={styles.buttonContainer}>
          <div>
            <Button
              color="blue"
              type="button"
              loading={isCreatingWebsitePR}
              disabled={isCreatingWebsitePR}
              onClick={() => setIsWebsitePRConfirmationOpen(true)}
            >
              Create Website PR
            </Button>
            <p className={styles.publishNote}>
              Use this only after all timeline changes are ready for the website.
            </p>
          </div>
          <Button
            basic
            type="button"
            loading={isPreviewing}
            disabled={isPreviewing}
            onClick={previewWebsiteChanges}
          >
            Preview Diff
          </Button>
        </div>
      </div>
      <Modal
        size="small"
        open={isWebsitePRConfirmationOpen}
        onClose={() => setIsWebsitePRConfirmationOpen(false)}
        closeOnDimmerClick={!isCreatingWebsitePR}
      >
        <Modal.Header>Create Website Pull Request</Modal.Header>
        <Modal.Content>
          <p>
            Are you sure you want to publish the current recruitment timeline changes to the
            website?
          </p>
        </Modal.Content>
        <Modal.Actions>
          <Button
            type="button"
            disabled={isCreatingWebsitePR}
            onClick={() => setIsWebsitePRConfirmationOpen(false)}
          >
            Cancel
          </Button>
          <Button
            primary
            type="button"
            loading={isCreatingWebsitePR}
            disabled={isCreatingWebsitePR}
            onClick={() => {
              setIsWebsitePRConfirmationOpen(false);
              createWebsitePR();
            }}
          >
            Create Website PR
          </Button>
        </Modal.Actions>
      </Modal>
      <Modal
        open={Boolean(editingEvent)}
        onClose={() => setEditingEvent(null)}
        closeOnDimmerClick={!isSaving}
      >
        <Modal.Header>Edit Recruitment Timeline Event</Modal.Header>
        <Modal.Content>
          <TimelineEventFormFields
            form={editForm}
            setForm={setEditForm}
            onSubmit={() => createTimelineEvent(editForm, editingEvent)}
            submitLabel="Save Changes"
            isSaving={isSaving}
            onCancel={() => setEditingEvent(null)}
          />
        </Modal.Content>
      </Modal>
      <Modal
        size="small"
        open={Boolean(eventToDelete)}
        onClose={() => setEventToDelete(null)}
        closeOnDimmerClick={!isDeleting}
      >
        <Modal.Header>Delete Recruitment Timeline Event</Modal.Header>
        <Modal.Content>
          <p>
            Delete <strong>{eventToDelete?.title}</strong>? This deletes the event for all cycles
            and cannot be undone
          </p>
        </Modal.Content>
        <Modal.Actions>
          <Button type="button" disabled={isDeleting} onClick={() => setEventToDelete(null)}>
            Cancel
          </Button>
          <Button
            negative
            type="button"
            loading={isDeleting}
            disabled={isDeleting}
            onClick={deleteTimelineEvent}
          >
            Delete Event
          </Button>
        </Modal.Actions>
      </Modal>
      <Modal size="large" open={Boolean(websitePreview)} onClose={() => setWebsitePreview(null)}>
        <Modal.Header>Website Timeline Preview</Modal.Header>
        <Modal.Content scrolling>
          {websitePreview?.hasChanges ? (
            renderDiff(websitePreview.diff)
          ) : (
            <Message positive>
              The public website timeline already matches the current Firebase events.
            </Message>
          )}
        </Modal.Content>
        <Modal.Actions>
          <Button type="button" onClick={() => setWebsitePreview(null)}>
            Close
          </Button>
        </Modal.Actions>
      </Modal>
    </div>
  );
};

export default RecruitmentTimelineAdmin;
