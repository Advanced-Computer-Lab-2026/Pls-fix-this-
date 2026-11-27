// Reqs 16 and 17: create an academic term, or edit one (the same form, prefilled). The server owns
// the date rules; what it refuses is shown next to the field it names, or above the form.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { changedValues, NO_ERRORS, splitServerErrors, toDateInput } from '../../lib/forms.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, Field, Input, Notice, Select, Skeleton, useToast } from '../../components/ui';
import { CalendarCaption, LegendMark, TermCalendar, termDates } from './TermCalendar.jsx';
import './terms.css';
import { DATE_KEYS, EMPTY_TERM, FIELD_KEYS, PHASES, SEASONS } from './termFields.js';

const toValues = (term) => ({
  academicYear: term.academicYear,
  season: term.season,
  ...Object.fromEntries(DATE_KEYS.map((key) => [key, toDateInput(term[key])])),
});

export function TermFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const { data: term, error: loadError } = useLoad(
    () => (editing ? api.get(`/academic-terms/${id}`).then((d) => d.term) : null),
    [id]
  );

  const [values, setValues] = useState(EMPTY_TERM);
  const [errors, setErrors] = useState(NO_ERRORS);
  const [saving, setSaving] = useState(false);
  // The calendar shows only this item when one is picked (null: everything)
  const [focus, setFocus] = useState(null);
  const focusButton = (kind, title) => (
    <button
      type="button"
      className={`term-row-label term-focus${focus === kind ? ' is-focused' : ''}`}
      aria-pressed={focus === kind}
      onClick={() => setFocus((f) => (f === kind ? null : kind))}
    >
      <LegendMark kind={kind} />
      {title}
    </button>
  );

  useEffect(() => {
    if (term) setValues(toValues(term));
  }, [term]);

  const changes = term ? changedValues(values, toValues(term), FIELD_KEYS) : values;
  const nothingChanged = editing && Object.keys(changes).length === 0;
  const set = (key) => (event) => {
    setValues((v) => ({ ...v, [key]: event.target.value }));
    // The error for a field goes as soon as it is edited
    setErrors((e) => (e.byField[key] ? { ...e, byField: { ...e.byField, [key]: undefined } } : e));
  };

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setErrors(NO_ERRORS);
    try {
      const { term: saved } = editing
        ? await api.patch(`/academic-terms/${id}`, changes)
        : await api.post('/academic-terms', values);
      toast.success(editing ? `${saved.name} saved` : `${saved.name} created`);
      navigate(`/terms/${saved._id}`, { replace: true });
    } catch (err) {
      setErrors(splitServerErrors(err.message, FIELD_KEYS));
    } finally {
      setSaving(false);
    }
  }

  const back = editing && term ? { to: `/terms/${id}`, label: term.name } : { to: '/admin/terms', label: 'Academic terms' };

  if (loadError) {
    return (
      <>
        <PageHeader title="Academic term" back={{ to: '/admin/terms', label: 'Academic terms' }} />
        <Notice tone="danger" title={loadError.status === 404 ? 'Term not found' : 'Couldn’t load this term'}>
          {loadError.status === 404 ? 'It may have been removed.' : loadError.message}
        </Notice>
      </>
    );
  }

  // The footer's summary: which term, from when to when, and how many teaching weeks
  const weeks = values.teachingStartDate && values.teachingEndDate
    ? Math.max(1, Math.ceil((new Date(values.teachingEndDate) - new Date(values.teachingStartDate)) / (7 * 24 * 60 * 60 * 1000)))
    : null;
  const summary = [
    [values.season, values.academicYear].filter(Boolean).join(' '),
    values.startDate && values.endDate ? `${shortDate(values.startDate)} – ${shortDate(values.endDate, true)}` : null,
    weeks ? `${weeks} teaching week${weeks === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' · ');

  // The academic year's two calendar years ("2027/2028" -> 2027 and 2028): every date box is kept
  // within them, so its picker opens in the lower year rather than at today's month
  const years = /^(\d{4})\/(\d{4})$/.exec(values.academicYear ?? '');
  const bounds = years && Number(years[2]) === Number(years[1]) + 1 ? { min: `${years[1]}-01-01`, max: `${years[2]}-12-31` } : {};

  // Once the term's dates are set, every other box starts at the term's start date, so its picker
  // opens there rather than at today's month (and ends where the server's order rules say)
  const start = values.startDate || null;
  const end = values.endDate || null;
  const fieldBounds = {
    endDate: { min: start },
    teachingStartDate: { min: start, max: end },
    teachingEndDate: { min: values.teachingStartDate || start, max: end },
    registrationStartDate: { min: start, max: end },
    registrationEndDate: { min: values.registrationStartDate || start, max: end },
    advisingDeadline: { min: start, max: values.teachingEndDate || end },
    swapDeadline: { min: start, max: values.teachingEndDate || end },
  };
  // The tighter of the academic year's limits and the field's own
  const boundsFor = (key) => {
    const own = fieldBounds[key] ?? {};
    const min = [bounds.min, own.min].filter(Boolean).sort().at(-1);
    const max = [bounds.max, own.max].filter(Boolean).sort()[0];
    return { ...(min ? { min } : {}), ...(max ? { max } : {}) };
  };

  // One date box (its group names it on screen; the label is for screen readers), with its error
  const dateInput = (key, label) => (
    <span className="term-input">
      <Input type="date" aria-label={label} value={values[key]} onChange={set(key)} required {...boundsFor(key)} />
      {errors.byField[key] && <span className="term-input-error">{errors.byField[key]}</span>}
    </span>
  );

  return (
    <>
      <PageHeader
        title={editing ? (term ? `Edit ${term.name}` : 'Edit term') : 'New term'}
        subtitle={editing ? 'Change the dates on the left; only what you change is saved.' : 'Set the dates on the left; the calendar shows the whole term.'}
        back={back}
        actions={term && <Badge tone={PHASES[term.phase]?.tone}>{PHASES[term.phase]?.label}</Badge>}
      />

      <form onSubmit={submit} noValidate>
        <div className="term-editor">
          {errors.general.length > 0 && (
            <div className="term-editor-errors">
              <Notice tone="danger" title="The term couldn’t be saved">
                <ul>
                  {errors.general.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </Notice>
            </div>
          )}
          <div className="term-editor-body">
            {/* The dates, grouped like the calendar's colours */}
            <div className="term-editor-form">
              {editing && !term ? (
                <Skeleton width="100%" height="12rem" />
              ) : (
                <>
                  <div className="term-pair">
                    <Field label="Academic year" error={errors.byField.academicYear}>
                      <Input value={values.academicYear} onChange={set('academicYear')} placeholder="e.g. 2026/2027" inputMode="numeric" required />
                    </Field>
                    <Field label="Season" error={errors.byField.season}>
                      <Select value={values.season} onChange={set('season')}>
                        {SEASONS.map((sn) => (
                          <option key={sn}>{sn}</option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  {/* One line per group: its colour, its name, its dates; a note under it */}
                  {[
                    ['term', 'Term', 'startDate', 'endDate', 'Term starts', 'Term ends'],
                    ['teaching', 'Teaching', 'teachingStartDate', 'teachingEndDate', 'Teaching starts', 'Teaching ends'],
                    ['registration', 'Registration', 'registrationStartDate', 'registrationEndDate', 'Registration opens', 'Registration closes'],
                  ].map(([kind, title, from, to, fromLabel, toLabel]) => (
                    <div key={kind} className="term-row">
                      {focusButton(kind, title)}
                      {dateInput(from, fromLabel)}
                      {dateInput(to, toLabel)}
                      <span className="term-row-note text-footnote text-secondary">{spanNote(values[from], values[to])}</span>
                    </div>
                  ))}
                  {[
                    ['advising', 'Advising', 'advisingDeadline', 'Advising deadline', 'Last day for preferences, draft changes and slot changes'],
                    ['swap', 'Swaps', 'swapDeadline', 'Swap deadline', 'Last day for normal students to swap groups'],
                  ].map(([kind, title, key, label, note]) => (
                    <div key={kind} className="term-row is-single">
                      {focusButton(kind, title)}
                      {dateInput(key, label)}
                      <span className="term-row-note text-footnote text-secondary">{note}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
            {/* The whole term on a calendar, updated as the dates change */}
            <div className="term-editor-cal">
              <CalendarCaption focus={focus} onClear={() => setFocus(null)} />
              <TermCalendar dates={termDates(values)} focus={focus} />
            </div>
          </div>
          <div className="term-editor-foot">
            <span className="text-footnote text-secondary">{summary || 'A new term'}</span>
            <span className="term-editor-actions">
              {nothingChanged && <span className="text-footnote text-secondary">No changes yet</span>}
              <Button variant="secondary" onClick={() => navigate(back.to, { replace: true })}>
                Cancel
              </Button>
              <Button type="submit" variant="success" loading={saving} disabled={nothingChanged || (editing && !term)}>
                {editing ? 'Save changes' : 'Create term'}
              </Button>
            </span>
          </div>
        </div>
      </form>
    </>
  );
}

// How long a range is, e.g. "19 weeks" or "26 days" (nothing until both dates are set and in order)
function spanNote(from, to) {
  if (!from || !to) return '';
  const days = Math.round((Date.parse(to) - Date.parse(from)) / (24 * 60 * 60 * 1000)) + 1;
  if (!(days > 0)) return 'The end must come after the start';
  return days >= 14 ? `${Math.round(days / 7)} weeks` : `${days} day${days === 1 ? '' : 's'}`;
}

// "7 Feb", or "30 Jun 2027" with the year
function shortDate(value, withYear = false) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
}
