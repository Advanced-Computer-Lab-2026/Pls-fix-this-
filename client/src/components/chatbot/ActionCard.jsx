// What the assistant prepared for the student, under its answer: a study-room booking, a message to
// their advisor, a one-time event or their exams for their Google Calendar, or a way to sit an exam
// clash (or withdrawing a back-to-back request). The assistant never books or sends anything itself: this card's button does, after
// an inline "are you sure?", through POST /chatbot/actions/:actionId/confirm, and only once (the
// server refuses a second time). "Not now" / "Discard" closes it (POST …/dismiss).
// card: { type: 'action', variant: 'roomBooking' | 'advisorMessage' | 'calendarEvent' | 'examEvents'
//         | 'examClashChoice' | 'examClashWithdraw', actionId,
//         status: 'proposed' | 'running' | 'done' | 'failed' | 'dismissed' | 'replaced' | 'expired',
//         details, result?, error?, errorDetails? }
// A reloaded chat gets each card with its live status, so a booked room shows as booked, not as a
// button to press again. A newer card of the same kind replaces an open one ("make it shorter"), so
// two versions can't both be sent (useChat marks it at once; the server refuses the old one anyway).
// replacedOpenCards (below) is that rule, used by useChat.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, Icon, Notice, TextArea } from '../ui';
import { formatDay, timeRange } from '../../pages/rooms/roomFormat.js';
import { useChatActions } from './ChatActionsContext.js';

// The advisor chat's limit (conversations.rules.js MAX_MESSAGE_LENGTH)
export const MAX_MESSAGE_LENGTH = 2000;

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// The card's state and its two requests. After a confirmation or a discard, the chat keeps the card's
// new state and shows the outcome line the server added (onActionDone, from ChatWidget).
function useActionCard(card) {
  const { onActionDone } = useChatActions();
  const [current, setCurrent] = useState(card);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null); // a refused request: already done in another tab, expired…
  const [closed, setClosed] = useState(false); // the server refused it for good (404, 409): no more buttons

  async function post(path, body) {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await api.post(`/chatbot/actions/${card.actionId}/${path}`, body);
      setCurrent(answer.card);
      setConfirming(false);
      onActionDone?.(answer);
    } catch (err) {
      setProblem(err.message);
      setConfirming(false);
      if (err.status === 404 || err.status === 409) setClosed(true);
    } finally {
      setBusy(false);
    }
  }

  const status = current.status;
  return {
    current,
    status,
    open: status === 'proposed' && !closed,
    busy,
    problem,
    confirming,
    askToConfirm: () => setConfirming(true),
    cancelConfirm: () => setConfirming(false),
    confirm: (body) => post('confirm', body),
    dismiss: () => post('dismiss'),
  };
}

function Eyebrow({ icon, children }) {
  return (
    <p className="chat-action-eyebrow">
      <Icon name={icon} size={14} /> {children}
    </p>
  );
}

function Done({ children }) {
  return (
    <p className="chat-action-done" role="status">
      <Icon name="check" size={16} /> {children}
    </p>
  );
}

const Muted = ({ children }) => <p className="chat-action-muted">{children}</p>;

