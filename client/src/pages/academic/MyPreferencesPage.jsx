// Req 57: an advising student submits or updates their scheduling preferences for the current term,
// before its advising deadline. One calm form, a row per topic: days (preferred or avoided), days
// off, times, groups and a note. Days and groups are pills tapped in order of importance (each shows
// its rank); times are a short ranked list. Preferred and avoided days (and times) are either-or:
// filling one empties the other.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { PERIODS } from '../../components/schedule/WeeklySchedule.jsx';
import { Badge, Button, Icon, Notice, Panel, Select, Skeleton, TextArea, Toolbar, useToast } from '../../components/ui';
import './academic.css';

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SECTIONS = ['preferredDays', 'avoidedDays', 'daysOff', 'preferredTimes', 'avoidedTimes', 'preferredGroups'];
const OPPOSITE = { preferredDays: 'avoidedDays', avoidedDays: 'preferredDays', preferredTimes: 'avoidedTimes', avoidedTimes: 'preferredTimes' };
const NOTE_MAX = 500;
const EMPTY = Object.fromEntries(SECTIONS.map((k) => [k, []]));
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const period = (n) => PERIODS.find((p) => p.number === Number(n));

// What the form keeps: the items in order, without labels or priorities (the order is the priority)
const fromServer = (prefs) =>
  Object.fromEntries(SECTIONS.map((k) => [k, (prefs?.[k] ?? []).map(({ label, priority, ...item }) => item)]));

const toBody = (sections, note) => ({
  ...Object.fromEntries(Object.entries(sections).map(([k, items]) => [k, items.map((item, i) => ({ ...item, priority: i + 1 }))])),
  note: note.trim(),
});

// A collapsible row of the form. Every row is optional: closed, it shows what is set (or "Not set");
// open, what it is on the left and the controls on the right.
function FormRow({ id, title, hint, aside, summary, open, onToggle, children }) {
  const set = Boolean(summary);
  return (
    <section className={`prefs-row${open ? ' is-open' : ''}`} aria-labelledby={`prefs-${id}`}>
      <h2 className="prefs-row-heading">
        <button
          type="button"
          id={`prefs-${id}`}
          className="prefs-row-toggle"
          aria-expanded={open}
          aria-controls={`prefs-${id}-body`}
          onClick={onToggle}
          data-testid={`prefs-toggle-${id}`}
        >
          <span className="prefs-row-title">{title}</span>
          <span className="prefs-row-optional">Optional</span>
          <span className={`prefs-row-summary${set ? ' is-set' : ''}`}>{set ? summary : 'Not set'}</span>
          <Icon name="chevron-down" size={18} className="prefs-row-chevron" />
        </button>
      </h2>
      {open && (
        <div className="prefs-row-content" id={`prefs-${id}-body`}>
          <div className="prefs-row-head">
            {hint && <p className="prefs-row-hint">{hint}</p>}
            {aside}
          </div>
          <div className="prefs-row-body">{children}</div>
        </div>
      )}
    </section>
  );
}

// What a closed row says it holds, e.g. "Prefer Sunday, Tuesday" or "2 periods to avoid"
const short = (day) => (day ? day.slice(0, 3) : 'Any day');
const listText = (items, key, fmt = (v) => v) => items.map((i) => fmt(i[key])).join(', ');
function rowSummaries(sections, note) {
  const days = sections.preferredDays.length
    ? `Prefer ${listText(sections.preferredDays, 'day', short)}`
    : sections.avoidedDays.length
      ? `Avoid ${listText(sections.avoidedDays, 'day', short)}`
      : '';
  const timeCount = (n, word) => `${n} period${n === 1 ? '' : 's'} ${word}`;
  const times = sections.preferredTimes.length
    ? timeCount(sections.preferredTimes.length, 'preferred')
    : sections.avoidedTimes.length
      ? timeCount(sections.avoidedTimes.length, 'to avoid')
      : '';
  return {
    days,
    'days-off': listText(sections.daysOff, 'day', short),
    times,
    groups: listText(sections.preferredGroups, 'group', (g) => `Group ${g}`),
    note: note.trim() ? (note.trim().length > 40 ? `${note.trim().slice(0, 40)}…` : note.trim()) : '',
  };
}

