// Req 57: an advising student submits or updates their scheduling preferences for the current term,
// before its advising deadline. Each section is ranked on its own: the order is the priority, changed
// with the arrows. Preferred and avoided days (and times) are either-or: filling one empties the other.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { PERIODS } from '../../components/schedule/WeeklySchedule.jsx';
import { Badge, Button, Field, Icon, Notice, Panel, Select, Skeleton, TextArea, Toolbar, useToast } from '../../components/ui';
import { SECTION_TITLES } from './PreferencesView.jsx';
import './academic.css';

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const KIND = {
  preferredDays: 'day',
  avoidedDays: 'day',
  daysOff: 'day',
  preferredTimes: 'slots',
  avoidedTimes: 'slots',
  preferredGroups: 'group',
};
const OPPOSITE = { preferredDays: 'avoidedDays', avoidedDays: 'preferredDays', preferredTimes: 'avoidedTimes', avoidedTimes: 'preferredTimes' };
const HINTS = {
  preferredDays: 'Days you’d like classes on.',
  avoidedDays: 'Days you’d rather not have classes.',
  daysOff: 'Days you want completely free.',
  preferredTimes: 'Periods you’d like classes in.',
  avoidedTimes: 'Periods you’d rather keep free.',
  preferredGroups: 'Tutorial groups you’d like to join.',
};
const NOTE_MAX = 500;
const EMPTY = Object.fromEntries(Object.keys(KIND).map((k) => [k, []]));
const period = (n) => PERIODS.find((p) => p.number === Number(n));

function itemText(kind, item) {
  if (kind === 'day') return item.day;
  if (kind === 'group') return `Group ${item.group}`;
  const span = item.fromSlot === item.toSlot ? `${period(item.fromSlot)?.startTime}–${period(item.toSlot)?.endTime}` : `${period(item.fromSlot)?.startTime}–${period(item.toSlot)?.endTime}`;
  return `${item.day ?? 'Every day'} · ${span}`;
}

// What the form keeps: the items in order, without labels or priorities (the order is the priority)
const fromServer = (prefs) =>
  Object.fromEntries(
    Object.keys(KIND).map((k) => [
      k,
      (prefs?.[k] ?? []).map(({ label, priority, ...item }) => item),
    ])
  );

const toBody = (sections, note) => ({
  ...Object.fromEntries(Object.entries(sections).map(([k, items]) => [k, items.map((item, i) => ({ ...item, priority: i + 1 }))])),
  note: note.trim(),
});

