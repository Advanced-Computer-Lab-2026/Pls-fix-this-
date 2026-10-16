// Reqs 19 and 21: every field of one course, with its prerequisites as links, and the delete action.
// Deleting keeps the course's past offerings as history; the server says what else it removed.
// The delete is held for a few seconds behind an Undo toast before it is sent.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, Icon, NextSteps, Spinner, useToast } from '../../components/ui';
import { recommendedText, typeLabel } from './courseFields.js';
import './courses.css';
import { usePageTitle } from '../../components/layout/PageTitle.jsx';

function factsOf(course) {
  return [
    { key: 'code', label: 'Code', value: <span className="tabular">{course.code}</span> },
    { key: 'name', label: 'Name', value: course.name },
    { key: 'courseType', label: 'Type', value: typeLabel(course.courseType) },
    { key: 'faculty', label: 'Faculty', value: course.faculty },
    { key: 'creditHours', label: 'Credit hours', value: `${course.creditHours} (calculated from the hours below)` },
    { key: 'lectureHours', label: 'Lecture hours', value: course.lectureHours },
    { key: 'tutorialHours', label: 'Tutorial hours', value: course.tutorialHours },
    { key: 'labHours', label: 'Lab hours', value: course.labHours },
    { key: 'recommendedFor', label: 'Recommended for', value: recommendedText(course.recommendedFor) },
    { key: 'offeringSeasons', label: 'Offered in', value: course.offeringSeasons.join(', ') || '—' },
  ];
}

