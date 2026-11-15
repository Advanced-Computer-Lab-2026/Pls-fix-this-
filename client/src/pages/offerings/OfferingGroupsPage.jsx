// The tutorial and lab groups this offering has that the study group's other courses in the term
// still lack. Not an error: a list to work through, adding the same group to each course in one step.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, EmptyState, Notice, Panel, Skeleton, useToast } from '../../components/ui';
import { SlotDialog } from './SlotDialog.jsx';

export function OfferingGroupsPage() {
  const { id } = useParams();
  const toast = useToast();
  const { data, error, reload } = useLoad(() => api.get(`/course-offerings/${id}/missing-groups`), [id]);
  const [adding, setAdding] = useState(null); // { offering, group }
  const [opening, setOpening] = useState('');
  const [openError, setOpenError] = useState('');

  // The other offering is needed in full (its instructors, groups) for the slot dialog
  async function open(other, group) {
    setOpening(`${other.offeringId}-${group.type}-${group.groupNumber}`);
    setOpenError('');
    try {
      const { offering } = await api.get(`/course-offerings/${other.offeringId}`);
      setAdding({ offering, group });
    } catch (e) {
      setOpenError(e.message);
    } finally {
      setOpening('');
    }
  }

  const back = { to: `/admin/offerings/${id}`, label: data?.course.code ?? 'Offering' };

  return (
    <>
      <PageHeader
        title="Groups the other courses lack"
        subtitle={data && `Tutorial and lab groups ${data.course.code} has that other courses of its study group don’t.`}
        back={back}
      />
      <div className="stack">
        {error && <Notice tone="danger">{error.message}</Notice>}
        {openError && <Notice tone="danger">{openError}</Notice>}
        {!data && !error ? (
          <Panel>
            <Skeleton width="60%" />
          </Panel>
        ) : data?.offerings.length === 0 ? (
          <Panel>
            <EmptyState icon="check" title="Every course has the same groups" action={<Button to={back.to}>Back to {data.course.code}</Button>}>
              Nothing is missing anywhere in the study group.
            </EmptyState>
          </Panel>
        ) : (
          data?.offerings.map((other) => (
            <Panel key={other.offeringId} title={`${other.course.code} · ${other.course.name}`} description={`${other.missing.length} group${other.missing.length === 1 ? '' : 's'} missing`}>
              <ul className="rows">
                {other.missing.map((g) => (
                  <li key={`${g.type}-${g.groupNumber}`} className="adjust-group">
                    <span className="inline">
                      <strong>
                        {g.type} {g.groupNumber}
                      </strong>
                      <span className="text-secondary">lecture {g.lectureGroup}</span>
                      {g.major && <Badge>{g.major}</Badge>}
                    </span>
                    <Button size="sm" icon="plus" loading={opening === `${other.offeringId}-${g.type}-${g.groupNumber}`} onClick={() => open(other, g)}>
                      Add to {other.course.code}
                    </Button>
                  </li>
                ))}
              </ul>
            </Panel>
          ))
        )}
      </div>

      {adding && (
        <SlotDialog
          offering={adding.offering}
          preset={adding.group}
          onCancel={() => setAdding(null)}
          onDone={() => {
            toast.success(`${adding.group.type} ${adding.group.groupNumber} added to ${adding.offering.course.code}`);
            setAdding(null);
            reload();
          }}
        />
      )}
    </>
  );
}
