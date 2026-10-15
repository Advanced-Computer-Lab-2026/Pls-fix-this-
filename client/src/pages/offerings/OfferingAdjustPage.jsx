// Req 25: bring an offering back in step with its course's hours (2 hours = 1 weekly meeting).
// Lists what each group needs; an extra meeting is removed automatically (the earliest of the week
// are kept), a missing one is added by choosing a safe time. An upcoming offering has to be
// resolved here; for an ongoing one the list is for information, since students already attend it.
//
// Opened from the offering's page, or from the course form when new hours are waiting to be saved.
// Then location.state holds queue (every offering to adjust), returnTo, and pending: the course
// update itself ({ courseId, code, changes, hours }). The offerings are checked against the NEW
// hours, the update is saved here once all of them match, and it can be given up at any point.
// Nothing about the course is saved before that: the server refuses hours its offerings do not match.
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, Icon, Spinner, StatusBadge, useToast } from '../../components/ui';
import { SlotDialog } from './SlotDialog.jsx';
import { changeText, termName } from './offeringFields.js';
import './offerings.css';

export function OfferingAdjustPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const queue = location.state?.queue ?? [];
  const returnTo = location.state?.returnTo ?? `/admin/offerings/${id}`;
  const pending = location.state?.pending ?? null;
  const newHours = pending?.hours;
  const proposed = newHours ? `?${new URLSearchParams(newHours)}` : '';
  const [savingCourse, setSavingCourse] = useState(false);

  const [needed, setNeeded] = useState(null); // the changes-needed answer
  const [offering, setOffering] = useState(null); // the full offering, for the slot dialog
  const [phase, setPhase] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(''); // which change is being applied
  const [actionError, setActionError] = useState('');
  const [adding, setAdding] = useState(null); // the change a meeting is being added for

  const load = useCallback(async () => {
    const [changes, details] = await Promise.all([api.get(`/course-offerings/${id}/changes-needed${proposed}`), api.get(`/course-offerings/${id}`)]);
    setNeeded(changes);
    setOffering(details.offering);
    const { term } = await api.get(`/academic-terms/${details.offering.term._id}`);
    setPhase(term.phase);
  }, [id, proposed]);

  useEffect(() => {
    setNeeded(null);
    setError(null);
    setActionError('');
    load().catch(setError);
  }, [load]);

  async function reduce(change) {
    const key = `${change.type}-${change.groupNumber}`;
    setBusy(key);
    setActionError('');
    try {
      const result = await api.post(`/course-offerings/${id}/reduce-meetings${proposed}`, { type: change.type, groupNumber: change.groupNumber });
      toast.success(result.message);
      await load();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function handleAdded() {
    setAdding(null);
    toast.success('Slot added');
    await load().catch(setError);
  }

  const back = (
    <Link to={`/admin/offerings/${id}`} className="offering-back" data-testid="adjust-back">
      <Icon name="chevronLeft" size={16} /> The offering
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="adjust-page">
        {back}
        <p className="notice notice-danger" data-testid="adjust-error">
          {error.message}
        </p>
      </div>
    );
  }
  if (!needed || !offering || !phase) return <Spinner fullPage />;

  const { changes, notes, hours, course } = needed;
  const resolved = changes.length === 0;
  // Students already attend an ongoing offering, and an ended one is history: only an offering
  // that has not started must match its course before the administrator moves on
  // ...unless new hours are waiting: they cannot be saved while any offering differs from them
  const mustResolve = Boolean(pending) || phase === 'upcoming' || phase === 'registration';
  const position = queue.findIndex((entry) => String(entry.offeringId) === String(id));
  const next = position >= 0 ? queue[position + 1] : null;

  function leave() {
    if (next) navigate(`/admin/offerings/${next.offeringId}/adjust`, { state: { queue, returnTo, pending } });
    else navigate(returnTo);
  }

  // Every offering matches the new hours: now the course update itself is saved. The server checks
  // all of the course's offerings again and answers 409 if one still differs.
  async function saveCourse() {
    setSavingCourse(true);
    setActionError('');
    try {
      const { course: saved } = await api.patch(`/courses/${pending.courseId}`, pending.changes);
      toast.success(`${saved.code} saved with its new hours`);
      navigate(returnTo);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSavingCourse(false);
    }
  }

  function cancelUpdate() {
    toast.success(`${pending.code} keeps its hours: the update was cancelled`);
    navigate(returnTo);
  }

  return (
    <div className="page" data-testid="adjust-page">
      {back}
      <header className="page-header">
        <div>
          <h1>
            Adjust <span className="tabular">{course.code}</span> to its hours
          </h1>
          <p>
            {termName(offering.term)}. {course.name} has {hours.lecture} lecture, {hours.tutorial} tutorial and {hours.lab} lab hours; 2
            hours are 1 weekly meeting.
          </p>
        </div>
        {queue.length > 1 && position >= 0 && (
          <StatusBadge status={`Offering ${position + 1} of ${queue.length}`} tone="info" testId="adjust-position" />
        )}
      </header>

      {pending && (
        <p className="notice" data-testid="adjust-pending">
          The new hours of <span className="tabular">{pending.code}</span> are not saved yet. They are saved once every offering below
          has the weekly meetings they call for. Cancel the update to keep the course's hours as they are.
        </p>
      )}

      {actionError && (
        <p role="alert" className="notice notice-danger" data-testid="adjust-action-error">
          {actionError}
        </p>
      )}

      <section className="panel stack">
        {resolved ? (
          <p className="notice notice-success" data-testid="adjust-resolved">
            Every group meets as often as the course's hours call for.
          </p>
        ) : (
          <>
            <p className={`notice ${mustResolve ? 'notice-danger' : ''}`} data-testid="adjust-must">
              {pending
                ? 'Resolve every change below, or cancel the update: the new hours cannot be saved while this offering differs from them.'
                : mustResolve
                  ? 'This offering has not started yet: resolve every change below before leaving.'
                  : 'This offering is already running, so these changes are optional: its students attend it as it is.'}
            </p>
            <ul className="adjust-list" data-testid="adjust-changes">
              {changes.map((change) => {
                const key = `${change.type}-${change.groupNumber}`;
                return (
                  <li key={key} className="adjust-change" data-testid="adjust-change">
                    <span>{changeText(change)}</span>
                    {change.change === 'remove' ? (
                      <span className="row">
                        <Button variant="danger" size="sm" onClick={() => reduce(change)} loading={busy === key} disabled={Boolean(busy)} testId="adjust-reduce">
                          Remove the latest {change.count === 1 ? 'meeting' : `${change.count} meetings`}
                        </Button>
                        <Link to={`/admin/offerings/${id}`} className="field-hint">
                          or choose which to delete
                        </Link>
                      </span>
                    ) : (
                      <Button size="sm" onClick={() => setAdding(change)} disabled={Boolean(busy)} testId="adjust-add">
                        Add a meeting
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {notes.length > 0 && (
          <ul className="notice adjust-notes" data-testid="adjust-notes">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}

        <div className="row">
          {pending && !next ? (
            <Button onClick={saveCourse} loading={savingCourse} disabled={!resolved} testId="adjust-save-course">
              Save the new hours
            </Button>
          ) : (
            <Button onClick={leave} disabled={mustResolve && !resolved} testId="adjust-done">
              {next ? `Next: ${next.term}` : 'Done'}
            </Button>
          )}
          {pending && (
            <Button variant="ghost" onClick={cancelUpdate} disabled={savingCourse} testId="adjust-cancel-update">
              Cancel the update
            </Button>
          )}
          {mustResolve && !resolved && <span className="field-hint">Enabled once nothing is left to change.</span>}
        </div>
      </section>

      {adding && (
        <SlotDialog
          offering={offering}
          preset={{ type: adding.type, groupNumber: adding.groupNumber, lectureGroup: adding.lectureGroup }}
          hours={newHours}
          onDone={handleAdded}
          onCancel={() => setAdding(null)}
        />
      )}
    </div>
  );
}