function Confirm({ label, question, yes, busy, onYes, onCancel }) {
  return (
    <div className="chat-action-confirm" role="group" aria-label={label} data-testid="chat-action-confirm">
      <p>{question}</p>
      <div className="chat-action-buttons">
        <Button variant="primary" icon="check" loading={busy} disabled={busy} onClick={onYes} data-testid="chat-action-yes">
          {yes}
        </Button>
        <Button variant="plain" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Failure({ title, card }) {
  const details = card.errorDetails ?? [];
  return (
    <Notice tone="danger" title={title}>
      {details.length > 1 ? (
        <ul className="chat-action-list">
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      ) : (
        card.error
      )}
    </Notice>
  );
}

const EYEBROW = {
  roomBooking: { proposed: 'Ready to book', running: 'Booking…', done: 'Booked', failed: 'Not booked', dismissed: 'Not booked', replaced: 'Replaced', expired: 'Expired' },
  advisorMessage: { proposed: 'Draft', running: 'Sending…', done: 'Sent', failed: 'Not sent', dismissed: 'Discarded', replaced: 'Replaced', expired: 'Expired' },
  calendarEvent: { proposed: 'Ready to add', running: 'Adding…', done: 'Added', failed: 'Not added', dismissed: 'Not added', replaced: 'Replaced', expired: 'Expired' },
  examEvents: { proposed: 'Ready to add', running: 'Adding…', done: 'Added', failed: 'Not added', dismissed: 'Not added', replaced: 'Replaced', expired: 'Expired' },
  examClashChoice: { proposed: 'Ready to confirm', running: 'Saving…', done: 'Chosen', failed: 'Not chosen', dismissed: 'Not chosen', replaced: 'Replaced', expired: 'Expired' },
  examClashWithdraw: { proposed: 'Ready to withdraw', running: 'Withdrawing…', done: 'Withdrawn', failed: 'Not withdrawn', dismissed: 'Kept', replaced: 'Replaced', expired: 'Expired' },
};

// --- A study-room booking ---------------------------------------------------------------------

function RoomBookingCard({ card, onNavigate }) {
  const action = useActionCard(card);
  const { ask, busy: asking } = useChatActions();
  const { current, status } = action;
  const d = current.details;
  const classmates = d.classmates ?? [];
  const students = classmates.length + 1;

  return (
    <section className="chat-card chat-action" aria-label="Study room booking" data-testid="chat-action-room">
      <header className="chat-action-head">
        <Eyebrow icon="room">Study room · {EYEBROW.roomBooking[status] ?? status}</Eyebrow>
        <h3 className="chat-action-title">{d.room}</h3>
      </header>
      <dl className="chat-action-facts">
        <div>
          <dt>When</dt>
          <dd>
            {formatDay(d.date, true)} · slot {d.period}, {timeRange(d.startTime, d.endTime)}
          </dd>
        </div>
        <div>
          <dt>Where</dt>
          <dd>
            Building {d.building}, part {d.part}, floor {d.floor}
          </dd>
        </div>
        <div>
          <dt>Who</dt>
          <dd>{classmates.length ? `You + ${classmates.join(', ')}` : 'You only'}</dd>
        </div>
      </dl>

      {action.problem && <Notice tone="danger">{action.problem}</Notice>}

      {action.open &&
        (action.confirming ? (
          <Confirm
            label="Book this room"
            question={
              students > 1
                ? `Book ${d.room} for ${plural(students, 'student')}? Everyone in the group gets a confirmation email.`
                : `Book ${d.room} for you? You get a confirmation email.`
            }
            yes="Yes, book it"
            busy={action.busy}
            onYes={() => action.confirm()}
            onCancel={action.cancelConfirm}
          />
        ) : (
          <div className="chat-action-buttons">
            <Button variant="primary" icon="room" onClick={action.askToConfirm} disabled={action.busy} data-testid="chat-action-go">
              Book this room
            </Button>
            <Button variant="plain" onClick={action.dismiss} disabled={action.busy} data-testid="chat-action-dismiss">
              Not now
            </Button>
          </div>
        ))}

      {status === 'running' && <Muted>Booking it…</Muted>}
      {status === 'done' && (
        <>
          <Done>
            Booked.{' '}
            {current.result?.emailsSent
              ? `A confirmation email went to ${plural(current.result.emailsSent, 'student')}.`
              : 'It is on your bookings.'}
          </Done>
          <Link to="/study-rooms/mine" className="lp-link chat-action-link" onClick={onNavigate}>
            See my bookings
            <Icon name="chevron-right" size={16} />
          </Link>
        </>
      )}
      {status === 'failed' && (
        <>
          <Failure title="The room could not be booked" card={current} />
          {ask && (
            <button
              type="button"
              className="lp-link lp-ask"
              disabled={asking}
              onClick={() => ask(`Find me another free room on ${formatDay(d.date, true)} in slot ${d.period}`)}
            >
              <Icon name="sparkle" size={16} />
              Find me another room
            </button>
          )}
        </>
      )}
      {status === 'dismissed' && <Muted>You didn&apos;t book this room.</Muted>}
      {status === 'replaced' && <Muted>A newer booking card below replaced this one.</Muted>}
      {status === 'expired' && <Muted>This booking was never confirmed and has expired. Ask again to book a room.</Muted>}
    </section>
  );
}

// --- A message to the advisor -----------------------------------------------------------------

function AdvisorMessageCard({ card, onNavigate }) {
  const action = useActionCard(card);
  const { current, status } = action;
  const d = current.details;
  const [text, setText] = useState(d.body ?? '');
  const tooLong = text.length > MAX_MESSAGE_LENGTH;
  const empty = !text.trim();

  return (
    <section className="chat-card chat-action" aria-label="Message to your advisor" data-testid="chat-action-message">
      <header className="chat-action-head">
        <Eyebrow icon="messages">Message to your advisor · {EYEBROW.advisorMessage[status] ?? status}</Eyebrow>
        <p className="chat-action-to">
          To: <strong>{d.to}</strong>
        </p>
      </header>

      {action.open ? (
        <div className="chat-action-draft">
          <TextArea
            aria-label="Your message"
            rows={7}
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={action.busy || action.confirming}
            data-testid="chat-action-text"
          />
          <p className={`chat-action-count${tooLong ? ' is-over' : ''}`}>
            {text.length} / {MAX_MESSAGE_LENGTH}
          </p>
        </div>
      ) : (
        <blockquote className="chat-action-message-text">{d.body}</blockquote>
      )}

      {action.problem && <Notice tone="danger">{action.problem}</Notice>}

      {action.open &&
        (action.confirming ? (
          <Confirm
            label="Send this message"
            question={`Send this message to ${d.to}? They'll get an email saying you wrote.`}
            yes="Yes, send it"
            busy={action.busy}
            onYes={() => action.confirm({ body: text.trim() })}
            onCancel={action.cancelConfirm}
          />
        ) : (
          <div className="chat-action-buttons">
            <Button
              variant="primary"
              icon="send"
              onClick={action.askToConfirm}
              disabled={action.busy || empty || tooLong}
              data-testid="chat-action-go"
            >
              Send to {d.to}
            </Button>
            <Button variant="plain" onClick={action.dismiss} disabled={action.busy} data-testid="chat-action-dismiss">
              Discard
            </Button>
          </div>
        ))}

      {status === 'running' && <Muted>Sending it…</Muted>}
      {status === 'done' && (
        <>
          <Done>Sent to {d.to}.</Done>
          <Link
            to={current.result?.conversationId ? `/messages?c=${current.result.conversationId}` : '/messages'}
            className="lp-link chat-action-link"
            onClick={onNavigate}
          >
            Open the chat with your advisor
            <Icon name="chevron-right" size={16} />
          </Link>
        </>
      )}
      {status === 'failed' && <Failure title="The message was not sent" card={current} />}
      {status === 'dismissed' && <Muted>You discarded this draft.</Muted>}
      {status === 'replaced' && <Muted>A newer draft below replaced this one.</Muted>}
      {status === 'expired' && <Muted>This draft was never sent and has expired. Ask again to write it.</Muted>}
    </section>
  );
}

// --- A one-time event in the student's Google Calendar -------------------------------------------

function CalendarEventCard({ card }) {
  const action = useActionCard(card);
  const { current, status } = action;
  const d = current.details;
  const calendarName = d.calendarName ?? 'GUC Schedule';

  return (
    <section className="chat-card chat-action" aria-label="Google Calendar event" data-testid="chat-action-calendar">
      <header className="chat-action-head">
        <Eyebrow icon="terms">Google Calendar · {EYEBROW.calendarEvent[status] ?? status}</Eyebrow>
        <h3 className="chat-action-title">{d.title}</h3>
      </header>
      <dl className="chat-action-facts">
        <div>
          <dt>When</dt>
          <dd>
            {formatDay(d.date, true)} · {timeRange(d.startTime, d.endTime)}
          </dd>
        </div>
        {d.location && (
          <div>
            <dt>Where</dt>
            <dd>{d.location}</dd>
          </div>
        )}
        <div>
          <dt>Calendar</dt>
          <dd>{calendarName} · one-time event</dd>
        </div>
        {d.notes && (
          <div>
            <dt>Notes</dt>
            <dd>{d.notes}</dd>
          </div>
        )}
      </dl>

      {action.problem && <Notice tone="danger">{action.problem}</Notice>}

      {action.open &&
        (action.confirming ? (
          <Confirm
            label="Add to Google Calendar"
            question={`Add "${d.title}" to your ${calendarName} calendar in Google?`}
            yes="Yes, add it"
            busy={action.busy}
            onYes={() => action.confirm()}
            onCancel={action.cancelConfirm}
          />
        ) : (
          <div className="chat-action-buttons">
            <Button variant="primary" icon="terms" onClick={action.askToConfirm} disabled={action.busy} data-testid="chat-action-go">
              Add to Google Calendar
            </Button>
            <Button variant="plain" onClick={action.dismiss} disabled={action.busy} data-testid="chat-action-dismiss">
              Not now
            </Button>
          </div>
        ))}

      {status === 'running' && <Muted>Adding it…</Muted>}
      {status === 'done' && (
        <>
          <Done>Added to your {calendarName} calendar.</Done>
          {current.result?.htmlLink && (
            <a href={current.result.htmlLink} target="_blank" rel="noopener noreferrer" className="lp-link chat-action-link">
              Open in Google Calendar
              <Icon name="chevron-right" size={16} />
            </a>
          )}
        </>
      )}
      {status === 'failed' && <Failure title="The event was not added" card={current} />}
      {status === 'dismissed' && <Muted>You didn&apos;t add this event.</Muted>}
      {status === 'replaced' && <Muted>A newer event card below replaced this one.</Muted>}
      {status === 'expired' && <Muted>This event was never added and has expired. Ask again to add it.</Muted>}
    </section>
  );
}

// --- The student's exams in their Google Calendar --------------------------------------------------

const examTime = (event) => (event.allDay ? 'All day' : timeRange(event.startTime, event.endTime));

function ExamEventsCard({ card }) {
  const action = useActionCard(card);
  const { current, status } = action;
  const d = current.details;
  const events = d.events ?? [];
  const calendarName = d.calendarName ?? 'GUC Schedule';
  const added = current.result?.added ?? [];
  const skipped = current.result?.skipped ?? [];

  return (
    <section className="chat-card chat-action" aria-label="Exams for Google Calendar" data-testid="chat-action-exams">
      <header className="chat-action-head">
        <Eyebrow icon="exam">Google Calendar · {EYEBROW.examEvents[status] ?? status}</Eyebrow>
        <h3 className="chat-action-title">{plural(events.length, 'exam')}</h3>
      </header>
      <dl className="chat-action-facts">
        {events.map((event) => (
          <div key={`${event.title}-${event.date}`}>
            <dt>{event.title}</dt>
            <dd>
              {formatDay(event.date, true)} · {examTime(event)}
            </dd>
          </div>
        ))}
        <div>
          <dt>Calendar</dt>
          <dd>{calendarName} · exams already there are skipped</dd>
        </div>
      </dl>

      {action.problem && <Notice tone="danger">{action.problem}</Notice>}

      {action.open &&
        (action.confirming ? (
          <Confirm
            label="Add to Google Calendar"
            question={`Add ${plural(events.length, 'exam')} to your ${calendarName} calendar in Google?`}
            yes="Yes, add them"
            busy={action.busy}
            onYes={() => action.confirm()}
            onCancel={action.cancelConfirm}
          />
        ) : (
          <div className="chat-action-buttons">
            <Button variant="primary" icon="terms" onClick={action.askToConfirm} disabled={action.busy} data-testid="chat-action-go">
              Add to Google Calendar
            </Button>
            <Button variant="plain" onClick={action.dismiss} disabled={action.busy} data-testid="chat-action-dismiss">
              Not now
            </Button>
          </div>
        ))}

      {status === 'running' && <Muted>Adding them…</Muted>}
      {status === 'done' && (
        <>
          <Done>
            {added.length ? `Added ${plural(added.length, 'exam')} to your ${calendarName} calendar.` : 'Nothing new to add.'}
            {skipped.length ? ` ${plural(skipped.length, 'exam')} ${skipped.length === 1 ? 'was' : 'were'} already there.` : ''}
          </Done>
          {current.result?.htmlLink && (
            <a href={current.result.htmlLink} target="_blank" rel="noopener noreferrer" className="lp-link chat-action-link">
              Open in Google Calendar
              <Icon name="chevron-right" size={16} />
            </a>
          )}
        </>
      )}
      {status === 'failed' && <Failure title="The exams were not added" card={current} />}
      {status === 'dismissed' && <Muted>You didn&apos;t add these exams.</Muted>}
      {status === 'replaced' && <Muted>A newer card below replaced this one.</Muted>}
      {status === 'expired' && <Muted>These exams were never added and the card has expired. Ask again to add them.</Muted>}
    </section>
  );
}

// --- An exam clash: a way to sit it, or withdrawing a back-to-back request -----------------------

const clashTitle = (d) => `${d.kind === 'final' ? 'Final' : 'Midterm'} clash: ${(d.exams ?? []).map((e) => e.courseCode).join(' and ')}`;

function ClashExams({ exams = [] }) {
  return exams.map((exam) => (
    <div key={exam.courseCode}>
      <dt>{exam.courseCode}</dt>
      <dd>
        {formatDay(exam.date, true)} · {timeRange(exam.startTime, exam.endTime)}
      </dd>
    </div>
  ));
}

function ExamClashChoiceCard({ card, onNavigate }) {
  const action = useActionCard(card);
  const { current, status } = action;
  const d = current.details;
  const warnings = d.warnings ?? [];

  return (
    <section className="chat-card chat-action" aria-label="Exam clash choice" data-testid="chat-action-clash">
      <header className="chat-action-head">
        <Eyebrow icon="exam">Exam clash · {EYEBROW.examClashChoice[status] ?? status}</Eyebrow>
        <h3 className="chat-action-title">{clashTitle(d)}</h3>
      </header>
      <dl className="chat-action-facts">
        <ClashExams exams={d.exams} />
        <div>
          <dt>Your choice</dt>
          <dd>{d.summary}</dd>
        </div>
        <div>
          <dt>Then</dt>
          <dd>{d.needsApproval ? 'Waits for the coordinator’s approval (they assign the hall)' : 'Arranged at once'}</dd>
        </div>
        {d.note && (
          <div>
            <dt>Note</dt>
            <dd>{d.note}</dd>
          </div>
        )}
        <div>
          <dt>Choose by</dt>
          <dd>{formatDay(d.deadline, true)}</dd>
        </div>
      </dl>
      {warnings.length > 0 && (
        <Notice tone="warning" title="Good to know">
          <ul className="chat-action-list">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Notice>
      )}

      {action.problem && <Notice tone="danger">{action.problem}</Notice>}

      {action.open &&
        (action.confirming ? (
          <Confirm
            label="Confirm this way"
            question={d.needsApproval ? 'Ask the coordinator to approve sitting these exams back-to-back?' : `Sit your exams this way: ${d.summary}?`}
            yes="Yes, confirm"
            busy={action.busy}
            onYes={() => action.confirm()}
            onCancel={action.cancelConfirm}
          />
        ) : (
          <div className="chat-action-buttons">
            <Button variant="primary" icon="check" onClick={action.askToConfirm} disabled={action.busy} data-testid="chat-action-go">
              Confirm this way
            </Button>
            <Button variant="plain" onClick={action.dismiss} disabled={action.busy} data-testid="chat-action-dismiss">
              Not now
            </Button>
          </div>
        ))}

      {status === 'running' && <Muted>Saving your choice…</Muted>}
      {status === 'done' && (
        <>
          <Done>{d.needsApproval ? 'Sent to the coordinator for approval.' : 'Arranged. Your exam timetable shows it.'}</Done>
          <Link to="/exam-clashes" className="lp-link chat-action-link" onClick={onNavigate}>
            Open Exam clashes
            <Icon name="chevron-right" size={16} />
          </Link>
        </>
      )}
      {status === 'failed' && <Failure title="Your choice was not saved" card={current} />}
      {status === 'dismissed' && <Muted>You didn&apos;t choose this way.</Muted>}
      {status === 'replaced' && <Muted>A newer choice below replaced this one.</Muted>}
      {status === 'expired' && <Muted>This choice was never confirmed and has expired. Ask again, or choose on the Exam clashes page.</Muted>}
    </section>
  );
}

function ExamClashWithdrawCard({ card, onNavigate }) {
  const action = useActionCard(card);
  const { current, status } = action;
  const d = current.details;

  return (
    <section className="chat-card chat-action" aria-label="Withdraw back-to-back request" data-testid="chat-action-withdraw">
      <header className="chat-action-head">
        <Eyebrow icon="exam">Exam clash · {EYEBROW.examClashWithdraw[status] ?? status}</Eyebrow>
        <h3 className="chat-action-title">{clashTitle(d)}</h3>
      </header>
      <dl className="chat-action-facts">
        <ClashExams exams={d.exams} />
        <div>
          <dt>Your request</dt>
          <dd>{d.summary}</dd>
        </div>
      </dl>

      {action.problem && <Notice tone="danger">{action.problem}</Notice>}

      {action.open &&
        (action.confirming ? (
          <Confirm
            label="Withdraw request"
            question="Withdraw your back-to-back request? You can then choose another way before the deadline."
            yes="Yes, withdraw it"
            busy={action.busy}
            onYes={() => action.confirm()}
            onCancel={action.cancelConfirm}
          />
        ) : (
          <div className="chat-action-buttons">
            <Button variant="primary" icon="close" onClick={action.askToConfirm} disabled={action.busy} data-testid="chat-action-go">
              Withdraw request
            </Button>
            <Button variant="plain" onClick={action.dismiss} disabled={action.busy} data-testid="chat-action-dismiss">
              Keep it
            </Button>
          </div>
        ))}

      {status === 'running' && <Muted>Withdrawing it…</Muted>}
      {status === 'done' && (
        <>
          <Done>Withdrawn. Choose another way by {formatDay(d.deadline, true)}.</Done>
          <Link to="/exam-clashes" className="lp-link chat-action-link" onClick={onNavigate}>
            Open Exam clashes
            <Icon name="chevron-right" size={16} />
          </Link>
        </>
      )}
      {status === 'failed' && <Failure title="The request was not withdrawn" card={current} />}
      {status === 'dismissed' && <Muted>You kept your back-to-back request.</Muted>}
      {status === 'replaced' && <Muted>A newer card below replaced this one.</Muted>}
      {status === 'expired' && <Muted>This card has expired. Ask again, or withdraw on the Exam clashes page.</Muted>}
    </section>
  );
}

const VIEWS = {
  roomBooking: RoomBookingCard,
  advisorMessage: AdvisorMessageCard,
  calendarEvent: CalendarEventCard,
  examEvents: ExamEventsCard,
  examClashChoice: ExamClashChoiceCard,
  examClashWithdraw: ExamClashWithdrawCard,
};

// The chat's messages once an answer brought new action cards: an older card of the same kind that
// is still open shows as replaced (the server replaced it when the new one was made)
export function replacedOpenCards(messages, newCards = []) {
  const kinds = new Set(newCards.filter((card) => card?.type === 'action').map((card) => card.variant));
  if (!kinds.size) return messages;
  return messages.map((message) =>
    message.cards?.some((card) => card?.type === 'action' && card.status === 'proposed' && kinds.has(card.variant))
      ? {
          ...message,
          cards: message.cards.map((card) =>
            card?.type === 'action' && card.status === 'proposed' && kinds.has(card.variant) ? { ...card, status: 'replaced' } : card
          ),
        }
      : message
  );
}

export function ActionCard({ card, onNavigate }) {
  const View = VIEWS[card?.variant];
  if (!View || !card.actionId || !card.details) return null;
  return <View key={card.actionId} card={card} onNavigate={onNavigate} />;
}