function SectionEditor({ sectionKey, items, onChange, groups, disabled }) {
  const kind = KIND[sectionKey];
  const [draft, setDraft] = useState({ day: '', fromSlot: '1', toSlot: '1', group: '' });
  const move = (i, step) => {
    const next = [...items];
    [next[i], next[i + step]] = [next[i + step], next[i]];
    onChange(next);
  };
  const add = () => {
    if (kind === 'day') onChange([...items, { day: draft.day }]);
    if (kind === 'group') onChange([...items, { group: Number(draft.group) }]);
    if (kind === 'slots') onChange([...items, { day: draft.day || null, fromSlot: Number(draft.fromSlot), toSlot: Number(draft.toSlot) }]);
    setDraft((d) => ({ ...d, day: '', group: '' }));
  };
  const usedDays = items.map((i) => i.day);
  const canAdd =
    (kind === 'day' && draft.day) ||
    (kind === 'group' && draft.group) ||
    (kind === 'slots' && Number(draft.fromSlot) <= Number(draft.toSlot));

  return (
    <div className="stack-sm">
      {items.length > 0 && (
        <ol className="pref-items">
          {items.map((item, i) => (
            <li key={`${itemText(kind, item)}-${i}`} className="pref-item">
              <Badge tone="accent">{i + 1}</Badge>
              <span className="pref-item-text">{itemText(kind, item)}</span>
              <Button size="sm" variant="plain" iconOnly icon="chevron-up" label="Higher priority" onClick={() => move(i, -1)} disabled={disabled || i === 0} />
              <Button size="sm" variant="plain" iconOnly icon="chevron-down" label="Lower priority" onClick={() => move(i, 1)} disabled={disabled || i === items.length - 1} />
              <Button size="sm" variant="plain" iconOnly icon="close" label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))} disabled={disabled} />
            </li>
          ))}
        </ol>
      )}
      {!disabled && (
        <div className="pref-add">
          {(kind === 'day' || kind === 'slots') && (
            <Select aria-label="Day" value={draft.day} onChange={(e) => setDraft((d) => ({ ...d, day: e.target.value }))}>
              <option value="">{kind === 'slots' ? 'Every day' : 'Choose a day…'}</option>
              {DAYS.filter((d) => kind === 'slots' || !usedDays.includes(d)).map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          )}
          {kind === 'slots' && (
            <>
              <Select aria-label="From" value={draft.fromSlot} onChange={(e) => setDraft((d) => ({ ...d, fromSlot: e.target.value }))}>
                {PERIODS.map((p) => (
                  <option key={p.number} value={p.number}>
                    from {p.startTime}
                  </option>
                ))}
              </Select>
              <Select aria-label="To" value={draft.toSlot} onChange={(e) => setDraft((d) => ({ ...d, toSlot: e.target.value }))}>
                {PERIODS.map((p) => (
                  <option key={p.number} value={p.number}>
                    to {p.endTime}
                  </option>
                ))}
              </Select>
            </>
          )}
          {kind === 'group' && (
            <Select aria-label="Group" value={draft.group} onChange={(e) => setDraft((d) => ({ ...d, group: e.target.value }))}>
              <option value="">{groups.length ? 'Choose a group…' : 'No published groups yet'}</option>
              {groups
                .filter((g) => !items.some((i) => i.group === g.group))
                .map((g) => (
                  <option key={g.group} value={g.group}>
                    Group {g.group} (lecture {g.lectureGroup})
                  </option>
                ))}
            </Select>
          )}
          <Button size="sm" icon="plus" onClick={add} disabled={!canAdd}>
            Add
          </Button>
        </div>
      )}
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
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!data) return;
    setSections(data.preferences ? fromServer(data.preferences) : EMPTY);
    setNote(data.preferences?.note ?? '');
  }, [data]);

  const open = data?.term.isOpen;
  const setSection = (key) => (items) =>
    setSections((s) => ({ ...s, [key]: items, ...(OPPOSITE[key] && items.length ? { [OPPOSITE[key]]: [] } : {}) }));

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
        subtitle="What you’d like your advisor to consider. Order within a section is your priority."
        actions={
          data?.preferences && <Badge tone="success">{`Version ${data.preferences.version} · saved ${formatDate(data.preferences.updatedAt)}`}</Badge>
        }
      />
      <div className="stack">
        {error && <Notice tone="danger">{error.message}</Notice>}
        {data && !open && (
          <Notice tone="warning" title="Preferences are closed for this term">
            {data.term.isCurrent ? `The advising deadline was ${formatDate(data.term.advisingDeadline)}.` : 'You can only send preferences for the current term.'}
          </Notice>
        )}
        {saveError && <Notice tone="danger" title="Not saved">{saveError}</Notice>}

        <Panel padded={false}>
          <Toolbar>
            <TermSelect terms={terms} />
            {data && open && (
              <span className="text-footnote text-secondary toolbar-end">
                Open until {formatDate(data.term.advisingDeadline)}
              </span>
            )}
          </Toolbar>
          {!data ? (
            <div className="panel-body">
              <Skeleton width="60%" />
            </div>
          ) : (
            <>
              {Object.keys(KIND).map((key) => (
                <fieldset key={key} className="form-section">
                  <div className="form-section-head">
                    <legend className="text-title3">{SECTION_TITLES[key]}</legend>
                    <p className="text-footnote text-secondary">{HINTS[key]}</p>
                  </div>
                  <SectionEditor sectionKey={key} items={sections[key]} onChange={setSection(key)} groups={data.availableGroups ?? []} disabled={!open} />
                </fieldset>
              ))}
              <fieldset className="form-section">
                <div className="form-section-head">
                  <legend className="text-title3">Note</legend>
                  <p className="text-footnote text-secondary">Anything else your advisor should know.</p>
                </div>
                <Field label="Note" optional hint={`${note.length}/${NOTE_MAX}`}>
                  <TextArea value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} disabled={!open} />
                </Field>
              </fieldset>
              <div className="form-actions">
                <span className="form-actions-note text-footnote text-secondary">
                  <Icon name="info" size={14} /> {data.disclaimer}
                </span>
                <Button variant="primary" onClick={save} loading={saving} disabled={!open}>
                  {data.preferences ? 'Update preferences' : 'Send preferences'}
                </Button>
              </div>
            </>
          )}
        </Panel>
      </div>
    </>
  );
}
