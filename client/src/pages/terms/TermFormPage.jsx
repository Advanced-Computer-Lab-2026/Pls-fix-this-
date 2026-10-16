// Reqs 16 and 17: create an academic term, or edit one (the same form, prefilled). The date rules
// are checked while typing (termProblems mirrors the server's rules) and again by the server on
// save; whatever it refuses is shown next to the field it names, or above the form. A new term can
// start from an earlier one, moved forward by whole years. The calendar beside the form lists the
// dates in order, so a date in the wrong place stands out.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, Field, Icon, Spinner, StatusBadge, useToast } from '../../components/ui';
import { usePageTitle } from '../../components/layout/PageTitle.jsx';
import {
  DATE_GROUPS, DATE_KEYS, EMPTY_TERM, PHASES, SEASONS, calendarOf, changedFields, completeAcademicYear, copyOf, dateText, splitServerErrors, termName, shiftDates, termProblems, toFormValues, weeksBetween, yearsOff,
} from './termFields.js';
import './terms.css';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.jsx';

const SEASON_OPTIONS = SEASONS.map((season) => ({ value: season, label: season }));

// The browser's date picker opens on a sensible month: after the date this one must follow
const PICKER_MIN = {
  endDate: 'startDate',
  teachingStartDate: 'startDate',
  teachingEndDate: 'teachingStartDate',
  registrationEndDate: 'registrationStartDate',
};

