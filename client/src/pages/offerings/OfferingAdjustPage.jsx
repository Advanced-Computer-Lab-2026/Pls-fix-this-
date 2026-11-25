// Bring an offering in step with its course's hours (2 hours = 1 weekly meeting per group): each
// group that meets too often or too rarely is listed with what to do. Opened from an offering, or
// from the course form when new hours are waiting: then the offerings are worked through one after
// the other (state.queue) and the course's new hours are saved at the end (state.pending).
import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, EmptyState, Notice, Panel, Skeleton, useToast } from '../../components/ui';
import { changeText, termName } from './offeringFields.js';
import './offerings.css';

export function OfferingAdjustPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const { queue = [], returnTo, pending } = location.state ?? {};
  const hours = pending?.hours;
  const position = queue.findIndex((q) => String(q.offeringId) === String(id));
  const nextInQueue = position >= 0 ? queue[position + 1] : null;

  const { data, error, reload } = useLoad(
    () =>
      Promise.all([api.get(`/course-offerings/${id}`), api.get(`/course-offerings/${id}/changes-needed`, hours)]).then(([o, c]) => ({
        offering: o.offering,
        needed: c,
      })),
    [id]
  );
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const query = hours ? `?${new URLSearchParams(hours)}` : '';

  async function reduce(change) {
    setBusy(`${change.type}-${change.groupNumber}`);
    setActionError('');
    try {
      const result = await api.post(`/course-offerings/${id}/reduce-meetings${query}`, { type: change.type, groupNumber: change.groupNumber });
      toast.success(result.message);
      reload();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy('');
    }
  }

  // Done with this offering: the next one in the queue, or save the course's waiting hours
  async function finish() {
    if (nextInQueue) {
      navigate(`/admin/offerings/${nextInQueue.offeringId}/adjust`, { state: location.state, replace: true });
      return;
    }
    if (pending) {
      setBusy('finish');
      setActionError('');
      try {
        const { course } = await api.patch(`/courses/${pending.courseId}`, pending.changes);
        toast.success(`${course.code} saved with its new hours`);
        navigate(`/admin/courses/${course._id}`, { replace: true });
      } catch (e) {
        setActionError(e.message);
        setBusy('');
      }
      return;
    }
    navigate(returnTo ?? `/admin/offerings/${id}`, { replace: true });
  }

  const offering = data?.offering;
  const changes = data?.needed.changes ?? [];
  const back = pending
    ? { to: `/admin/courses/${pending.courseId}/edit`, label: `Edit ${pending.code}` }
    : { to: `/admin/offerings/${id}`, label: offering ? offering.course.code : 'Offering' };

  if (error) {
    return (
      <>
        <PageHeader title="Check against course hours" back={back} />
        <Notice tone="danger">{error.message}</Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={offering ? `${offering.course.code} in ${termName(offering.term)}` : 'Check against course hours'}
        subtitle={
          data &&
          `The course has ${data.needed.hours.lecture} lecture, ${data.needed.hours.tutorial} tutorial and ${data.needed.hours.lab} lab hours${
            hours ? ' (the new hours, not saved yet)' : ''
          }.`
        }
        back={back}
        actions={
          queue.length > 1 && position >= 0 && <Badge tone="accent">{`Offering ${position + 1} of ${queue.length}`}</Badge>
        }
      />
      <div className="stack">
        {pending && (
          <Notice tone="info" title={`${pending.code}’s new hours are waiting`}>
            They are saved once every offering of the course matches them. Leaving now keeps the old hours.
          </Notice>
        )}
        {actionError && <Notice tone="danger">{actionError}</Notice>}
        {data?.needed.notes.map((n) => (
          <Notice key={n} tone="warning">
            {n}
          </Notice>
        ))}

        <Panel
          title="Groups to adjust"
          description="2 hours of a type make one weekly meeting per group."
          actions={
            data && (
              <Button variant="success" onClick={finish} loading={busy === 'finish'} disabled={changes.length > 0}>
                {nextInQueue ? 'Next offering' : pending ? `Save ${pending.code}` : 'Done'}
              </Button>
            )
          }
        >
          {!data ? (
            <Skeleton width="70%" />
          ) : changes.length === 0 ? (
            <EmptyState icon="check" title="Every group matches the hours">
              {nextInQueue ? 'Go on to the next offering.' : pending ? 'Save the course to finish.' : 'Nothing to change.'}
            </EmptyState>
          ) : (
            <ul className="rows">
              {changes.map((c) => (
                <li key={`${c.type}-${c.groupNumber}`} className="adjust-group">
                  <span>
                    <strong>
                      {c.type} {c.groupNumber}
                    </strong>
                    {c.lectureGroup ? <span className="text-secondary"> · lecture {c.lectureGroup}</span> : null}
                    <br />
                    <span className="text-footnote text-secondary">{changeText(c)}</span>
                  </span>
                  {c.change === 'add' ? (
                    // Opens the Edit offering page's slot editor for this group (with the new hours),
                    // which comes back here once the meeting is added
                    <Button
                      size="sm"
                      icon="plus"
                      onClick={() =>
                        navigate(`/admin/offerings/${id}/edit?slot=new`, {
                          state: {
                            adjust: {
                              hours,
                              preset: { type: c.type, groupNumber: c.groupNumber, lectureGroup: c.lectureGroup },
                              returnState: location.state,
                            },
                          },
                        })
                      }
                    >
                      Add a meeting
                    </Button>
                  ) : (
                    <Button size="sm" loading={busy === `${c.type}-${c.groupNumber}`} disabled={Boolean(busy)} onClick={() => reduce(c)}>
                      Remove the latest {c.count === 1 ? 'meeting' : `${c.count} meetings`}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
