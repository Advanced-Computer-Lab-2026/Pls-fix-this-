// Reqs 16 and 17: create an academic term, or edit one (the same form, prefilled). The server owns
// the date rules; whatever it refuses is shown next to the field it names, or above the form.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, Field, Spinner, StatusBadge, useToast } from '../../components/ui';
import {
  DATE_GROUPS, EMPTY_TERM, PHASES, SEASONS, changedFields, splitServerErrors, toFormValues,
} from './termFields.js';
import './terms.css';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.jsx';

const SEASON_OPTIONS = SEASONS.map((season) => ({ value: season, label: season }));

export function TermFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();

  const [term, setTerm] = useState(null); // the stored term, when editing
  const [values, setValues] = useState(EMPTY_TERM);
  const [loadError, setLoadError] = useState(null);
  const [errors, setErrors] = useState({ byField: {}, general: [] });
  const [saving, setSaving] = useState(false);
  const leaveDialog = useUnsavedChanges(
    !saving && (term ? JSON.stringify(values) !== JSON.stringify(toFormValues(term)) : !editing && JSON.stringify(values) !== JSON.stringify(EMPTY_TERM))
  );

  useEffect(() => {
    if (!editing) return undefined;
    let cancelled = false;
    api
      .get(`/academic-terms/${id}`)
      .then((data) => {
        if (cancelled) return;
        setTerm(data.term);
        setValues(toFormValues(data.term));
      })
      .catch((err) => !cancelled && setLoadError(err));
    return () => {
      cancelled = true;
    };
  }, [editing, id]);

  const original = term ? toFormValues(term) : null;
  const changes = original ? changedFields(values, original) : values;
  const nothingChanged = editing && Object.keys(changes).length === 0;

  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setErrors({ byField: {}, general: [] });
    try {
      if (editing) {
        const { term: saved } = await api.patch(`/academic-terms/${id}`, changes);
        toast.success(`${saved.name} saved`);
      } else {
        const { term: saved } = await api.post('/academic-terms', values);
        toast.success(`${saved.name} created`);
      }
      navigate('/admin/terms');
    } catch (err) {
      setErrors(splitServerErrors(err.message));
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

  return (
    <div className="page" data-testid="term-form-page">
      <header className="page-header">
        <div>
          <h1>{editing ? term.name : 'New term'}</h1>
          <p>
            {editing
              ? 'Change any date; only what you change is saved.'
              : 'Every date is required. The server checks that they are in order.'}
          </p>
        </div>
        {editing && <StatusBadge status={PHASES[term.phase]?.label ?? term.phase} tone={PHASES[term.phase]?.tone} testId="term-phase" />}
      </header>

      <form className="panel stack term-form" onSubmit={handleSubmit} data-testid="term-form">
        {errors.general.length > 0 && (
          <ul className="notice notice-danger term-errors" data-testid="term-errors" role="alert">
            {errors.general.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        )}

        <fieldset className="term-group">
          <legend>Academic year and season</legend>
          <div className="term-grid">
            <Field
              label="Academic year"
              hint="Two consecutive years, like 2026/2027"
              placeholder="2026/2027"
              value={values.academicYear}
              onChange={set('academicYear')}
              error={errors.byField.academicYear}
              required
              testId="term-academicYear"
            />
            <Field
              as="select"
              label="Season"
              options={SEASON_OPTIONS}
              value={values.season}
              onChange={set('season')}
              error={errors.byField.season}
              testId="term-season"
            />
          </div>
        </fieldset>

        {DATE_GROUPS.map((group) => (
          <fieldset className="term-group" key={group.title}>
            <legend>{group.title}</legend>
            <div className="term-grid">
              {group.fields.map((field) => (
                <Field
                  key={field.key}
                  type="date"
                  label={field.label}
                  hint={field.hint}
                  value={values[field.key]}
                  onChange={set(field.key)}
                  error={errors.byField[field.key]}
                  required
                  testId={`term-${field.key}`}
                />
              ))}
            </div>
          </fieldset>
        ))}

        <div className="row">
          <Button type="submit" loading={saving} disabled={nothingChanged} testId="term-save">
            {editing ? 'Save changes' : 'Create term'}
          </Button>
          <Button variant="ghost" onClick={() => navigate('/admin/terms')} testId="term-cancel">
            Cancel
          </Button>
        </div>
      </form>
      {leaveDialog}
    </div>
  );
}
