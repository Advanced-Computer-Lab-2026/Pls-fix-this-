// Bring the other courses of a study group up to this offering's groups. Offerings are free to
// have different numbers of tutorial and lab groups; after a group is added to one course (lecture
// group 1 now has 11 tutorials), this screen lists the same group for every other course of that
// study group in the term, to add one after the other with its own time and room.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, Icon, Spinner, useToast } from '../../components/ui';
import { SlotDialog } from './SlotDialog.jsx';
import './offerings.css';

export function OfferingGroupsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [result, setResult] = useState(null); // the missing-groups answer
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(null); // { offering (full details), group }
  const [opening, setOpening] = useState('');
  const [actionError, setActionError] = useState('');

  const load = useCallback(() => api.get(`/course-offerings/${id}/missing-groups`).then(setResult), [id]);
  useEffect(() => {
    setResult(null);
    setError(null);
    load().catch(setError);
  }, [load]);

  // The slot dialog needs the other offering itself (its instructors, its existing groups)
  async function open(other, group) {
    const key = `${other.offeringId}-${group.type}-${group.groupNumber}`;
    setOpening(key);
    setActionError('');
    try {
      const { offering } = await api.get(`/course-offerings/${other.offeringId}`);
      setAdding({ offering, group });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setOpening('');
    }
  }

  async function handleAdded() {
    const { offering, group } = adding;
    setAdding(null);
    toast.success(`${group.type} ${group.groupNumber} added to ${offering.course.code}`);
    await load().catch(setError);
  }

  const back = (
    <Link to={`/admin/offerings/${id}`} className="offering-back" data-testid="groups-back">
      <Icon name="chevronLeft" size={16} /> The offering
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="groups-page">
        {back}
        <p className="notice notice-danger" data-testid="groups-error">
          {error.message}
        </p>
      </div>
    );
  }
  if (!result) return <Spinner fullPage />;

  const total = result.offerings.reduce((sum, other) => sum + other.missing.length, 0);

  return (
    <div className="page" data-testid="groups-page">
      {back}
      <header className="page-header">
        <div>
          <h1>
            Add <span className="tabular">{result.course.code}</span>'s groups to the other courses
          </h1>
          <p>
            Courses of the same major and semester in this term that have fewer tutorial or lab groups than {result.course.code}. Each
            new slot gets its own time and room.
          </p>
        </div>
      </header>

      {actionError && (
        <p role="alert" className="notice notice-danger" data-testid="groups-action-error">
          {actionError}
        </p>
      )}

      <section className="panel stack">
        {total === 0 ? (
          <p className="notice notice-success" data-testid="groups-resolved">
            Every other course of this study group has the same tutorial and lab groups.
          </p>
        ) : (
          result.offerings.map((other) => (
            <div className="stack" key={other.offeringId} data-testid="groups-offering" data-code={other.course.code}>
              <h2>
                <Link to={`/admin/offerings/${other.offeringId}`}>
                  <span className="tabular">{other.course.code}</span> {other.course.name}
                </Link>
              </h2>
              <ul className="adjust-list">
                {other.missing.map((group) => {
                  const key = `${other.offeringId}-${group.type}-${group.groupNumber}`;
                  return (
                    <li className="adjust-change" key={key} data-testid="groups-missing">
                      <span>
                        {group.type} {group.groupNumber} <span className="muted">(lecture group {group.lectureGroup})</span>
                      </span>
                      <Button size="sm" onClick={() => open(other, group)} loading={opening === key} disabled={Boolean(opening)} testId="groups-add">
                        Add {group.type} {group.groupNumber}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}

        <div className="row">
          <Button variant={total === 0 ? 'primary' : 'secondary'} onClick={() => navigate(`/admin/offerings/${id}`)} testId="groups-done">
            {total === 0 ? 'Done' : 'Finish later'}
          </Button>
        </div>
      </section>

      {adding && (
        <SlotDialog
          offering={adding.offering}
          preset={{ type: adding.group.type, groupNumber: adding.group.groupNumber, lectureGroup: adding.group.lectureGroup, major: adding.group.major }}
          onDone={handleAdded}
          onCancel={() => setAdding(null)}
        />
      )}
    </div>
  );
}
