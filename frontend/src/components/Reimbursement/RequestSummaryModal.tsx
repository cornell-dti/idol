import React from 'react';
import { Modal, Button } from 'semantic-ui-react';
import styles from './RequestSummaryModal.module.css';

type Props = {
  open: boolean;
  request: ReimbursementRequest | null;
  teamDisplayName?: string;
  onClose: () => void;
};

const STATUS_LABEL: Record<ReimbursementRequestStatus, string> = {
  pending: 'Pending',
  needs_changes: 'Needs Change',
  approved: 'Pending Payout',
  in_progress_with_cornell: 'Pending Payout',
  settled: 'Paid Out'
};

const formatDate = (timestamp: number): string => {
  const d = new Date(timestamp);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const formatDateTime = (timestamp: number): string => {
  const d = new Date(timestamp);
  const date = formatDate(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${date} ${hh}:${mi}`;
};

type NoteEntry = {
  kind: 'status' | 'message';
  author: string;
  content: string;
  at: number;
  status?: ReimbursementRequestStatus;
};

const buildNotes = (request: ReimbursementRequest): NoteEntry[] => {
  const statusNotes: NoteEntry[] = request.statusLog
    .filter((entry) => entry.note.trim().length > 0)
    .map((entry) => ({
      kind: 'status',
      author: entry.changedBy,
      content: entry.note,
      at: entry.changedAt,
      status: entry.status
    }));
  const messageNotes: NoteEntry[] = request.messages.map((entry) => ({
    kind: 'message',
    author: entry.authorId,
    content: entry.content,
    at: entry.sentAt
  }));
  return [...statusNotes, ...messageNotes].sort((a, b) => a.at - b.at);
};

const Field: React.FC<{ label: string; value: React.ReactNode; full?: boolean }> = ({
  label,
  value,
  full
}) => (
  <div className={`${styles.field} ${full ? styles.fieldFull : ''}`}>
    <span className={styles.label}>{label}</span>
    <span className={styles.value}>{value}</span>
  </div>
);

const RequestSummaryModal: React.FC<Props> = ({ open, request, teamDisplayName, onClose }) => {
  if (!request) return null;
  const attendees = request.attendees.filter((a) => a.trim().length > 0);
  const notes = buildNotes(request);
  return (
    <Modal open={open} onClose={onClose} size="small" className={styles.rounded}>
      <div className={styles.modal}>
        <div className={styles.header}>
          <h3 className={styles.title}>Request Summary</h3>
          <span className={`${styles.statusPill} ${styles[`status_${request.status}`]}`}>
            {STATUS_LABEL[request.status]}
          </span>
        </div>
        <div className={styles.grid}>
          <Field label="Team" value={teamDisplayName ?? request.teamId} />
          <Field label="Amount" value={`$${request.amount}`} />
          <Field label="Date of Purchase" value={formatDate(request.dateOfPurchase)} />
          <Field label="Date Submitted" value={formatDate(request.dateSubmitted)} />
          <Field
            label="Phone"
            value={request.requesterPhoneNumber || <em className={styles.empty}>Not provided</em>}
          />
          <Field
            label="Address"
            value={request.requesterAddress || <em className={styles.empty}>Not provided</em>}
          />
          <Field
            full
            label="Reason"
            value={request.reason || <em className={styles.empty}>No reason provided</em>}
          />
          <Field
            full
            label="Attendees"
            value={
              attendees.length > 0 ? attendees.join(', ') : <em className={styles.empty}>None</em>
            }
          />
          <Field
            full
            label="Receipt"
            value={
              request.receiptUrl ? (
                <a
                  className={styles.receiptLink}
                  href={request.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {request.receiptUrl}
                </a>
              ) : (
                <em className={styles.empty}>No receipt attached</em>
              )
            }
          />
        </div>
        <div className={styles.notesSection}>
          <h4 className={styles.notesTitle}>Notes</h4>
          {notes.length === 0 ? (
            <em className={styles.empty}>No notes yet</em>
          ) : (
            <ul className={styles.notesList}>
              {notes.map((note, i) => (
                <li key={i} className={styles.noteItem}>
                  <div className={styles.noteMeta}>
                    <span className={styles.noteAuthor}>{note.author}</span>
                    <span className={styles.noteKind}>
                      {note.kind === 'status'
                        ? `changed status to ${STATUS_LABEL[note.status!]}`
                        : 'added a note'}
                    </span>
                    <span className={styles.noteTime}>{formatDateTime(note.at)}</span>
                  </div>
                  <div className={styles.noteContent}>{note.content}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.footer}>
          <Button basic onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default RequestSummaryModal;