// Pills tapped in order of importance: a chosen pill shows its rank; tapping it again removes it
function RankedPills({ options, selected, onChange, disabled, label }) {
  const rank = (value) => selected.indexOf(value) + 1;
  const toggle = (value) => onChange(rank(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  return (
    <div className="prefs-pills" role="group" aria-label={label}>
      {options.map((o) => {
        const r = rank(o.value);
        return (
          <button
            key={o.value}
            type="button"
            className={`prefs-pill${r ? ' is-on' : ''}`}
            aria-pressed={Boolean(r)}
            aria-label={r ? `${o.label}, choice ${r}` : o.label}
            onClick={() => toggle(o.value)}
            disabled={disabled}
          >
            {r > 0 && <span className="prefs-pill-rank">{r}</span>}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// Preferred / Avoided
function Switch({ value, onChange, options, label }) {
  return (
    <div className="prefs-switch" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={`prefs-switch-option${o.value === value ? ' is-on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const timeTitle = (t) =>
  `${t.day ?? 'Every day'} · ${
    Number(t.fromSlot) === Number(t.toSlot) ? `${ORDINALS[t.fromSlot - 1]} period` : `${ORDINALS[t.fromSlot - 1]} to ${ORDINALS[t.toSlot - 1]} period`
  }`;
const timeHours = (t) => `${period(t.fromSlot)?.startTime} – ${period(t.toSlot)?.endTime}`;

// Times: a short ranked list (rank, what, when, reorder, remove) and one line to add another
function TimesEditor({ items, onChange, disabled }) {
  const [draft, setDraft] = useState({ day: '', fromSlot: '1', toSlot: '1' });
  const move = (i, step) => {
    const next = [...items];
    [next[i], next[i + step]] = [next[i + step], next[i]];
    onChange(next);
  };
  const valid = Number(draft.fromSlot) <= Number(draft.toSlot);
  const add = () => {
    onChange([...items, { day: draft.day || null, fromSlot: Number(draft.fromSlot), toSlot: Number(draft.toSlot) }]);
    setDraft({ day: '', fromSlot: '1', toSlot: '1' });
  };

  return (
    <div className="prefs-times">
      {items.length > 0 && (
        <ol className="prefs-time-list">
          {items.map((t, i) => (
            <li key={`${timeTitle(t)}-${i}`} className="prefs-time">
              <span className="prefs-time-rank">{i + 1}</span>
              <span className="prefs-time-text">
                <span className="prefs-time-title">{timeTitle(t)}</span>
                <span className="prefs-time-hours">{timeHours(t)}</span>
              </span>
              {!disabled && (
                <span className="prefs-time-actions">
                  <Button size="sm" variant="plain" iconOnly icon="chevron-up" label="Higher priority" onClick={() => move(i, -1)} disabled={i === 0} />
                  <Button size="sm" variant="plain" iconOnly icon="chevron-down" label="Lower priority" onClick={() => move(i, 1)} disabled={i === items.length - 1} />
                  <Button size="sm" variant="plain" iconOnly icon="close" label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))} />
                </span>
              )}
            </li>
          ))}
        </ol>
      )}

      {!disabled && (
        <div className="prefs-time-add">
          <label className="prefs-field">
            <span>Day</span>
            <Select value={draft.day} onChange={(e) => setDraft((d) => ({ ...d, day: e.target.value }))}>
              <option value="">Every day</option>
              {DAYS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </label>
          <label className="prefs-field">
            <span>From</span>
            <Select value={draft.fromSlot} onChange={(e) => setDraft((d) => ({ ...d, fromSlot: e.target.value }))}>
              {PERIODS.map((p) => (
                <option key={p.number} value={p.number}>
                  {ORDINALS[p.number - 1]} period · {p.startTime}
                </option>
              ))}
            </Select>
          </label>
          <label className="prefs-field">
            <span>To</span>
            <Select value={draft.toSlot} onChange={(e) => setDraft((d) => ({ ...d, toSlot: e.target.value }))}>
              {PERIODS.map((p) => (
                <option key={p.number} value={p.number}>
                  {ORDINALS[p.number - 1]} period · {p.endTime}
                </option>
              ))}
            </Select>
          </label>
          <Button icon="plus" onClick={add} disabled={!valid}>
            Add time
          </Button>
        </div>
      )}
      {!valid && <p className="prefs-error">“To” must be the same period as “From” or later.</p>}
    </div>
  );
}

export function MyPreferencesPage() {
  const toast = useToast();
  const [query] = useQueryState();
  const { data: terms } = useTerms();
  const termId = query.termId;
  const { data, error, reload } = useLoad(() => (termId ? api.get(`/schedule-preferences/${termId}`) : null), [termId]);
  const [sections, setSections] = useState(EMPTY);
  const [note, setNote] = useState('');
  const [dayMode, setDayMode] = useState('preferredDays');
  const [timeMode, setTimeMode] = useState('avoidedTimes');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  // Which rows are open: the ones already filled when the preferences load; the rest stay closed
  const [openRows, setOpenRows] = useState({});
  const toggleRow = (id) => setOpenRows((rows) => ({ ...rows, [id]: !rows[id] }));

  useEffect(() => {
    if (!data) return;
    const loaded = data.preferences ? fromServer(data.preferences) : EMPTY;
    setSections(loaded);
    setNote(data.preferences?.note ?? '');
    setDayMode(loaded.avoidedDays.length ? 'avoidedDays' : 'preferredDays');
    setTimeMode(loaded.preferredTimes.length ? 'preferredTimes' : 'avoidedTimes');
    const filled = rowSummaries(loaded, data.preferences?.note ?? '');
    setOpenRows(Object.fromEntries(Object.entries(filled).map(([id, text]) => [id, Boolean(text)])));
  }, [data]);

  const open = data?.term.isOpen;
  const disabled = !open;
  const setSection = (key, items) =>
    setSections((s) => ({ ...s, [key]: items, ...(OPPOSITE[key] && items.length ? { [OPPOSITE[key]]: [] } : {}) }));

  const dayOptions = DAYS.map((d) => ({ value: d, label: d }));
  const groups = data?.availableGroups ?? [];
  const otherDays = sections[OPPOSITE[dayMode]].length;
  const otherTimes = sections[OPPOSITE[timeMode]].length;
  const summaries = rowSummaries(sections, note);
  const row = (id) => ({ id, summary: summaries[id], open: Boolean(openRows[id]), onToggle: () => toggleRow(id) });

  async function save() {
    setSaving(true);
    setSaveError('');
    try {
      await api.put(`/schedule-preferences/${termId}`, toBody(sections, note));
      toast.success('Preferences saved');
      reload();
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Scheduling preferences"
        subtitle="Tell your advisor what would make your week work. Choose in order of importance: the first one matters most."
        actions={data?.preferences && <Badge tone="success">{`Saved ${formatDate(data.preferences.updatedAt)}`}</Badge>}
      />
      <div className="stack">
        {error && <Notice tone="danger">{error.message}</Notice>}
        {data && !open && (
          <Notice tone="warning" title="Preferences are closed for this term">
            {data.term.isCurrent ? `The advising deadline was ${formatDate(data.term.advisingDeadline)}.` : 'You can only send preferences for the current term.'}
          </Notice>
        )}
        {saveError && (
          <Notice tone="danger" title="Not saved">
            {saveError}
          </Notice>
        )}

        <Panel padded={false}>
          <Toolbar>
            <TermSelect terms={terms} />
            {data && open && <span className="text-footnote text-secondary toolbar-end">Open until {formatDate(data.term.advisingDeadline)}</span>}
          </Toolbar>

          {!data ? (
            <div className="panel-body">
              <Skeleton width="60%" />
            </div>
          ) : (
            <div className="prefs-form">
              <p className="prefs-intro">
                <Icon name="info" size={16} />
                Every section is optional. Open only the ones that matter to you; anything left closed is simply not a preference.
              </p>
              <FormRow
                {...row('days')}
                title="Days"
                hint={dayMode === 'preferredDays' ? 'Days you’d like your classes on.' : 'Days you’d rather not have classes.'}
                aside={
                  <Switch
                    label="Preferred or avoided days"
                    value={dayMode}
                    onChange={setDayMode}
                    options={[
                      { value: 'preferredDays', label: 'Prefer' },
                      { value: 'avoidedDays', label: 'Avoid' },
                    ]}
                  />
                }
              >
                <RankedPills
                  label={dayMode === 'preferredDays' ? 'Preferred days' : 'Avoided days'}
                  options={dayOptions}
                  selected={sections[dayMode].map((i) => i.day)}
                  onChange={(days) => setSection(dayMode, days.map((day) => ({ day })))}
                  disabled={disabled}
                />
                {otherDays > 0 && !disabled && (
                  <p className="prefs-note-line">
                    <Icon name="info" size={14} /> Choosing here replaces the {otherDays} day{otherDays === 1 ? '' : 's'} you marked to{' '}
                    {dayMode === 'preferredDays' ? 'avoid' : 'prefer'}.
                  </p>
                )}
              </FormRow>

              <FormRow {...row('days-off')} title="Days off" hint="Days you want completely free.">
                <RankedPills
                  label="Days off"
                  options={dayOptions}
                  selected={sections.daysOff.map((i) => i.day)}
                  onChange={(days) => setSection('daysOff', days.map((day) => ({ day })))}
                  disabled={disabled}
                />
              </FormRow>

              <FormRow
                {...row('times')}
                title="Times"
                hint={timeMode === 'preferredTimes' ? 'Periods you’d like classes in.' : 'Periods you’d rather keep free.'}
                aside={
                  <Switch
                    label="Preferred or avoided times"
                    value={timeMode}
                    onChange={setTimeMode}
                    options={[
                      { value: 'preferredTimes', label: 'Prefer' },
                      { value: 'avoidedTimes', label: 'Avoid' },
                    ]}
                  />
                }
              >
                <TimesEditor items={sections[timeMode]} onChange={(items) => setSection(timeMode, items)} disabled={disabled} />
                {otherTimes > 0 && !disabled && (
                  <p className="prefs-note-line">
                    <Icon name="info" size={14} /> Adding one here replaces the {otherTimes} time{otherTimes === 1 ? '' : 's'} you marked to{' '}
                    {timeMode === 'preferredTimes' ? 'avoid' : 'prefer'}.
                  </p>
                )}
              </FormRow>

              <FormRow {...row('groups')} title="Groups" hint="Tutorial groups you’d like to join.">
                {groups.length ? (
                  <RankedPills
                    label="Preferred groups"
                    options={groups.map((g) => ({ value: g.group, label: `Group ${g.group}` }))}
                    selected={sections.preferredGroups.map((i) => i.group)}
                    onChange={(list) => setSection('preferredGroups', list.map((group) => ({ group: Number(group) })))}
                    disabled={disabled}
                  />
                ) : (
                  <p className="prefs-empty">No groups are published for your major and semester yet.</p>
                )}
              </FormRow>

              <FormRow {...row('note')} title="Note" hint={`${note.length}/${NOTE_MAX}`}>
                <TextArea
                  value={note}
                  maxLength={NOTE_MAX}
                  rows={3}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={disabled}
                  placeholder="Anything else your advisor should know, e.g. you work on Saturdays."
                  aria-label="Note"
                />
              </FormRow>

              <footer className="prefs-footer">
                <p className="prefs-footer-note">{data.disclaimer}</p>
                <Button variant="success" onClick={save} loading={saving} disabled={disabled}>
                  {data.preferences ? 'Save changes' : 'Send preferences'}
                </Button>
              </footer>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