export function CourseDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  // Offerings a just-saved change of hours left out of step (from the edit form)
  const offeringsToAdjust = location.state?.offeringsToAdjust ?? [];
  // 'created' or 'updated' when arriving from the form: the next steps are offered once
  const [justSaved, setJustSaved] = useState(location.state?.saved ?? null);
  // Where Back goes: the catalogue as it was left (fromList), or, after following prerequisite
  // links, the course the link was on (trail: [{ id, code }], the courses passed through so far)
  const fromList = location.state?.fromList ?? '';
  const trail = location.state?.trail ?? [];
  const previous = trail[trail.length - 1];
  const backTo = previous ? `/admin/courses/${previous.id}` : `/admin/courses${fromList}`;
  const backState = previous ? { fromList, trail: trail.slice(0, -1) } : undefined;

  const [course, setCourse] = useState(null);
  usePageTitle(course?.code);
  const [dependents, setDependents] = useState([]); // courses that list this one as a prerequisite
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false); // waiting on the Undo countdown, then sent
  const [deleteError, setDeleteError] = useState('');
  const [deleted, setDeleted] = useState(null); // the server's summary after a delete

  useEffect(() => {
    let cancelled = false;
    setCourse(null);
    setError(null);
    setDeleted(null);
    Promise.all([api.get(`/courses/${id}`), api.get('/courses')])
      .then(([one, all]) => {
        if (cancelled) return;
        setCourse(one.course);
        setDependents(all.courses.filter((other) => other.prerequisites.some((prerequisite) => prerequisite._id === id)));
      })
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, [id]);

  function handleDelete() {
    setConfirming(false);
    setDeleteError('');
    setDeleting(true);
    toast.undoable({
      message: `Deleting ${course.code} ${course.name}`,
      undoneMessage: `${course.code} was not deleted`,
      commit: () => api.del(`/courses/${id}`),
      onUndo: () => setDeleting(false),
      onDone: (result) => {
        setDeleting(false);
        setDeleted(result);
      },
      // e.g. 409: the course has an ongoing offering; the server's reason is shown on the page
      onError: (err) => {
        setDeleting(false);
        setDeleteError(err.message);
      },
    });
  }

  const back = (
    <Link to={backTo} state={backState} className="course-back" data-testid="course-back">
      <Icon name="chevronLeft" size={16} /> {previous ? previous.code : 'Course catalogue'}
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="course-page">
        {back}
        <p className="notice notice-danger" data-testid="course-error">
          {error.message}
        </p>
      </div>
    );
  }
  if (!course) return <Spinner fullPage />;

  if (deleted) {
    return (
      <div className="page" data-testid="course-page">
        {back}
        <div className="panel stack" data-testid="course-deleted">
          <h1>{deleted.message}</h1>
          <dl className="facts">
            <div className="fact">
              <dt>Upcoming offerings deleted</dt>
              <dd data-testid="course-deleted-offerings">{deleted.deletedOfferings}</dd>
            </div>
            <div className="fact">
              <dt>Removed from the prerequisites of</dt>
              <dd data-testid="course-deleted-prerequisites">{deleted.removedFromPrerequisitesOf.join(', ') || 'No other course'}</dd>
            </div>
          </dl>
          <p className="muted">Past offerings are kept as history. Creating a course with this code again brings it back.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page" data-testid="course-page">
      {back}
      <header className="page-header">
        <div>
          <h1>
            <span className="tabular">{course.code}</span> {course.name}
          </h1>
        </div>
        <div className="row">
          <Button onClick={() => navigate(`/admin/offerings/new?course=${encodeURIComponent(course.code)}`)} disabled={deleting} testId="course-offer">
            <Icon name="plus" size={16} />
            Offer this course
          </Button>
          <Button variant="secondary" onClick={() => navigate(`/admin/courses/${id}/edit`)} disabled={deleting} testId="course-edit">
            Edit
          </Button>
          <Button variant="danger" onClick={() => setConfirming(true)} disabled={deleting} testId="course-delete">
            <Icon name="trash" size={16} />
            {deleting ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </header>

      {justSaved && !deleting && (
        <NextSteps
          title={justSaved === 'created' ? `${course.code} added to the catalogue` : `${course.code} saved`}
          onDismiss={() => setJustSaved(null)}
          testId="course-next"
          steps={[
            { to: `/admin/offerings/new?course=${encodeURIComponent(course.code)}`, label: 'Offer it in a term', hint: 'Create its lecture, tutorial and lab groups', primary: true, testId: 'course-next-offer' },
            justSaved === 'created' && { to: '/admin/courses/new', label: 'Add another course', hint: 'Or import several from a CSV file' },
            { to: '/admin/courses', label: 'Back to the catalogue', hint: 'Every course, with search and filters' },
          ]}
        />
      )}

      {deleting && (
        <p className="notice notice-danger" role="status" data-testid="course-delete-pending">
          {course.code} will be deleted in a few seconds. Press Undo in the corner to keep it.
        </p>
      )}
      {deleteError && (
        <p role="alert" className="notice notice-danger" data-testid="course-delete-error">
          Could not delete {course.code}: {deleteError}
        </p>
      )}

      {offeringsToAdjust.length > 0 && (
        <div className="notice course-adjust" data-testid="course-adjust">
          <p>The new hours no longer match {offeringsToAdjust.length === 1 ? 'this offering' : 'these offerings'}:</p>
          <ul>
            {offeringsToAdjust.map((offering) => (
              <li key={offering.offeringId}>
                <Link to={`/admin/offerings/${offering.offeringId}/adjust`}>{offering.term}</Link> ({offering.timing}):{' '}
                {offering.changesNeeded.length} group{offering.changesNeeded.length === 1 ? '' : 's'} to adjust
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className="panel stack">
        <dl className="facts">
          {factsOf(course).map((fact) => (
            <div className="fact" key={fact.key}>
              <dt>{fact.label}</dt>
              <dd data-testid={`course-${fact.key}`}>{fact.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="panel stack">
        <h2>Prerequisites</h2>
        {course.prerequisites.length === 0 ? (
          <p className="muted" data-testid="course-prerequisites-empty">
            None. Any student may take this course.
          </p>
        ) : (
          <ul className="course-links" data-testid="course-prerequisites">
            {course.prerequisites.map((prerequisite) => (
              <li key={prerequisite._id}>
                <Link to={`/admin/courses/${prerequisite._id}`} state={{ fromList, trail: [...trail, { id, code: course.code }] }} data-testid="course-prerequisite">
                  <span className="tabular">{prerequisite.code}</span> {prerequisite.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirming}
        title={`Delete ${course.code}?`}
        tone="danger"
        confirmLabel="Delete course"
        undoable
        onConfirm={handleDelete}
        onCancel={() => setConfirming(false)}
        testId="course-delete-dialog"
        message={
          <div className="stack">
            <p>
              {course.name} leaves the catalogue and its upcoming offerings are deleted. Past offerings are kept as history.
            </p>
            {dependents.length > 0 && (
              <p data-testid="course-delete-dependents">
                It is a prerequisite of {dependents.map((other) => other.code).join(', ')} and will be removed from{' '}
                {dependents.length === 1 ? 'it' : 'them'}.
              </p>
            )}
          </div>
        }
      />
    </div>
  );
}
