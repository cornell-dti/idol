import { useState } from 'react';
import {
  ArrowRightIcon,
  CalendarBlankIcon,
  CheckIcon,
  MagnifyingGlassIcon,
  PencilSimpleLineIcon,
  PlusIcon,
  UsersIcon,
  XIcon
} from '../../design-system-2026/icons';
import {
  Button,
  Card,
  Checkbox,
  Input,
  Modal,
  ModalClose,
  Select,
  Textarea
} from '../../design-system-2026/components';
import { AttendanceAPI, AttendanceMemberStatus } from '../../API/AttendanceAPI';
import { useSelf } from '../../components/Common/FirestoreDataProvider';
import { currentLocation, useAttendance } from './useAttendance';
import styles from './Attendance.module.css';

type AttendanceStatus = AttendanceMemberStatus | 'future';
type EditTarget = { rowId: string; eventId: string } | null;
const formatAttendanceDate = (date: string, format: 'short' | 'long' = 'short') =>
  new Date(`${date}T12:00:00`).toLocaleDateString(
    'en-US',
    format === 'long'
      ? { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }
      : { month: 'short', day: 'numeric' }
  );

const statusOptions = [
  { value: 'present', label: 'Present' },
  { value: 'absent', label: 'Absent' },
  { value: 'excused', label: 'Excused' }
];

const codeWordBank = [
  'hamster',
  'table',
  'chair',
  'burger',
  'exam',
  'rocket',
  'pickle',
  'waffle',
  'penguin',
  'marshmallow',
  'telescope',
  'banana',
  'rainbow',
  'pancake',
  'dinosaur',
  'scooter',
  'moonwalk',
  'jellybean',
  'toaster',
  'confetti',
  'idol',
  'innovation',
  'flocculent',
  'goat'
];

const pickRandomCodeWords = () => [...codeWordBank].sort(() => Math.random() - 0.5).slice(0, 4);

function AttendanceCell({
  status,
  onClick,
  label
}: {
  readonly status: AttendanceStatus;
  readonly onClick: () => void;
  readonly label: string;
}): JSX.Element {
  return (
    <button
      type="button"
      className={`${styles.attendanceCell} ${status === 'absent' ? styles.absentCell : ''}`}
      onClick={onClick}
      aria-label={label}
    >
      <span className={styles.attendanceStatus}>
        {
          {
            present: <CheckIcon size={16} aria-hidden="true" />,
            absent: <XIcon size={16} aria-hidden="true" />,
            excused: 'Excused',
            future: '—'
          }[status]
        }
      </span>
      <span className={styles.editAttendanceButton} aria-hidden="true">
        <PencilSimpleLineIcon size={20} />
      </span>
    </button>
  );
}

