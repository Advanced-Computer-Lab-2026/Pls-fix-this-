// Reqs 19 and 21: one course in full, its prerequisites as links, and Delete. Deleting keeps past
// offerings as history; the server says what else it removed.
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, Button, ConfirmDialog, DescriptionList, EmptyState, Notice, Panel, Skeleton, useToast,
} from '../../components/ui';
import { HOURS, recommendedText, typeLabel } from './courseFields.js';
import { CourseEditDialog } from './CourseFormPage.jsx';

export function CourseDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const toast = useToast();
  const offeringsToAdjust = location.state?.offeringsToAdjust ?? [];
  // Back: the catalogue as it was left, or the course whose prerequisite link was followed
  const fromList = location.state?.fromList ?? '';
  const trail = location.state?.trail ?? [];
  const previous = trail[trail.length - 1];
  const back = previous
    ? { to: `/admin/courses/${previous.id}`, label: previous.code }
    : { to: `/admin/courses${fromList}`, label: 'Course catalogue' };

  const { data, error, reload } = useLoad(
    () => Promise.all([api.get(`/courses/${id}`), api.get('/courses')]).then(([one, all]) => ({
      course: one.course,
      dependents: all.courses.filter((c) => c.prerequisites.some((p) => p._id === id)),
    })),
    [id]
  );
  const [confirming, setConfirming] = useState(false);
  const [editingCourse, setEditingCourse] = useState(false); // the edit dialog (reqs 18 and 20)
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleted, setDeleted] = useState(null);

  async function remove() {
    setDeleting(true);
    setDeleteError('');
    try {
      const result = await api.del(`/courses/${id}`);
      setDeleted(result);
      setConfirming(false);
      toast.success(result.message ?? `${data.course.code} deleted`);
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleting(false);
    }
  }

  if (error) {
    return (
      <>
        <PageHeader title="Course" back={back} />
        <Notice tone="danger" title={error.status === 404 ? 'Course not found' : 'Couldn’t load this course'}>
          {error.status === 404 ? 'It may have been deleted.' : error.message}
        </Notice>
      </>
    );
  }

  const course = data?.course;

  if (deleted) {
    return (
      <>
        <PageHeader title={`${course.code} deleted`} back={{ to: `/admin/courses${fromList}`, label: 'Course catalogue' }} />
        <Panel>
          <div className="stack-sm">
            <DescriptionList
              columns={2}
              items={[
                { label: 'Upcoming offerings deleted', value: deleted.deletedOfferings },
                { label: 'Removed from the prerequisites of', value: deleted.removedFromPrerequisitesOf?.join(', ') || 'No other course' },
              ]}
            />
            <p className="text-footnote text-secondary">
              Past offerings stay as history. Creating a course with this code again brings it back.
            </p>
          </div>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={course ? `${course.code} · ${course.name}` : 'Course'}
        subtitle={course && `${typeLabel(course.courseType)} course · ${course.creditHours} credit hours`}
        back={back}
        actions={
          course && (
            <>
              <Button icon="edit" onClick={() => setEditingCourse(true)}>
                Edit
              </Button>
              <Button variant="destructive" icon="trash" onClick={() => setConfirming(true)}>
                Delete
              </Button>
            </>
          )
        }
      />

      <div className="stack">
        {offeringsToAdjust.length > 0 && (
          <Notice tone="warning" title="Some offerings no longer match the new hours">
            <ul>
              {offeringsToAdjust.map((o) => (
                <li key={o.offeringId}>
                  <Link to={`/admin/offerings/${o.offeringId}/adjust`}>{o.term}</Link> ({o.timing}): {o.changesNeeded.length} group
                  {o.changesNeeded.length === 1 ? '' : 's'} to adjust
                </li>
              ))}
            </ul>
          </Notice>
        )}

        <div className="split">
          <Panel title="Details">
            {!course ? (
              <Skeleton width="80%" />
            ) : (
              <DescriptionList
                items={[
                  { label: 'Code', value: <span className="tabular">{course.code}</span> },
                  { label: 'Type', value: typeLabel(course.courseType) },
                  { label: 'Faculty', value: course.faculty },
                  ...HOURS.map(([key, label]) => ({ label: `${label} hours`, value: course[key] })),
                  { label: 'Recommended for', value: recommendedText(course.recommendedFor), wide: true },
                  { label: 'Offered in', value: course.offeringSeasons.join(', ') },
                ]}
              />
            )}
          </Panel>

          <Panel title="Credit hours" description="Lecture + tutorial + lab. 2 hours make one weekly meeting.">
            {course && (
              <div className="figures">
                <div className="figure">
                  <span className="figure-value">{course.creditHours}</span>
                  <span className="figure-label">Credit hours</span>
                </div>
                <div className="figure">
                  <span className="figure-value">{HOURS.reduce((n, [k]) => n + Math.ceil(course[k] / 2), 0)}</span>
                  <span className="figure-label">Weekly meetings</span>
                </div>
              </div>
            )}
          </Panel>
        </div>

        <div className="columns-2">
          <Panel title="Prerequisites" description="Courses a student must pass first.">
            {course && course.prerequisites.length === 0 ? (
              <p className="text-callout text-secondary">None. Any student may take this course.</p>
            ) : (
              <ul className="rows">
                {course?.prerequisites.map((p) => (
                  <li key={p._id}>
                    <Link to={`/admin/courses/${p._id}`} state={{ fromList, trail: [...trail, { id, code: course.code }] }}>
                      <strong className="tabular">{p.code}</strong> {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Required by" description="Courses that list this one as a prerequisite.">
            {data && data.dependents.length === 0 ? (
              <EmptyState icon="courses" title="No course needs it" />
            ) : (
              <ul className="rows">
                {data?.dependents.map((c) => (
                  <li key={c._id} className="inline-between">
                    <Link to={`/admin/courses/${c._id}`} state={{ fromList, trail: [...trail, { id, code: course.code }] }}>
                      <strong className="tabular">{c.code}</strong> {c.name}
                    </Link>
                    <Badge>{typeLabel(c.courseType)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {course && (
        <ConfirmDialog
          open={confirming}
          destructive
          title={`Delete ${course.code}?`}
          confirmLabel="Delete course"
          loading={deleting}
          onConfirm={remove}
          onCancel={() => {
            setConfirming(false);
            setDeleteError('');
          }}
          message={
            <div className="stack-sm">
              <p>{course.name} leaves the catalogue and its upcoming offerings are deleted. Past offerings stay as history.</p>
              {data.dependents.length > 0 && (
                <p>
                  It’s a prerequisite of {data.dependents.map((c) => c.code).join(', ')}, and will be removed from{' '}
                  {data.dependents.length === 1 ? 'it' : 'them'}.
                </p>
              )}
              {deleteError && <Notice tone="danger">{deleteError}</Notice>}
            </div>
          }
        />
      )}
      {editingCourse && (
        <CourseEditDialog
          id={id}
          onClose={() => setEditingCourse(false)}
          onSaved={() => {
            setEditingCourse(false);
            reload();
          }}
        />
      )}
    </>
  );
}
