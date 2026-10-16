// Reqs 18 and 20: create a course, or edit one (the same form, prefilled). Credit hours are never
// typed: they are the sum of the hours. The server owns the rules and its message is shown in full.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, Field, Icon, Spinner, useToast } from '../../components/ui';
import {
  COURSE_TYPES, EMPTY_COURSE, MAJORS, SEASONS, SEMESTERS, changedBody, creditHoursOf, fieldsNamedIn, toBody, toFormValues,
} from './courseFields.js';
import './courses.css';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.jsx';

const SEMESTER_OPTIONS = [{ value: '', label: 'No fixed semester' }, ...SEMESTERS.map((n) => ({ value: String(n), label: `Semester ${n}` }))];

export function CourseFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();

  const [original, setOriginal] = useState(null); // form values of the stored course, when editing
  const [values, setValues] = useState(EMPTY_COURSE);
  const [catalogue, setCatalogue] = useState([]); // every course, for the prerequisite picker
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.get('/courses'), editing ? api.get(`/courses/${id}`) : null])
      .then(([all, one]) => {
        if (cancelled) return;
        setCatalogue(all.courses);
        if (one) {
          const stored = toFormValues(one.course);
          setOriginal(stored);
          setValues(stored);
        }
      })
      .catch((err) => !cancelled && setLoadError(err));
    return () => {
      cancelled = true;
    };
  }, [editing, id]);

  const changes = original ? changedBody(values, original) : toBody(values);
  const nothingChanged = editing && Object.keys(changes).length === 0;
  // Editing: anything differs from the stored course. New: anything was filled in.
  const leaveDialog = useUnsavedChanges(!saving && (editing ? Boolean(original) && !nothingChanged : JSON.stringify(values) !== JSON.stringify(EMPTY_COURSE)));
  const marked = fieldsNamedIn(error);
  const errorFor = (key) => (marked.includes(key) ? 'See the message above' : undefined);

  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const setRecommended = (major, change) =>
    setValues((current) => ({ ...current, recommended: { ...current.recommended, [major]: { ...current.recommended[major], ...change } } }));
  // A course runs in Winter or in Spring, not both; only humanities courses run in both. So for
  // any other type, ticking one of the two unticks the other. Summer (retakes) goes with either.
  const toggleSeason = (season) =>
    setValues((current) => {
      const seasons = { ...current.seasons, [season]: !current.seasons[season] };
      const other = { Winter: 'Spring', Spring: 'Winter' }[season];
      if (current.courseType !== 'huma' && other && seasons[season]) seasons[other] = false;
      return { ...current, seasons };
    });
  const addPrerequisite = (code) =>
    code && setValues((current) => ({ ...current, prerequisites: [...current.prerequisites, code] }));
  const removePrerequisite = (code) =>
    setValues((current) => ({ ...current, prerequisites: current.prerequisites.filter((other) => other !== code) }));

  // A course cannot require itself, and each prerequisite is listed once
  const available = catalogue.filter((course) => course._id !== id && !values.prerequisites.includes(course.code));
  const nameOf = (code) => catalogue.find((course) => course.code === code)?.name ?? '';

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editing) {
        // New hours may only be saved once the course's offerings have the weekly meetings they call
        // for. So nothing is saved yet: the offerings are adjusted to the new hours first, one after
        // the other, and the Adjust screen saves this update at the end (or the update is given up).
        const hours = Object.fromEntries(['lectureHours', 'tutorialHours', 'labHours'].filter((key) => key in changes).map((key) => [key, changes[key]]));
        if (Object.keys(hours).length > 0) {
          const { offeringsToAdjust: queue } = await api.get(`/courses/${id}/offerings-to-adjust`, hours);
          if (queue.length > 0) {
            navigate(`/admin/offerings/${queue[0].offeringId}/adjust`, {
              state: { queue, returnTo: `/admin/courses/${id}`, pending: { courseId: id, code: values.code, changes, hours } },
            });
            return;
          }
        }
        const { course } = await api.patch(`/courses/${id}`, changes);
        toast.success(`${course.code} saved`);
        navigate(`/admin/courses/${course._id}`, { state: { saved: 'updated' } });
      } else {
        const { course } = await api.post('/courses', toBody(values));
        toast.success(`${course.code} added to the catalogue`);
        // The details page then offers what usually follows: offering it in a term
        navigate(`/admin/courses/${course._id}`, { state: { saved: 'created' } });
      }
    } catch (err) {
      setError(err.message);
      window.scrollTo({ top: 0 });
    } finally {
      setSaving(false);
    }
  }

  const cancelTo = editing ? `/admin/courses/${id}` : '/admin/courses';

  if (loadError) {
    return (
      <div className="page" data-testid="course-form-page">
        <p className="notice notice-danger" data-testid="course-load-error">
          {loadError.message}
        </p>
        <p>
          <Link to="/admin/courses">Back to the catalogue</Link>
        </p>
      </div>
    );
  }
  if (editing && !original) return <Spinner fullPage />;

  return (
    <div className="page" data-testid="course-form-page">
      <Link to={cancelTo} className="course-back" data-testid="course-form-back">
        <Icon name="chevronLeft" size={16} /> {editing ? original.code : 'Course catalogue'}
      </Link>
      <header className="page-header">
        <div>
          <h1>{editing ? `Edit ${original.code}` : 'New course'}</h1>
          <p>{editing ? 'Only the fields you change are saved.' : 'Add a course to the catalogue. Offerings are created from it later.'}</p>
        </div>
      </header>

      <form className="panel stack course-form" onSubmit={handleSubmit} data-testid="course-form">
        {error && (
          <p role="alert" className="notice notice-danger" data-testid="course-form-error">
            {error}
          </p>
        )}

        <fieldset className="course-group">
          <legend>Course</legend>
          <div className="course-grid">
            <Field
              label="Code"
              hint='Like "CSEN 102". Any case or spacing; it is stored in the standard form.'
              value={values.code}
              onChange={set('code')}
              error={errorFor('code')}
              required
              testId="course-code"
            />
            <Field label="Name" value={values.name} onChange={set('name')} error={errorFor('name')} required testId="course-name" />
            <Field
              as="select"
              label="Type"
              options={COURSE_TYPES}
              value={values.courseType}
              onChange={set('courseType')}
              error={errorFor('courseType')}
              testId="course-courseType"
            />
            <Field label="Faculty" value={values.faculty} onChange={set('faculty')} error={errorFor('faculty')} required testId="course-faculty" />
          </div>
        </fieldset>

        <fieldset className="course-group">
          <legend>Weekly hours</legend>
          <div className="course-grid course-grid-hours">
            {[
              ['lectureHours', 'Lecture hours'],
              ['tutorialHours', 'Tutorial hours'],
              ['labHours', 'Lab hours'],
            ].map(([key, label]) => (
              <Field
                key={key}
                type="number"
                min="0"
                max="12"
                step="1"
                label={label}
                value={values[key]}
                onChange={set(key)}
                error={errorFor(key)}
                required
                testId={`course-${key}`}
              />
            ))}
            <div className="course-credit">
              <span className="field-label">Credit hours</span>
              <output className="course-credit-value tabular" data-testid="course-creditHours">
                {creditHoursOf(values)}
              </output>
              <span className="field-hint">Calculated: lecture + tutorial + lab. 2 hours = 1 weekly meeting.</span>
            </div>
          </div>
        </fieldset>

        <fieldset className="course-group">
          <legend>Recommended for</legend>
          <p className="field-hint">Tick each major that takes the course. Core courses need a semester for every major.</p>
          <div className="course-rows">
            {MAJORS.map((major) => (
              <div className="course-row" key={major}>
                <label className="course-check">
                  <input
                    type="checkbox"
                    checked={values.recommended[major].listed}
                    onChange={(event) => setRecommended(major, { listed: event.target.checked })}
                    data-testid={`course-major-${major}`}
                  />
                  {major}
                </label>
                <Field
                  as="select"
                  label={`${major} semester`}
                  options={SEMESTER_OPTIONS}
                  value={values.recommended[major].semester}
                  onChange={(event) => setRecommended(major, { semester: event.target.value })}
                  disabled={!values.recommended[major].listed}
                  testId={`course-semester-${major}`}
                />
              </div>
            ))}
          </div>
        </fieldset>

        <fieldset className="course-group">
          <legend>Offered in</legend>
          <p className="field-hint">
            Odd semesters run in Winter, even semesters in Spring. A course is offered in one of the two; only humanities courses can be
            offered in both. Summer is for retakes and goes with either.
          </p>
          <div className="row">
            {SEASONS.map((season) => (
              <label className="course-check" key={season}>
                <input type="checkbox" checked={values.seasons[season]} onChange={() => toggleSeason(season)} data-testid={`course-season-${season}`} />
                {season}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="course-group">
          <legend>Prerequisites</legend>
          {values.prerequisites.length > 0 && (
            <ul className="filters-chips" data-testid="course-prerequisite-chips">
              {values.prerequisites.map((code) => (
                <li key={code}>
                  <button
                    type="button"
                    className="chip"
                    onClick={() => removePrerequisite(code)}
                    aria-label={`Remove prerequisite ${code}`}
                    data-testid="course-prerequisite-chip"
                  >
                    <span className="chip-label">{code}</span> {nameOf(code)}
                    <Icon name="close" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="course-grid">
            <Field
              as="select"
              label="Add a prerequisite"
              hint="Courses a student must pass first."
              options={[
                { value: '', label: available.length ? 'Choose a course…' : 'No other course to add' },
                ...available.map((course) => ({ value: course.code, label: `${course.code} ${course.name}` })),
              ]}
              value=""
              onChange={(event) => addPrerequisite(event.target.value)}
              error={errorFor('prerequisites')}
              testId="course-prerequisite-add"
            />
          </div>
        </fieldset>

        <div className="row">
          <Button type="submit" loading={saving} disabled={nothingChanged} testId="course-save">
            {editing ? 'Save changes' : 'Create course'}
          </Button>
          <Button variant="ghost" onClick={() => navigate(cancelTo)} testId="course-cancel">
            Cancel
          </Button>
        </div>
      </form>
      {leaveDialog}
    </div>
  );
}