export function AttendanceTracker(): JSX.Element {
  const {
    semester,
    setSemester,
    semesters,
    data: summary,
    error,
    busy,
    loading,
    run,
    retry
  } = useAttendance(AttendanceAPI.getSummary);
  const dates = summary?.events ?? [];
  const rows = summary?.members ?? [];
  const [startDay, setStartDay] = useState('');
  const [endDay, setEndDay] = useState('');
  const [search, setSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [addSemesterOpen, setAddSemesterOpen] = useState(false);
  const [semesterName, setSemesterName] = useState('');
  const [startOpen, setStartOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<EditTarget>(null);
  const [dateTarget, setDateTarget] = useState<string | null>(null);
  const [dateDraft, setDateDraft] = useState('');
  const [dateCancelled, setDateCancelled] = useState(false);
  const [addDateOpen, setAddDateOpen] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [editStatus, setEditStatus] = useState('excused');
  const [editNote, setEditNote] = useState('');
  const [startDate, setStartDate] = useState('');
  const [codeWord, setCodeWord] = useState('');
  const [codeWordSuggestions, setCodeWordSuggestions] = useState(pickRandomCodeWords);
  const [opened, setOpened] = useState<{ id: string; word?: string }>();
  const activeSession = dates.find((d) => d.status === 'open');
  const startable = [
    ...dates.filter((d) => d.status === 'scheduled'),
    ...dates.filter((d) => d.status === 'closed').reverse()
  ];
  const visibleRows = rows.filter(
    (row) =>
      `${row.name} ${row.role} ${row.netId}`.toLowerCase().includes(search.trim().toLowerCase()) &&
      (memberFilter === 'all' || row.absences > 0)
  );
  const editingRow = rows.find((r) => r.netId === editTarget?.rowId);
  const editEvent = dates.find((e) => e.id === editTarget?.eventId);
  const saveDate = () =>
    run(async () => {
      if (!dateTarget) return;
      await AttendanceAPI.updateEvent(dateTarget, {
        date: dateDraft,
        ...(dateCancelled ? { status: 'cancelled' as const } : {})
      });
      setDateTarget(null);
    });
  const addDate = () =>
    run(async () => {
      await AttendanceAPI.createEvent({ semesterId: semester, date: newDate, label: 'All hands' });
      setNewDate('');
      setAddDateOpen(false);
    });
  const saveAttendance = () =>
    run(async () => {
      if (!editTarget) return;
      await AttendanceAPI.updateMemberAttendance(editTarget.eventId, editTarget.rowId, {
        status: editStatus as AttendanceMemberStatus,
        note: editNote.trim() || undefined
      });
      setEditTarget(null);
    });
  const addSemester = () =>
    run(async () => {
      const created = await AttendanceAPI.createSemester({
        name: semesterName.trim(),
        startDate: startDay,
        endDate: endDay
      });
      setSemester(created.id);
      setSemesterName('');
      setStartDay('');
      setEndDay('');
      setAddSemesterOpen(false);
    });
  const startAttendance = () =>
    run(async () => {
      if (codeWord == '') {
        return;
        //IMPLEMENT THIS ERROR
      }
      const event = await AttendanceAPI.updateEvent(startDate, {
        status: 'open',
        codeWord: codeWord.trim() || undefined,
        location: await currentLocation()
      });
      setOpened({ id: event.id, word: event.codeWord });
      setStartOpen(false);
      setCodeWord('');
    });
  const endAttendance = () =>
    run(async () => {
      if (activeSession) await AttendanceAPI.updateEvent(activeSession.id, { status: 'closed' });
      setOpened(undefined);
    });
  const feedback = error && (
    <p role="alert">
      {error}{' '}
      <button type="button" onClick={retry}>
        Retry loading
      </button>
    </p>
  );
  return (
    <div data-idol-redesign className={`${styles.page} ${styles.adminPage}`}>
      {feedback}
      {/* {loading &&  <Card className={styles.attendanceMessageCard}>
          <p role="status">Loading attendance…</p>
        </Card>} */}
      <div className={styles.pageHeader}>
        <div>
          <h1>Attendance Tracker</h1>
          <div className={styles.toolbar}>
            <Select
              id="attendance-semester"
              aria-label="Semester"
              value={semester}
              onValueChange={(value) => setSemester(value ?? '')}
              icon={<CalendarBlankIcon size={16} aria-hidden="true" />}
              disabled={busy}
              options={semesters.map((s) => ({ value: s.id, label: s.name }))}
            />
            <Button
              variant="secondary"
              icon={<PlusIcon size={16} aria-hidden="true" />}
              onClick={() => setAddSemesterOpen(true)}
            >
              Add semester
            </Button>
          </div>
        </div>
        {activeSession ? (
          <Button
            variant="danger"
            icon={<XIcon size={16} aria-hidden="true" />}
            disabled={busy}
            onClick={endAttendance}
          >
            End attendance
          </Button>
        ) : (
          <Button
            icon={<ArrowRightIcon size={16} aria-hidden="true" />}
            disabled={busy || !startable.length}
            onClick={() => {
              setStartDate(startable[0].id);
              setStartOpen(true);
            }}
          >
            Start attendance
          </Button>
        )}
      </div>

      <div
        className={`${styles.attendanceSummary} ${activeSession ? styles.hasActiveSession : ''}`}
      >
        {activeSession && (
          <section className={styles.activeSessionCard} aria-live="polite">
            <div className={styles.activeSessionHeading}>
              <span className={styles.activeSessionDot} aria-hidden="true" />
              <span>Attendance is open</span>
            </div>
            <div className={styles.activeSessionCode}>
              {(opened?.id === activeSession.id ? opened.word : undefined)?.toUpperCase() ?? '--'}
            </div>
            <div className={styles.activeSessionLabel}>Code word</div>
          </section>
        )}
        <Card header="Statistics" className={styles.statisticsCard} direction="row">
          <div className={styles.stat}>
            <strong>{summary?.memberCount ?? '—'}</strong>
            <span>Roster members</span>
          </div>
          <div className={styles.stat}>
            <strong>{summary ? `${Math.round(summary.averageAttendance)}%` : '—'}</strong>
            <span>Average attendance</span>
          </div>
          <div className={styles.stat}>
            <strong>{summary?.membersWithThreeOrMoreAbsences ?? '—'}</strong>
            <span>Members with 3+ absences</span>
          </div>
        </Card>
      </div>

      <Card
        header="Attendance overview"
        className={styles.overviewCard}
        action={
          <div className={styles.overviewActions}>
            <Input
              id="attendance-search"
              aria-label="Search members"
              type="search"
              placeholder="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              icon={<MagnifyingGlassIcon size={16} aria-hidden="true" />}
            />
            <Select
              id="attendance-member-filter"
              aria-label="Member filter"
              value={memberFilter}
              onValueChange={(value) => setMemberFilter(value ?? 'all')}
              icon={<UsersIcon size={16} aria-hidden="true" />}
              options={[
                { value: 'all', label: 'All members' },
                { value: 'absent', label: 'Members with absences' }
              ]}
            />
            <Button
              variant="secondary"
              icon={<PlusIcon size={16} aria-hidden="true" />}
              disabled={!semester || busy}
              onClick={() => setAddDateOpen(true)}
            >
              Add date
            </Button>
          </div>
        }
      >
        {dates.length === 0 ? (
          <div className={styles.emptyDatesState}>
            <strong>No all-hands dates yet</strong>
            <span>Add an all-hands date to start tracking attendance for this semester.</span>
          </div>
        ) : (
          <div className={styles.tableScroller}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Absences</th>
                  {dates.map((date) => {
                    const present = summary?.presentCountByEventId[date.id] ?? 0;
                    let detail = '--';
                    if (date.status === 'cancelled') detail = 'Cancelled';
                    else if (date.status !== 'scheduled')
                      detail = `${present}/${rows.length} present`;
                    return (
                      <th scope="col" key={date.id} className={styles.dateHeaderCell}>
                        <div className={styles.dateHeaderContent}>
                          <span>{formatAttendanceDate(date.date)}</span>
                          <span className={styles.dateDetail}>{detail}</span>
                          <button
                            type="button"
                            className={styles.dateEditButton}
                            aria-label={`Edit all-hands date ${formatAttendanceDate(date.date)}`}
                            onClick={() => {
                              setDateTarget(date.id);
                              setDateDraft(date.date);
                              setDateCancelled(date.status === 'cancelled');
                            }}
                          >
                            <PencilSimpleLineIcon size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.netId}>
                    <th scope="row" className={styles.memberCell}>
                      <strong>{row.name}</strong>
                      <span>{row.role}</span>
                    </th>
                    <td>{row.absences}</td>
                    {dates.map((date) => {
                      const status = row.attendanceByEventId[date.id] ?? 'future';
                      return (
                        <td
                          key={`${row.netId}-${date.id}`}
                          className={styles.attendanceCellContainer}
                        >
                          {date.status === 'cancelled' ? (
                            <span className={styles.futureCell} aria-label="All-hands cancelled">
                              --
                            </span>
                          ) : (
                            <AttendanceCell
                              status={status}
                              label={`Edit ${row.name} attendance for ${formatAttendanceDate(date.date)}`}
                              onClick={() => {
                                setEditNote('');
                                setEditTarget({ rowId: row.netId, eventId: date.id });
                                setEditStatus(status === 'future' ? 'excused' : status);
                              }}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        id="edit-all-hands-date-modal"
        open={Boolean(dateTarget)}
        onOpenChange={(open) => !open && setDateTarget(null)}
        title="Edit all-hands date"
        description="Each all-hands appears as a column in your attendance sheet."
        surfaceClassName={styles.editDateModal}
        footer={
          <>
            {feedback}
            <ModalClose render={<Button variant="secondary">Cancel</Button>} />
            <Button
              icon={<CheckIcon size={16} aria-hidden="true" />}
              disabled={busy || !dateDraft}
              onClick={saveDate}
            >
              Save date
            </Button>
          </>
        }
      >
        <Input
          id="edit-all-hands-date"
          label="All-hands date"
          type="date"
          value={dateDraft}
          onChange={(event) => setDateDraft(event.target.value)}
        />
        <div className={styles.cancelAllHandsField}>
          <label className={styles.cancelAllHandsLabel}>
            <Checkbox
              disabled={dates.find((e) => e.id === dateTarget)?.status === 'cancelled'}
              checked={dateCancelled}
              onCheckedChange={(checked) => setDateCancelled(checked === true)}
              aria-label="Cancel this all-hands"
            />
            <span>Cancel this all-hands</span>
          </label>
          <p>
            Cancelled dates stay visible but do not count toward attendance or absences.
            Cancellation is final.
          </p>
        </div>
      </Modal>

      <Modal
        id="add-all-hands-date-modal"
        open={addDateOpen}
        onOpenChange={setAddDateOpen}
        title="Add all-hands date"
        description="Add a planned all-hands to this semester’s attendance tracker."
        surfaceClassName={styles.compactModal}
        footer={
          <>
            {feedback}
            <ModalClose render={<Button variant="secondary">Cancel</Button>} />
            <Button
              icon={<PlusIcon size={16} aria-hidden="true" />}
              disabled={busy || !newDate}
              onClick={addDate}
            >
              Add date
            </Button>
          </>
        }
      >
        <Input
          id="new-all-hands-date"
          label="All-hands date"
          type="date"
          value={newDate}
          onChange={(event) => setNewDate(event.target.value)}
        />
      </Modal>

      <Modal
        id="add-semester-modal"
        open={addSemesterOpen}
        onOpenChange={setAddSemesterOpen}
        title="Add semester"
        description="Create a semester to start tracking attendance for your team."
        surfaceClassName={styles.compactModal}
        footer={
          <>
            {feedback}
            <ModalClose render={<Button variant="secondary">Cancel</Button>} />
            <Button
              icon={<PlusIcon size={16} aria-hidden="true" />}
              disabled={busy || !semesterName.trim() || !startDay || !endDay || endDay < startDay}
              onClick={addSemester}
            >
              Add semester
            </Button>
          </>
        }
      >
        <div className={styles.modalFields}>
          <Input
            id="new-semester-name"
            label="Semester name"
            placeholder="e.g. Spring 2027"
            value={semesterName}
            onChange={(event) => setSemesterName(event.target.value)}
          />
          <Input
            id="semester-start"
            label="Start date"
            type="date"
            value={startDay}
            onChange={(e) => setStartDay(e.target.value)}
          />
          <Input
            id="semester-end"
            label="End date"
            type="date"
            min={startDay}
            value={endDay}
            onChange={(e) => setEndDay(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        id="start-attendance-modal"
        open={startOpen}
        onOpenChange={setStartOpen}
        title="Start attendance"
        description="Your current location sets the check-in area. Members must be within 100 meters and enter the shared code word."
        surfaceClassName={styles.startAttendanceModal}
        footer={
          <>
            {feedback}
            <ModalClose render={<Button variant="secondary">Cancel</Button>} />
            <Button
              icon={<ArrowRightIcon size={16} aria-hidden="true" />}
              disabled={busy || !startDate}
              onClick={startAttendance}
            >
              Start attendance
            </Button>
          </>
        }
      >
        <div className={styles.modalFields}>
          <Select
            id="attendance-start-date"
            label="All-hands"
            value={startDate}
            onValueChange={(value) => setStartDate(value ?? startDate)}
            options={startable.map((e) => ({
              value: e.id,
              label:
                formatAttendanceDate(e.date) + (e.status === 'closed' ? ' (previously closed)' : '')
            }))}
          />
          <Input
            id="attendance-code-word"
            label="Code word"
            placeholder="Enter a funny code word"
            value={codeWord}
            onChange={(event) => setCodeWord(event.target.value)}
          />
          <div className={styles.suggestions}>
            <span>Suggestions</span>
            <div className={styles.suggestionList}>
              {codeWordSuggestions.map((suggestion) => (
                <Button
                  key={suggestion}
                  variant="secondary"
                  onClick={() => setCodeWord(suggestion)}
                >
                  {suggestion}
                </Button>
              ))}
              <Button
                variant="secondary"
                icon={<PlusIcon size={16} aria-hidden="true" />}
                onClick={() => setCodeWordSuggestions(pickRandomCodeWords())}
              >
                Reshuffle
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        id="edit-attendance-modal"
        open={Boolean(editTarget)}
        onOpenChange={(open) => !open && setEditTarget(null)}
        title="Edit attendance"
        footer={
          <>
            {feedback}
            <ModalClose render={<Button variant="secondary">Cancel</Button>} />
            <Button
              icon={<CheckIcon size={16} aria-hidden="true" />}
              disabled={busy}
              onClick={saveAttendance}
            >
              Save changes
            </Button>
          </>
        }
      >
        {editingRow && editEvent && (
          <div className={styles.modalFields}>
            <div className={styles.memberSummary}>
              <div>
                <strong>{editingRow.name}</strong>
                <span>{editingRow.role}</span>
              </div>
              <span>{formatAttendanceDate(editEvent.date)}</span>
            </div>
            <Select
              id="edit-attendance-status"
              label="Attendance"
              value={editStatus}
              onValueChange={(value) => setEditStatus(value ?? 'excused')}
              options={statusOptions}
            />
            <Textarea
              id="edit-attendance-note"
              label="Note (optional)"
              placeholder="Additional context"
              value={editNote}
              onChange={(event) => setEditNote(event.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}

export function AttendanceMember(): JSX.Element {
  const [code, setCode] = useState('');
  const firstName = useSelf()?.firstName.trim();
  const { semester, setSemester, semesters, data, error, loading, busy, run, retry } =
    useAttendance(AttendanceAPI.getMyAttendance);
  const session = data?.history.find((h) => h.event.status === 'open');
  const checkedIn = session?.status === 'present';
  const sessionDate = session && (
    <time dateTime={session.event.date}>{formatAttendanceDate(session.event.date, 'long')}</time>
  );
  const submit = () =>
    run(async () => {
      if (!session) return;
      await AttendanceAPI.checkIn(session.event.id, {
        codeWord: code.trim(),
        ...(await currentLocation())
      });
      setCode('');
    });

  return (
    <div data-idol-redesign className={`${styles.page} ${styles.memberPage}`}>
      <div className={styles.memberHeader}>
        <h1>Attendance</h1>
        <Select
          id="member-semester"
          aria-label="Semester"
          value={semester}
          disabled={busy}
          onValueChange={(v) => {
            setCode('');
            setSemester(v ?? '');
          }}
          icon={<CalendarBlankIcon size={16} aria-hidden="true" />}
          options={semesters.map((s) => ({ value: s.id, label: s.name }))}
        />
      </div>
      {error && (
        <p role="alert">
          {error}{' '}
          <button type="button" onClick={retry}>
            Retry loading
          </button>
        </p>
      )}
      {loading &&  <Card className={styles.attendanceMessageCard}>
          <p role="status">Loading attendance…</p>
        </Card>}
      {session ? (
        <Card
          className={styles.openAttendanceCard}
          header={
            <span className={styles.openAttendanceHeader}>
              <span className={styles.activeSessionDot} aria-hidden="true" />
              Attendance is open
            </span>
          }
        >
          {checkedIn ? (
            <div className={styles.checkInConfirmation} role="status">
              <span className={styles.confirmedIcon} aria-hidden="true" />
              <h2>{firstName ? `You’re all set, ${firstName}!` : 'You’re all set!'}</h2>
              <p>Marked present for {sessionDate}.</p>
            </div>
          ) : (
            <form
              className={styles.checkInForm}
              onSubmit={(event) => {
                event.preventDefault();
                if (!busy && code.trim()) submit();
              }}
            >
              {sessionDate}
              <Input
                id="member-code-word"
                label="Code word"
                placeholder="Enter the code word shared at all hands"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
              <div className={styles.checkInFooter}>
                <span>Location will be included</span>
                <Button
                  type="submit"
                  icon={<span className={styles.checkInIcon} aria-hidden="true" />}
                  disabled={busy || !code.trim()}
                >
                  Check in
                </Button>
              </div>
            </form>
          )}
        </Card>
      ) : (
        !loading &&
        !error && (
          <Card className={styles.noOpenAttendanceCard}>
            <p>No open attendance session.</p>
          </Card>
        )
      )}
      <div className={styles.memberGrid}>
        <Card header="Your semester" className={styles.semesterCard}>
          <div className={styles.memberStats}>
            <div>
              <strong>{data?.totals.present ?? '—'}</strong>
              <span>Present</span>
            </div>
            <div>
              <strong>{data?.totals.absent ?? '—'}</strong>
              <span>Absent</span>
            </div>
            <div>
              <strong>{data?.totals.excused ?? '—'}</strong>
              <span>Excused</span>
            </div>
          </div>
        </Card>
        <Card header="Attendance history" className={styles.historyCard}>
          <ul className={styles.historyList}>
            {data?.history
              .slice()
              .reverse()
              .map(({ event, status }) => (
                <li key={event.id}>
                  <span>{formatAttendanceDate(event.date)}</span>
                  <span>
                    {event.status === 'cancelled'
                      ? 'All hands cancelled'
                      : statusOptions.find((o) => o.value === status)?.label ?? 'Unmarked'}
                  </span>
                </li>
              ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

export default AttendanceTracker;
