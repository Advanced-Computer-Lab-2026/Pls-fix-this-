// Req 57: the advising student's own scheduling preferences for a term. Every section is a ranked
// list (top = priority 1); the student adds, removes and reorders items, then saves the whole set.
// Only the current term can be edited, until its advising deadline; any other term is shown read-only.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { formatDateTime } from '../../lib/format.js';
import { Button, Icon, Spinner, useToast } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { PreferencesView } from './PreferencesView.jsx';
import {
  DAYS,
  LAYOUT,
  MAX_NOTE_LENGTH,
  SECTIONS,
  SLOTS,
  blankItem,
  choose,
  deadlineText,
  move,
  parseErrors,
  slotLabel,
  summaryOf,
  toBody,
  toDraft,
} from './preferencesFormat.js';
import './preferences.css';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.jsx';

const NO_ERRORS = { items: {}, general: [] };

// Upcoming terms are left out of the picker: preferences are only submitted for the current
// term, and past ones stay listed so the student can still read what they submitted
const hasStarted = (term) => new Date(term.startDate) <= new Date();

function ItemFields({ kind, item, onChange, testId }) {
  if (kind === 'day') {
    return (
      <select
        className="field-control"
        aria-label="Day"
        value={item.day}
        onChange={(e) => onChange({ day: e.target.value })}
        data-testid={`${testId}-day`}
      >
        {DAYS.map((day) => (
          <option key={day}>{day}</option>
        ))}
      </select>
    );
  }
  if (kind === 'slots') {
    const slotSelect = (field, label) => (
      <select
        className="field-control"
        aria-label={label}
        value={item[field]}
        onChange={(e) => onChange({ [field]: Number(e.target.value) })}
        data-testid={`${testId}-${field}`}
      >
        {SLOTS.map((slot) => (
          <option key={slot.number} value={slot.number}>
            {slotLabel(slot.number)}
          </option>
        ))}
      </select>
    );
    return (
      <>
        <select
          className="field-control"
          aria-label="Day"
          value={item.day}
          onChange={(e) => onChange({ day: e.target.value })}
          data-testid={`${testId}-day`}
        >
          <option value="">Every day</option>
          {DAYS.map((day) => (
            <option key={day}>{day}</option>
          ))}
        </select>
        <span className="prefs-range">
          <span className="prefs-sep">from</span>
          {slotSelect('fromSlot', 'From slot')}
          <span className="prefs-sep">to</span>
          {slotSelect('toSlot', 'To slot')}
        </span>
      </>
    );
  }
  return (
    <input
      className="field-control prefs-group"
      type="number"
      min="1"
      step="1"
      inputMode="numeric"
      aria-label="Group number"
      placeholder="Group number"
      value={item.group}
      onChange={(e) => onChange({ group: e.target.value })}
      data-testid={`${testId}-group`}
    />
  );
}

// "Preferred | Avoided": which section of a pair the box edits
function PairSwitch({ pair, chosen, onChoose }) {
  return (
    <div className="prefs-switch" role="group" aria-label={`${pair.title}: preferred or avoided`}>
      {pair.options.map((key) => {
        const { title } = SECTIONS.find((s) => s.key === key);
        return (
          <button
            key={key}
            type="button"
            className="prefs-switch-option"
            aria-pressed={chosen === key}
            onClick={() => onChoose(key)}
            data-testid={`prefs-${pair.key}-${key}`}
          >
            {title}
          </button>
        );
      })}
    </div>
  );
}

