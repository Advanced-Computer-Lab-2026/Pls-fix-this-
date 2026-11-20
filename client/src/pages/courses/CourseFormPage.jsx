// Reqs 18 and 20: create a course, or edit one (the same form, prefilled). Credit hours are never
// typed: they are the sum of the hours, shown live. The server owns the rules.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { splitServerErrors } from '../../lib/forms.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button, Field, Icon, Input, Notice, Panel, Select, Skeleton, useToast } from '../../components/ui';
import {
  COURSE_TYPES, EMPTY_COURSE, FIELD_KEYS, HOURS, MAJORS, SEASONS, SEMESTERS, changedBody, creditHoursOf, toBody, toFormValues,
} from './courseFields.js';
import './courses.css';

export function CourseFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const { data, error: loadError } = useLoad(
    () =>
      Promise.all([api.get('/courses'), editing ? api.get(`/courses/${id}`) : null]).then(([all, one]) => ({
        catalogue: all.courses,
        original: one ? toFormValues(one.course) : null,
      })),
    [id]
  );
  const original = data?.original;
  const catalogue = data?.catalogue ?? [];

  const [values, setValues] = useState(EMPTY_COURSE);
  const [errors, setErrors] = useState({ byField: {}, general: [] });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (original) setValues(original);
  }, [original]);

  const changes = original ? changedBody(values, original) : toBody(values);
  const nothingChanged = editing && Object.keys(changes).length === 0;
  const err = (key) => errors.byField[key];

  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));
  const setMajor = (major, change) =>
    setValues((v) => ({ ...v, recommended: { ...v.recommended, [major]: { ...v.recommended[major], ...change } } }));
  // Winter or Spring, not both (humanities courses may run in both); Summer goes with either
  const toggleSeason = (season) =>
    setValues((v) => {
      const seasons = { ...v.seasons, [season]: !v.seasons[season] };
      const other = { Winter: 'Spring', Spring: 'Winter' }[season];
      if (v.courseType !== 'huma' && other && seasons[season]) seasons[other] = false;
      return { ...v, seasons };
    });
  const addPrerequisite = (code) => code && setValues((v) => ({ ...v, prerequisites: [...v.prerequisites, code] }));
  const removePrerequisite = (code) => setValues((v) => ({ ...v, prerequisites: v.prerequisites.filter((c) => c !== code) }));

  const available = catalogue.filter((c) => c._id !== id && !values.prerequisites.includes(c.code));
  const nameOf = (code) => catalogue.find((c) => c.code === code)?.name ?? '';

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setErrors({ byField: {}, general: [] });
    try {
      if (editing) {
        // New hours may only be saved once the course's offerings have the meetings they call for:
        // the offerings are adjusted first, one by one, and the Adjust screen saves this change last
        const hours = Object.fromEntries(HOURS.map(([k]) => k).filter((k) => k in changes).map((k) => [k, changes[k]]));
        if (Object.keys(hours).length) {
          const { offeringsToAdjust: queue } = await api.get(`/courses/${id}/offerings-to-adjust`, hours);
          if (queue.length) {
            navigate(`/admin/offerings/${queue[0].offeringId}/adjust`, {
              state: { queue, returnTo: `/admin/courses/${id}`, pending: { courseId: id, code: values.code, changes, hours } },
            });
            return;
          }
        }
        const { course } = await api.patch(`/courses/${id}`, changes);
        toast.success(`${course.code} saved`);
        navigate(`/admin/courses/${course._id}`);
      } else {
        const { course } = await api.post('/courses', toBody(values));
        toast.success(`${course.code} added to the catalogue`);
        navigate(`/admin/courses/${course._id}`);
      }
    } catch (e) {
      setErrors(splitServerErrors(e.message, FIELD_KEYS));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  const back = editing
    ? { to: `/admin/courses/${id}`, label: original?.code ?? 'Course' }
    : { to: '/admin/courses', label: 'Course catalogue' };

  if (loadError) {
    return (
      <>
        <PageHeader title="Course" back={back} />
        <Notice tone="danger" title="Couldn’t load this course">
          {loadError.message}
        </Notice>
      </>
    );
  }
  const ready = !editing || original;

  return (
    <>
      <PageHeader
        title={editing ? `Edit ${original?.code ?? 'course'}` : 'New course'}
        subtitle={editing ? 'Only the fields you change are saved.' : 'Add a course to the catalogue. Offerings are created from it later.'}
        back={back}
      />
      <form onSubmit={submit} noValidate>
        <Panel padded={false}>
          {errors.general.length > 0 && (
            <div className="form-errors">
              <Notice tone="danger" title="The course couldn’t be saved">
                <ul>
                  {errors.general.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </Notice>
            </div>
          )}

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Course</legend>
              <p className="text-footnote text-secondary">How the course is named in the catalogue.</p>
            </div>
            <div className="form-fields">
              {!ready ? (
                <Skeleton width="100%" height="2.5rem" />
              ) : (
                <>
                  <Field label="Code" error={err('code')}>
                    <Input value={values.code} onChange={set('code')} autoCapitalize="characters" placeholder="e.g. CSEN 102" required />
                  </Field>
                  <Field label="Name" error={err('name')}>
                    <Input value={values.name} onChange={set('name')} placeholder="e.g. Introduction to Computer Science" required />
                  </Field>
                  <Field label="Type" error={err('courseType')}>
                    <Select value={values.courseType} onChange={set('courseType')}>
                      {COURSE_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Faculty" error={err('faculty')}>
                    <Input value={values.faculty} onChange={set('faculty')} required />
                  </Field>
                </>
              )}
            </div>
          </fieldset>

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Weekly hours</legend>
              <p className="text-footnote text-secondary">2 hours make one weekly meeting.</p>
            </div>
            <div className="form-fields course-hours">
              {HOURS.map(([key, label]) => (
                <Field key={key} label={`${label} hours`} error={err(key)}>
                  <Input type="number" min="0" max="12" step="1" inputMode="numeric" value={values[key]} onChange={set(key)} required />
                </Field>
              ))}
              <div className="course-credit" aria-live="polite">
                <span className="field-label">Credit hours</span>
                <output className="course-credit-value tabular">{creditHoursOf(values)}</output>
                <span className="text-footnote text-secondary">Lecture + tutorial + lab</span>
              </div>
            </div>
          </fieldset>

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Recommended for</legend>
              <p className="text-footnote text-secondary">Each major that takes it. Core courses need a semester.</p>
            </div>
            <div className="form-fields">
              {MAJORS.map((major) => (
                <div key={major} className="course-major">
                  <label className="check">
                    <input type="checkbox" checked={values.recommended[major].listed} onChange={(e) => setMajor(major, { listed: e.target.checked })} />
                    {major}
                  </label>
                  <Select
                    aria-label={`${major} semester`}
                    value={values.recommended[major].semester}
                    onChange={(e) => setMajor(major, { semester: e.target.value })}
                    disabled={!values.recommended[major].listed}
                  >
                    <option value="">No fixed semester</option>
                    {SEMESTERS.map((n) => (
                      <option key={n} value={n}>
                        Semester {n}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
              {err('recommendedFor') && <p className="field-error is-wide">{err('recommendedFor')}</p>}
            </div>
          </fieldset>

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Offered in</legend>
              <p className="text-footnote text-secondary">
                Winter or Spring (humanities can be both). Summer is for retakes.
              </p>
            </div>
            <div className="form-fields">
              <div className="chip-group is-wide">
                {SEASONS.map((s) => (
                  <label key={s} className="chip">
                    <input type="checkbox" checked={values.seasons[s]} onChange={() => toggleSeason(s)} />
                    {values.seasons[s] && <Icon name="check" size={15} />}
                    {s}
                  </label>
                ))}
              </div>
              {err('offeringSeasons') && <p className="field-error is-wide">{err('offeringSeasons')}</p>}
            </div>
          </fieldset>

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Prerequisites</legend>
              <p className="text-footnote text-secondary">Courses a student must pass first.</p>
            </div>
            <div className="form-fields">
              {values.prerequisites.length > 0 && (
                <div className="chip-group is-wide">
                  {values.prerequisites.map((code) => (
                    <button key={code} type="button" className="chip is-on" onClick={() => removePrerequisite(code)} aria-label={`Remove ${code}`}>
                      <strong className="tabular">{code}</strong> {nameOf(code)}
                      <Icon name="close" size={14} />
                    </button>
                  ))}
                </div>
              )}
              <Field label="Add a prerequisite" error={err('prerequisites')}>
                <Select value="" onChange={(e) => addPrerequisite(e.target.value)}>
                  <option value="">{available.length ? 'Choose a course…' : 'No other course to add'}</option>
                  {available.map((c) => (
                    <option key={c._id} value={c.code}>
                      {c.code} {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </fieldset>

          <div className="form-actions">
            {nothingChanged && <span className="form-actions-note text-footnote text-secondary">No changes yet</span>}
            <Button variant="secondary" onClick={() => navigate(back.to)}>
              Cancel
            </Button>
            <Button type="submit" variant="success" loading={saving} disabled={nothingChanged || !ready}>
              {editing ? 'Save changes' : 'Create course'}
            </Button>
          </div>
        </Panel>
      </form>
    </>
  );
}
