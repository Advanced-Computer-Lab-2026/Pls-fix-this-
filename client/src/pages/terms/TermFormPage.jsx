// Reqs 16 and 17: create an academic term, or edit one (the same form, prefilled). The server owns
// the date rules; what it refuses is shown next to the field it names, or above the form.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { changedValues, NO_ERRORS, splitServerErrors, toDateInput } from '../../lib/forms.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, Field, Input, Notice, Panel, Select, Skeleton, useToast } from '../../components/ui';
import { DATE_GROUPS, DATE_KEYS, EMPTY_TERM, FIELD_KEYS, PHASES, SEASONS } from './termFields.js';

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

  return (
    <>
      <PageHeader
        title={editing ? (term ? `Edit ${term.name}` : 'Edit term') : 'New term'}
        subtitle={editing ? 'Only the dates you change are saved.' : 'Every date is required; they must be in order.'}
        back={back}
        actions={term && <Badge tone={PHASES[term.phase]?.tone}>{PHASES[term.phase]?.label}</Badge>}
      />

      <form onSubmit={submit} noValidate>
        <Panel padded={false}>
          {errors.general.length > 0 && (
            <div className="form-errors">
              <Notice tone="danger" title="The term couldn’t be saved">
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
              <legend className="text-title3">Year and season</legend>
              <p className="text-footnote text-secondary">Which term this is.</p>
            </div>
            <div className="form-fields">
              {editing && !term ? (
                <Skeleton width="100%" height="2.5rem" />
              ) : (
                <>
                  <Field label="Academic year" error={errors.byField.academicYear}>
                    <Input value={values.academicYear} onChange={set('academicYear')} placeholder="e.g. 2026/2027" inputMode="numeric" required />
                  </Field>
                  <Field label="Season" error={errors.byField.season}>
                    <Select value={values.season} onChange={set('season')}>
                      {SEASONS.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </Select>
                  </Field>
                </>
              )}
            </div>
          </fieldset>

          {DATE_GROUPS.map((group) => (
            <fieldset className="form-section" key={group.title}>
              <div className="form-section-head">
                <legend className="text-title3">{group.title}</legend>
                <p className="text-footnote text-secondary">{group.text}</p>
              </div>
              <div className="form-fields">
                {group.fields.map((f) => (
                  <Field key={f.key} label={f.label} hint={f.hint} error={errors.byField[f.key]}>
                    <Input type="date" value={values[f.key]} onChange={set(f.key)} required />
                  </Field>
                ))}
              </div>
            </fieldset>
          ))}

          <div className="form-actions">
            {nothingChanged && <span className="form-actions-note text-footnote text-secondary">No changes yet</span>}
            <Button variant="secondary" onClick={() => navigate(back.to, { replace: true })}>
              Cancel
            </Button>
            <Button type="submit" variant="success" loading={saving} disabled={nothingChanged || (editing && !term)}>
              {editing ? 'Save changes' : 'Create term'}
            </Button>
          </div>
        </Panel>
      </form>
    </>
  );
}