// The published groups the student may prefer, shown beside the list
function OfferedGroups({ groups }) {
  return (
    <aside className="prefs-offered" data-testid="prefs-offered-groups">
      <p className="prefs-offered-title">Offered for your major and semester</p>
      {groups.length === 0 ? (
        <p className="muted">No groups are published for this term yet.</p>
      ) : (
        <ul className="prefs-offered-list">
          {groups.map(({ group, lectureGroup }) => (
            <li key={group}>
              Group {group} <span className="muted">(lecture group {lectureGroup})</span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

// The charcoal panel beside the editor: how many items each box holds, the note, and Save
function PrefsSummary({ draft, saving, updatedAt }) {
  return (
    <aside className="prefs-summary" aria-label="Your preferences" data-testid="prefs-summary">
      <h2 className="prefs-summary-title">Your preferences</h2>
      <ul className="prefs-summary-list">
        {summaryOf(draft).map((line) => (
          <li key={line.key} className={line.count ? 'has-items' : undefined}>
            <span>{line.title}</span>
            <strong className="tabular">{line.count}</strong>
          </li>
        ))}
        <li className={draft.note ? 'has-items' : undefined}>
          <span>Note to your advisor</span>
          <strong className="tabular">{draft.note ? `${draft.note.length} chars` : 'None'}</strong>
        </li>
      </ul>
      <Button type="submit" loading={saving} className="prefs-summary-save" testId="prefs-save">
        Save preferences
      </Button>
      {updatedAt && (
        <span className="prefs-summary-updated" data-testid="prefs-updated">
          Last updated {formatDateTime(updatedAt)}
        </span>
      )}
    </aside>
  );
}

// onRemove(index): take an item out (the page offers Undo, which puts it back in its place)
function SectionEditor({ section, items, errors, onChange, onRemove, title = section.title, header, aside }) {
  const testId = `prefs-${section.key}`;
  const update = (index, changes) => onChange(items.map((item, i) => (i === index ? { ...item, ...changes } : item)));

  return (
    <fieldset className="prefs-section" data-testid={testId}>
      <legend>{title}</legend>
      {header}
      {aside}
      {items.length === 0 && <p className="muted">None yet.</p>}
      <ol className="prefs-items">
        {items.map((item, index) => {
          const itemErrors = errors[`${section.key}.${index}`];
          return (
            // Items have no id of their own; the place in the list is what the priority is
            <li key={index} className="prefs-item" data-testid={`${testId}-item`}>
              <div className="prefs-item-row">
                <span className="prefs-rank" aria-label={`Priority ${index + 1}`}>
                  {index + 1}
                </span>
                <div className="prefs-item-fields">
                  <ItemFields
                    kind={section.kind}
                    item={item}
                    onChange={(changes) => update(index, changes)}
                    testId={`${testId}-${index}`}
                  />
                </div>
                <div className="prefs-item-actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="btn-icon"
                    aria-label="Move up"
                    disabled={index === 0}
                    onClick={() => onChange(move(items, index, -1))}
                    testId={`${testId}-${index}-up`}
                  >
                    <Icon name="arrowUp" size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="btn-icon"
                    aria-label="Move down"
                    disabled={index === items.length - 1}
                    onClick={() => onChange(move(items, index, 1))}
                    testId={`${testId}-${index}-down`}
                  >
                    <Icon name="arrowDown" size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="prefs-remove btn-icon"
                    aria-label="Remove"
                    onClick={() => onRemove(index)}
                    testId={`${testId}-${index}-remove`}
                  >
                    <Icon name="close" size={16} />
                  </Button>
                </div>
              </div>
              {itemErrors && (
                <p role="alert" className="prefs-item-error" data-testid={`${testId}-${index}-error`}>
                  {itemErrors.join('; ')}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => onChange([...items, blankItem(section.kind)])}
        testId={`${testId}-add`}
      >
        <Icon name="plus" size={16} />
        Add
      </Button>
    </fieldset>
  );
}

export function MyPreferencesPage() {
  const toast = useToast();
  const [query] = useQueryState();
  const termId = query.termId;
  const [result, setResult] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [errors, setErrors] = useState(NO_ERRORS);
  const [saving, setSaving] = useState(false);
  const leaveDialog = useUnsavedChanges(!saving && Boolean(result && draft) && JSON.stringify(draft) !== JSON.stringify(toDraft(result.preferences)));

  useEffect(() => {
    if (!termId) return undefined;
    let cancelled = false;
    setResult(null);
    setDraft(null);
    setLoadError('');
    setErrors(NO_ERRORS);
    api
      .get(`/schedule-preferences/${termId}`)
      .then((data) => {
        if (cancelled) return;
        setResult(data);
        setDraft(toDraft(data.preferences));
      })
      .catch((err) => !cancelled && setLoadError(err.message));
    return () => {
      cancelled = true;
    };
  }, [termId]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setErrors(NO_ERRORS);
    try {
      const data = await api.put(`/schedule-preferences/${termId}`, toBody(draft));
      setResult(data);
      setDraft(toDraft(data.preferences));
      toast.success('Preferences saved');
    } catch (err) {
      // A 403 after the deadline, or the server's list of problems
      setErrors(err.status === 400 ? parseErrors(err.message) : { items: {}, general: [err.message] });
    } finally {
      setSaving(false);
    }
  }

  const term = result?.term;
  let body;
  if (loadError) {
    body = (
      <p role="alert" className="notice notice-danger" data-testid="prefs-error">
        {loadError}
      </p>
    );
  } else if (!termId || !result || !draft) {
    body = <Spinner label="Loading preferences" />;
  } else if (!term.isOpen) {
    body = (
      <div className="stack">
        <p className="notice" data-testid="prefs-closed">
          {term.isCurrent
            ? 'The advising deadline has passed. Your preferences can no longer be changed.'
            : 'Preferences can only be submitted for the current term. Choose the ongoing term above.'}
        </p>
        {result.preferences ? (
          <PreferencesView preferences={result.preferences} testId="prefs-view" />
        ) : (
          <p className="muted" data-testid="prefs-none">
            You did not submit preferences for this term.
          </p>
        )}
      </div>
    );
  } else {
    body = (
      <form className="prefs-layout" onSubmit={save} noValidate data-testid="prefs-form">
        <div className="prefs-main stack">
          {errors.general.length > 0 && (
            <ul role="alert" className="notice notice-danger prefs-general-errors" data-testid="prefs-save-error">
              {errors.general.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}
  
          <p className="muted">Each list is ranked: the top item matters most. Use the arrows to reorder.</p>
  
          <div className="prefs-grid">
            {LAYOUT.map(({ pair, section: single }) => {
              const section = pair ? SECTIONS.find((s) => s.key === draft.chosen[pair.key]) : single;
              return (
                <SectionEditor
                  key={pair?.key ?? section.key}
                  section={section}
                  title={pair?.title}
                  header={
                    pair && (
                      <PairSwitch
                        pair={pair}
                        chosen={section.key}
                        onChoose={(key) => setDraft((d) => choose(d, pair.key, key))}
                      />
                    )
                  }
                  aside={section.kind === 'group' && <OfferedGroups groups={result.availableGroups ?? []} />}
                  items={draft[section.key]}
                  errors={errors.items}
                  onChange={(items) => setDraft((d) => ({ ...d, [section.key]: items }))}
                  onRemove={(index) => {
                    const item = draft[section.key][index];
                    setDraft((d) => ({ ...d, [section.key]: d[section.key].filter((_, i) => i !== index) }));
                    toast.info(`Removed priority ${index + 1} from ${section.title.toLowerCase()}`, {
                      action: {
                        label: 'Undo',
                        onClick: () =>
                          setDraft((d) => {
                            const list = [...d[section.key]];
                            list.splice(Math.min(index, list.length), 0, item);
                            return { ...d, [section.key]: list };
                          }),
                      },
                    });
                  }}
                />
              );
            })}
          </div>
  
          <div className="field">
            <label htmlFor="prefs-note" className="field-label">
              Note to your advisor
            </label>
            <textarea
              id="prefs-note"
              className="field-control prefs-note-input"
              rows={4}
              maxLength={MAX_NOTE_LENGTH}
              value={draft.note}
              onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
              data-testid="prefs-note"
            />
            <p className="field-hint">
              {draft.note.length}/{MAX_NOTE_LENGTH} characters
            </p>
          </div>
        </div>

        <PrefsSummary
          draft={draft}
          saving={saving}
          updatedAt={result.preferences ? (result.preferences.updatedAt ?? result.preferences.submittedAt) : null}
        />
      </form>
    );
  }

  const left = term?.isOpen ? deadlineText(term.advisingDeadline) : null;

  return (
    <div className="page" data-testid="prefs-page">
      <header className="prefs-hero">
        <div className="prefs-hero-text">
          <h1>Scheduling preferences</h1>
          <p>Tell your advisor how you would like your schedule to look.</p>
          {term && (
            <p className="prefs-hero-deadline" data-testid="prefs-deadline">
              Advising deadline: {formatDateTime(term.advisingDeadline)}
            </p>
          )}
        </div>
        <div className="prefs-hero-side">
          {left && (
            <span className="prefs-hero-pill" data-testid="prefs-days-left">
              {left}
            </span>
          )}
          <div className="prefs-term">
            <TermPicker testId="prefs-term" filter={hasStarted} />
          </div>
        </div>
      </header>

      <section className="stack">
        {result?.disclaimer && (
          <p className="notice" data-testid="prefs-disclaimer">
            {result.disclaimer}
          </p>
        )}
        {body}
      </section>
      {leaveDialog}
    </div>
  );
}