export function TermFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();

  const [term, setTerm] = useState(null); // the stored term, when editing
  const [terms, setTerms] = useState([]); // every term: to copy from, and to catch a duplicate
  const [values, setValues] = useState(EMPTY_TERM);
  const [copiedFrom, setCopiedFrom] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [errors, setErrors] = useState({ byField: {}, general: [] }); // the server's answer
  const [submitted, setSubmitted] = useState(false); // after a first try, empty fields say so
  const [saving, setSaving] = useState(false);
  usePageTitle(term?.name);
  const leaveDialog = useUnsavedChanges(
    !saving && (term ? JSON.stringify(values) !== JSON.stringify(toFormValues(term)) : !editing && JSON.stringify(values) !== JSON.stringify(EMPTY_TERM)),
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.get('/academic-terms'), editing ? api.get(`/academic-terms/${id}`) : null])
      .then(([all, one]) => {
        if (cancelled) return;
        setTerms(all.terms ?? []);
        if (one) {
          setTerm(one.term);
          setValues(toFormValues(one.term));
        }
      })
      .catch((err) => !cancelled && setLoadError(err));
    return () => {
      cancelled = true;
    };
  }, [editing, id]);

  const original = term ? toFormValues(term) : null;
  const changes = original ? changedFields(values, original) : values;
  const nothingChanged = editing && Object.keys(changes).length === 0;
  const problems = termProblems(values, terms, term?._id ?? null);
  const missing = submitted ? Object.fromEntries(['academicYear', ...DATE_KEYS].filter((key) => !values[key]).map((key) => [key, 'Required.'])) : {};
  // Shown per field: what the server refused, else a rule broken now, else "Required" after a try
  const errorFor = (key) => errors.byField[key] ?? problems[key] ?? missing[key];

  const set = (key) => (event) => {
    setValues((current) => ({ ...current, [key]: event.target.value }));
    // The server's message about this field no longer applies once it is changed
    if (errors.byField[key]) setErrors((current) => ({ ...current, byField: { ...current.byField, [key]: undefined } }));
  };

  function startFrom(sourceId) {
    const source = terms.find((entry) => entry._id === sourceId);
    if (!source) return;
    setValues(copyOf(source, terms));
    setCopiedFrom(source.name);
    setErrors({ byField: {}, general: [] });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitted(true);
    const empty = ['academicYear', ...DATE_KEYS].some((key) => !values[key]);
    if (empty || Object.keys(problems).length > 0) {
      document.querySelector('.term-form .field-has-error .field-control')?.focus();
      return;
    }
    setSaving(true);
    setErrors({ byField: {}, general: [] });
    try {
      // The list then offers what usually follows (offerings for the term), see TermsPage
      if (editing) {
        const { term: saved } = await api.patch(`/academic-terms/${id}`, changes);
        toast.success(`${saved.name} saved`);
        navigate('/admin/terms', { state: { saved: { id: saved._id, name: saved.name, created: false } } });
      } else {
        const { term: saved } = await api.post('/academic-terms', values);
        toast.success(`${saved.name} created`);
        navigate('/admin/terms', { state: { saved: { id: saved._id, name: saved.name, created: true } } });
      }
    } catch (err) {
      setErrors(splitServerErrors(err.message));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  if (loadError) {
    return (
      <div className="page" data-testid="term-form-page">
        <header className="page-header">
          <h1>Academic term</h1>
        </header>
        <p className="notice notice-danger" data-testid="term-load-error">
          {loadError.message}
        </p>
        <p>
          <Link to="/admin/terms">Back to terms</Link>
        </p>
      </div>
    );
  }
  if (editing && !term) return <Spinner fullPage />;

  const name = termName(values);
  const calendar = calendarOf(values);
  const termWeeks = weeksBetween(values.startDate, values.endDate);
  const teachingWeeks = weeksBetween(values.teachingStartDate, values.teachingEndDate);
  const problemCount = Object.keys(problems).length;
  // The dates sit in another year than the academic year says (e.g. the year was changed after copying)
  const offBy = yearsOff(values);
  // Newest first, so last year's term is at the top
  const sources = [...terms].sort((a, b) => new Date(b.startDate) - new Date(a.startDate));

  return (
    <div className="page" data-testid="term-form-page">
      <Link to="/admin/terms" className="term-back" data-testid="term-back">
        <Icon name="chevronLeft" size={16} /> Terms
      </Link>
      <header className="page-header">
        <div>
          <h1>{editing ? term.name : name ? `New term: ${name}` : 'New term'}</h1>
          <p>
            {editing
              ? 'Change any date; only what you change is saved.'
              : 'Fill in the dates, or start from an earlier term and adjust them. Mistakes are pointed out as you go.'}
          </p>
        </div>
        {editing && (
          <div className="row">
            <StatusBadge status={PHASES[term.phase]?.label ?? term.phase} tone={PHASES[term.phase]?.tone} testId="term-phase" />
            {/* The term's offerings are the usual next stop after checking its dates */}
            <Link to={`/admin/offerings?termId=${term._id}`} className="btn btn-secondary btn-sm" data-testid="term-offerings">
              Its offerings
            </Link>
          </div>
        )}
      </header>

      <div className="term-layout">
        <form className="panel stack term-form" onSubmit={handleSubmit} noValidate data-testid="term-form">
          {errors.general.length > 0 && (
            <ul className="notice notice-danger term-errors" data-testid="term-errors" role="alert">
              {errors.general.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}

          {!editing && sources.length > 0 && (
            <div className="term-copy" data-testid="term-copy">
              <Field
                as="select"
                label="Start from an earlier term"
                hint={
                  copiedFrom
                    ? `Dates copied from ${copiedFrom}, moved forward to the same days a year later. Check the weekdays.`
                    : 'Copies its season and dates into the next free academic year. You can change anything afterwards.'
                }
                options={[{ value: '', label: 'Start from blank' }, ...sources.map((entry) => ({ value: entry._id, label: entry.name }))]}
                value=""
                onChange={(event) => startFrom(event.target.value)}
                testId="term-copy-from"
              />
            </div>
          )}

          <fieldset className="term-group">
            <legend>Academic year and season</legend>
            <div className="term-grid">
              <Field
                label="Academic year"
                hint="Type the first year, like 2026; the second is added for you."
                placeholder="2026/2027"
                inputMode="numeric"
                value={values.academicYear}
                onChange={set('academicYear')}
                onBlur={() => setValues((current) => ({ ...current, academicYear: completeAcademicYear(current.academicYear) }))}
                error={errorFor('academicYear')}
                testId="term-academicYear"
              />
              <Field
                as="select"
                label="Season"
                options={SEASON_OPTIONS}
                value={values.season}
                onChange={set('season')}
                error={errorFor('season')}
                testId="term-season"
              />
            </div>
          </fieldset>

          {offBy !== 0 && (
            <div className="notice notice-warning term-shift" data-testid="term-shift">
              <span>
                The dates are in {Number(values.startDate.slice(0, 4))}, but {name || 'this term'} starts in {Number(values.startDate.slice(0, 4)) + offBy}.
              </span>
              <Button size="sm" variant="secondary" onClick={() => setValues((current) => shiftDates(current, offBy))} testId="term-shift-apply">
                Move every date {Math.abs(offBy)} year{Math.abs(offBy) === 1 ? '' : 's'} {offBy > 0 ? 'later' : 'earlier'}
              </Button>
            </div>
          )}

          {DATE_GROUPS.map((group) => (
            <fieldset className="term-group" key={group.title}>
              <legend>{group.title}</legend>
              <div className="term-grid">
                {group.fields.map((field) => (
                  <Field
                    key={field.key}
                    type="date"
                    label={field.label}
                    hint={[dateText(values[field.key]), field.hint].filter(Boolean).join(' · ') || undefined}
                    min={PICKER_MIN[field.key] ? values[PICKER_MIN[field.key]] || undefined : undefined}
                    value={values[field.key]}
                    onChange={set(field.key)}
                    error={errorFor(field.key)}
                    testId={`term-${field.key}`}
                  />
                ))}
              </div>
            </fieldset>
          ))}

          <div className="row term-actions">
            <Button type="submit" loading={saving} disabled={nothingChanged} testId="term-save">
              {editing ? 'Save changes' : name ? `Create ${name}` : 'Create term'}
            </Button>
            <Button variant="ghost" onClick={() => navigate('/admin/terms')} testId="term-cancel">
              Cancel
            </Button>
            {problemCount > 0 && (
              <span className="field-error" data-testid="term-problem-count">
                {problemCount === 1 ? '1 field needs fixing' : `${problemCount} fields need fixing`}
              </span>
            )}
          </div>
        </form>

        <aside className="panel term-calendar" aria-label="The term at a glance" data-testid="term-calendar">
          <h2>{name || 'The term at a glance'}</h2>
          {calendar.length === 0 ? (
            <p className="muted">The dates appear here in calendar order as you fill them in.</p>
          ) : (
            <ol className="term-events">
              {calendar.map((event) => (
                <li key={event.key} className={problems[event.key] ? 'has-problem' : undefined}>
                  <span className="term-event-label">{event.label}</span>
                  <span className="term-event-date tabular">{dateText(event.value)}</span>
                </li>
              ))}
            </ol>
          )}
          {(termWeeks || teachingWeeks) && (
            <dl className="term-lengths">
              {termWeeks && (
                <div>
                  <dt>Term</dt>
                  <dd className="tabular">{termWeeks} weeks</dd>
                </div>
              )}
              {teachingWeeks && (
                <div>
                  <dt>Teaching</dt>
                  <dd className="tabular">{teachingWeeks} weeks</dd>
                </div>
              )}
            </dl>
          )}
        </aside>
      </div>
      {leaveDialog}
    </div>
  );
}
