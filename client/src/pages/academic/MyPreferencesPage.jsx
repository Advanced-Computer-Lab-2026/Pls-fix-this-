// Req 57: an advising student submits or updates their scheduling preferences for the current term,
// before its advising deadline. Everything is optional. Every part of the requirement has a place:
//   - preferred or avoided days and time ranges: the week grid. Tap a day's name with Prefer or
//     Avoid for the whole day; tap periods for a time range (neighbouring periods of a day form one
//     range), or a period's name (e.g. 5th) to mark it on every day
//   - desired days off: their own section under the grid, ranked by the order they are tapped
//   - priorities: "Your priorities" ranks the preferred days and the avoided days
//   - preferred groups and an optional note: the two cards at the end (groups are not ranked)
// Tapping a mark again removes it; tapping it with the other tool switches it. Reset clears the grid.
//
// Day marks and period marks are independent: an avoided day can still have periods the student
// prefers, and the other way round. Each day has at most one mark in the grid, and each period at
// most one. Time ranges are not ranked; they are sent in day and time order.
// The server refuses a day that is both preferred and a day off, so choosing one clears the other.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { PERIODS } from '../../components/schedule/WeeklySchedule.jsx';
import { Button, Icon, Notice, Skeleton, TextArea, useToast } from '../../components/ui';
import './preferences.css';

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SLOTS = [1, 2, 3, 4, 5];
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const NOTE_MAX = 500;
const TOOLS = [
  { id: 'prefer', label: 'Prefer' },
  { id: 'avoid', label: 'Avoid' },
];
const range = (from, to) => SLOTS.filter((s) => s >= Number(from) && s <= Number(to));
const keyOf = (day, slot) => `${day}|${slot}`;
const periodOf = (slot) => PERIODS.find((p) => p.number === slot);

// The server's time items ({ day | null, fromSlot, toSlot }) as single cells
const expand = (items = []) =>
  items.flatMap((t) => (t.day ? [t.day] : DAYS).flatMap((day) => range(t.fromSlot, t.toSlot).map((slot) => ({ day, slot }))));

// Cells back to time ranges: each day's neighbouring periods joined, in day and time order
function toRuns(cells) {
  const runs = [];
  for (const day of DAYS) {
    const slots = cells.filter((c) => c.day === day).map((c) => c.slot).sort((a, b) => a - b);
    for (const slot of slots) {
      const last = runs[runs.length - 1];
      if (last && last.day === day && last.toSlot === slot - 1) last.toSlot = slot;
      else runs.push({ day, fromSlot: slot, toSlot: slot });
    }
  }
  return runs;
}

const withPriority = (items) => items.map((item, i) => ({ ...item, priority: i + 1 }));
const EMPTY = { cells: [], preferredDays: [], avoidedDays: [], daysOff: [], groups: [], note: '' };

function fromServer(prefs) {
  if (!prefs) return EMPTY;
  const seen = new Set();
  const cells = [
    ...expand(prefs.preferredTimes).map((c) => ({ ...c, kind: 'prefer' })),
    ...expand(prefs.avoidedTimes).map((c) => ({ ...c, kind: 'avoid' })),
  ].filter((c) => !seen.has(keyOf(c.day, c.slot)) && seen.add(keyOf(c.day, c.slot)));
  return {
    cells,
    preferredDays: (prefs.preferredDays ?? []).map((i) => i.day),
    avoidedDays: (prefs.avoidedDays ?? []).map((i) => i.day),
    daysOff: (prefs.daysOff ?? []).map((i) => i.day),
    groups: (prefs.preferredGroups ?? []).map((i) => i.group),
    note: prefs.note ?? '',
  };
}

function toBody(form) {
  return {
    preferredDays: withPriority(form.preferredDays.map((day) => ({ day }))),
    avoidedDays: withPriority(form.avoidedDays.map((day) => ({ day }))),
    daysOff: withPriority(form.daysOff.map((day) => ({ day }))),
    preferredTimes: withPriority(toRuns(form.cells.filter((c) => c.kind === 'prefer'))),
    avoidedTimes: withPriority(toRuns(form.cells.filter((c) => c.kind === 'avoid'))),
    preferredGroups: withPriority(form.groups.map((group) => ({ group: Number(group) }))),
    note: form.note.trim(),
  };
}

// A day's mark in the grid: 'prefer', 'avoid' or '' (none)
function dayMarkOf(form, day) {
  if (form.avoidedDays.includes(day)) return 'avoid';
  if (form.preferredDays.includes(day)) return 'prefer';
  return '';
}
const DAY_MARK_LABEL = { prefer: 'Preferred', avoid: 'Avoided' };
const CELL_LABEL = { prefer: 'Prefer', avoid: 'Avoid' };

// Moves item i of a list one place up (-1) or down (+1)
function move(list, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function MyPreferencesPage() {
  const toast = useToast();
  const [query] = useQueryState();
  const { data: terms } = useTerms();
  const termId = query.termId;
  const { data, error, reload } = useLoad(() => (termId ? api.get(`/schedule-preferences/${termId}`) : null), [termId]);
  const [form, setForm] = useState(EMPTY);
  const [tool, setTool] = useState('prefer');
  const [openCard, setOpenCard] = useState(null); // 'groups' | 'note' | null
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [hint, setHint] = useState(''); // a short message under the grid or the days off

  const loaded = useMemo(() => fromServer(data?.preferences), [data]);
  useEffect(() => {
    if (data) setForm(loaded);
  }, [data, loaded]);

  const open = Boolean(data?.term.isOpen);
  const body = toBody(form);
  const dirty = JSON.stringify(body) !== JSON.stringify(toBody(loaded));
  const cellOf = new Map(form.cells.map((c) => [keyOf(c.day, c.slot), c.kind]));
  const without = (list, day) => list.filter((d) => d !== day);

  const update = (change, message = '') => {
    setForm((f) => ({ ...f, ...change(f) }));
    setSaveError('');
    setHint(message);
  };

  // Tap a period: marked with the same tool, it is removed; otherwise it takes the tool's mark
  function paint(day, slot) {
    if (!open) return;
    const key = keyOf(day, slot);
    update((f) => {
      const same = f.cells.find((c) => keyOf(c.day, c.slot) === key)?.kind === tool;
      let cells = f.cells.filter((c) => keyOf(c.day, c.slot) !== key);
      if (!same) cells = [...cells, { day, slot, kind: tool }];
      return { cells };
    });
  }

  // Tap a period's name (e.g. "5th"): marks that period on every day. If it is already marked
  // with the tool on all of them, it is removed instead.
  function paintPeriod(slot) {
    if (!open) return;
    update((f) => {
      const allSet = DAYS.every((d) => f.cells.some((c) => c.day === d && c.slot === slot && c.kind === tool));
      const otherRows = f.cells.filter((c) => c.slot !== slot);
      if (allSet) return { cells: otherRows };
      return { cells: [...otherRows, ...DAYS.map((day) => ({ day, slot, kind: tool }))] };
    });
  }

  // Tap a day's name: marked with the same tool, it is removed; otherwise it takes the tool's mark.
  // Only this day changes.
  function paintDay(day) {
    if (!open) return;
    const f = form;
    if (tool === 'prefer') {
      if (f.preferredDays.includes(day)) return update(() => ({ preferredDays: without(f.preferredDays, day) }));
      const wasOff = f.daysOff.includes(day);
      return update(
        () => ({ preferredDays: [...f.preferredDays, day], avoidedDays: without(f.avoidedDays, day), daysOff: without(f.daysOff, day) }),
        wasOff ? `${day} is no longer a desired day off: a day cannot be both preferred and a day off.` : ''
      );
    }
    if (f.avoidedDays.includes(day)) return update(() => ({ avoidedDays: without(f.avoidedDays, day) }));
    update(() => ({ avoidedDays: [...f.avoidedDays, day], preferredDays: without(f.preferredDays, day) }));
  }

  // Desired days off (their own section): tap to add in order of preference, tap again to remove
  function toggleDayOff(day) {
    if (!open) return;
    const f = form;
    if (f.daysOff.includes(day)) return update(() => ({ daysOff: without(f.daysOff, day) }));
    if (f.daysOff.length + 1 >= DAYS.length) return setHint('At least one teaching day must not be a day off.');
    const wasPreferred = f.preferredDays.includes(day);
    update(
      () => ({ daysOff: [...f.daysOff, day], preferredDays: without(f.preferredDays, day) }),
      wasPreferred ? `${day} is no longer a preferred day: a day cannot be both preferred and a day off.` : ''
    );
  }

  const resetGrid = () => update(() => ({ cells: [], preferredDays: [], avoidedDays: [] }));

  // Priorities: move or remove one day of a list
  const moveIn = (key, i, dir) => update((f) => ({ [key]: move(f[key], i, dir) }));
  const removeFrom = (key, i) => update((f) => ({ [key]: f[key].filter((_, j) => j !== i) }));

  async function save() {
    setSaving(true);
    setSaveError('');
    try {
      await api.put(`/schedule-preferences/${termId}`, body);
      toast.success('Preferences saved');
      reload();
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const groups = data?.availableGroups ?? [];
  const toggleGroup = (g) => update((f) => ({ groups: f.groups.includes(g) ? f.groups.filter((x) => x !== g) : [...f.groups, g] }));
  const marked = form.cells.length + form.preferredDays.length + form.avoidedDays.length;

  // "Your priorities": the preferred and avoided days, each in rank order (days off rank themselves
  // in their own section, by the order they are tapped)
  const ranked = [
    { key: 'preferredDays', title: 'Preferred days', tone: 'prefer' },
    { key: 'avoidedDays', title: 'Avoided days', tone: 'avoid' },
  ].filter((section) => form[section.key].length > 0);

  return (
    <>
      <PageHeader
        title="Scheduling preferences"
        subtitle="Optional. Tell your advisor which days, times and groups suit you, and what matters most."
        actions={
          data && (
            <div className="pref-save">
              {(dirty || data.preferences) && (
                <span className={`pref-save-state${dirty ? ' is-dirty' : ''}`}>
                  <span className="pref-dot" aria-hidden="true" />
                  {dirty ? 'Unsaved changes' : 'All changes saved'}
                </span>
              )}
              <Button variant="success" onClick={save} loading={saving} disabled={!open || (!dirty && Boolean(data.preferences))}>
                {data.preferences ? 'Save changes' : 'Send preferences'}
              </Button>
            </div>
          )
        }
      />

      <div className="stack">
        {error && <Notice tone="danger">{error.message}</Notice>}
        {saveError && (
          <Notice tone="danger" title="Not saved">
            {saveError}
          </Notice>
        )}

        {/* The term: which one, and until when it is open */}
        <div className="pref-term">
          <TermSelect terms={terms} />
          {data && (
            <span className="pref-term-deadline">
              {open ? (
                <>
                  Open until <strong>{formatDate(data.term.advisingDeadline)}</strong>
                </>
              ) : data.term.isCurrent ? (
                <>Closed on {formatDate(data.term.advisingDeadline)}</>
              ) : (
                'Only the current term takes preferences'
              )}
            </span>
          )}
        </div>
        {data && !open && <Notice tone="warning" title="Preferences are closed for this term">You can still see what you sent.</Notice>}

        {/* What preferences can and cannot do (req 57), up front */}
        {data && (
          <Notice tone="info" title="Preferences are not guaranteed">
            {data.disclaimer ??
              'Preferences are not guaranteed and cannot override mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.'}
          </Notice>
        )}

        {hint && (
          <p className="pref-rule pref-hint" role="status">
            <Icon name="info" size={16} /> {hint}
          </p>
        )}

        {!data ? (
          <Skeleton width="100%" height="24rem" radius="var(--radius-lg)" />
        ) : (
          <>
            <div className="pref-main">
              {/* How it works */}
              <aside className="pref-guide" aria-label="How it works">
                <p className="pref-eyebrow">How it works</p>
                <ol className="pref-steps">
                  <li>
                    <strong>Choose Prefer or Avoid.</strong>
                  </li>
                  <li>
                    <strong>Tap a day’s name for the whole day, periods for a time range, or a period’s name (e.g. 5th) for every day.</strong>
                  </li>
                  <li>
                    <strong>Tap it again to remove it.</strong>
                  </li>
                  <li>
                    <strong>Rank your preferred and avoided days in “Your priorities”, and pick days off in order.</strong>
                  </li>
                </ol>
                <ul className="pref-counts">
                  <li>
                    <span className="pref-swatch is-prefer" aria-hidden="true" />
                    <strong>{form.preferredDays.length}</strong> preferred day{form.preferredDays.length === 1 ? '' : 's'},{' '}
                    <strong>{body.preferredTimes.length}</strong> time range{body.preferredTimes.length === 1 ? '' : 's'}
                  </li>
                  <li>
                    <span className="pref-swatch is-avoid" aria-hidden="true" />
                    <strong>{form.avoidedDays.length}</strong> avoided day{form.avoidedDays.length === 1 ? '' : 's'},{' '}
                    <strong>{body.avoidedTimes.length}</strong> time range{body.avoidedTimes.length === 1 ? '' : 's'}
                  </li>
                  <li>
                    <span className="pref-swatch is-off" aria-hidden="true" />
                    <strong>{form.daysOff.length}</strong> day{form.daysOff.length === 1 ? '' : 's'} off
                  </li>
                </ul>
              </aside>

              {/* The week */}
              <section className="pref-grid-card" aria-labelledby="pref-grid-title">
                <header className="pref-grid-head">
                  <div>
                    <p className="pref-eyebrow">Days and times</p>
                    <h2 id="pref-grid-title" className="pref-title">
                      What works for you?
                    </h2>
                  </div>
                  <div className="pref-tools-row">
                    <div className="pref-tools" role="radiogroup" aria-label="Tool">
                      {TOOLS.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={tool === t.id}
                          className={`pref-tool is-${t.id}${tool === t.id ? ' is-on' : ''}`}
                          onClick={() => setTool(t.id)}
                          disabled={!open}
                        >
                          <span className={`pref-swatch is-${t.id}`} aria-hidden="true" />
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <Button icon="close" onClick={resetGrid} disabled={!open || marked === 0}>
                      Reset
                    </Button>
                  </div>
                </header>

                <div className="pref-grid-wrap">
                  <table className="pref-grid">
                    <thead>
                      <tr>
                        <th scope="col" className="pref-corner">
                          Period
                        </th>
                        {DAYS.map((day) => {
                          const mark = dayMarkOf(form, day);
                          return (
                            <th key={day} scope="col">
                              <button
                                type="button"
                                className={`pref-day${mark ? ` is-${mark}` : ''}`}
                                onClick={() => paintDay(day)}
                                disabled={!open}
                                aria-label={`${day}${mark ? `, ${DAY_MARK_LABEL[mark].toLowerCase()}` : ''}: mark the whole day`}
                              >
                                {day.slice(0, 3)}
                                <span className={`pref-day-state${mark ? ` is-${mark}` : ''}`}>{mark ? DAY_MARK_LABEL[mark] : ' '}</span>
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {SLOTS.map((slot) => {
                        const p = periodOf(slot);
                        return (
                          <tr key={slot}>
                            <th scope="row" className="pref-period">
                              <button
                                type="button"
                                className="pref-period-btn"
                                onClick={() => paintPeriod(slot)}
                                disabled={!open}
                                aria-label={`${ORDINALS[slot - 1]} period (${p?.startTime}): mark it on every day`}
                              >
                                <strong>{ORDINALS[slot - 1]}</strong>
                                <span>{p?.startTime}</span>
                              </button>
                            </th>
                            {DAYS.map((day) => {
                              // A period's own mark wins; an unmarked period shows its day's mark (dashed)
                              const own = cellOf.get(keyOf(day, slot));
                              const kind = own || dayMarkOf(form, day);
                              return (
                                <td key={day}>
                                  <button
                                    type="button"
                                    className={`pref-cell${kind ? ` is-${kind}` : ''}${kind && !own ? ' is-whole-day' : ''}`}
                                    onClick={() => paint(day, slot)}
                                    disabled={!open}
                                    aria-pressed={Boolean(own)}
                                    aria-label={`${day} ${ORDINALS[slot - 1]} period${kind ? `: ${CELL_LABEL[kind]}` : ''}`}
                                  >
                                    {kind === 'prefer' && <Icon name="check" size={14} />}
                                    {kind && CELL_LABEL[kind]}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <footer className="pref-grid-foot">
                  <span className="pref-legend">
                    <span>
                      <span className="pref-swatch is-prefer" aria-hidden="true" /> Prefer
                    </span>
                    <span>
                      <span className="pref-swatch is-avoid" aria-hidden="true" /> Avoid
                    </span>
                    <span>
                      <span className="pref-swatch" aria-hidden="true" /> No preference
                    </span>
                  </span>
                  <span>Dashed = from the day’s mark; solid = that period’s own mark</span>
                </footer>
              </section>
            </div>

            {/* Req 57: desired days off, apart from the grid */}
            <section className="pref-daysoff" aria-labelledby="pref-daysoff-title">
              <div className="pref-extras-head">
                <div>
                  <p className="pref-eyebrow">Optional</p>
                  <h2 id="pref-daysoff-title" className="pref-title">
                    Desired days off
                  </h2>
                </div>
                <span className="text-footnote text-secondary">Days you would like no classes at all. Tap in order of preference.</span>
              </div>
              <div className="pref-pills" role="group" aria-label="Desired days off">
                {DAYS.map((day) => {
                  const rank = form.daysOff.indexOf(day) + 1;
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`pref-pill pref-pill-off${rank ? ' is-on' : ''}`}
                      aria-pressed={rank > 0}
                      aria-label={rank ? `${day}, day off choice ${rank}` : day}
                      onClick={() => toggleDayOff(day)}
                      disabled={!open}
                    >
                      {rank > 0 && <span className="pref-pill-rank">{rank}</span>}
                      {day}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Req 57: the student ranks their days; #1 counts most in each list */}
            <section className="pref-priorities" aria-labelledby="pref-priorities-title">
              <div className="pref-extras-head">
                <div>
                  <p className="pref-eyebrow">Ranking</p>
                  <h2 id="pref-priorities-title" className="pref-title">
                    Your priorities
                  </h2>
                </div>
                <span className="text-footnote text-secondary">#1 matters most in each list. Use the arrows to reorder.</span>
              </div>
              {ranked.length === 0 ? (
                <p className="pref-priorities-empty">Nothing to rank yet. Prefer or avoid a day in the grid (tap its name) and it appears here.</p>
              ) : (
                <div className="pref-priority-grid">
                  {ranked.map((section) => {
                    const items = form[section.key];
                    return (
                      <div key={section.key} className="pref-priority-list">
                        <h3>
                          <span className={`pref-swatch is-${section.tone}`} aria-hidden="true" />
                          {section.title}
                        </h3>
                        <ol>
                          {items.map((day, i) => (
                            <li key={day}>
                              <span className="pref-priority-rank">#{i + 1}</span>
                              <span className="pref-priority-text">{day}</span>
                              <span className="pref-priority-actions">
                                <Button size="sm" variant="plain" iconOnly icon="chevron-up" label={`Move ${day} up`} disabled={!open || i === 0} onClick={() => moveIn(section.key, i, -1)} />
                                <Button
                                  size="sm"
                                  variant="plain"
                                  iconOnly
                                  icon="chevron-down"
                                  label={`Move ${day} down`}
                                  disabled={!open || i === items.length - 1}
                                  onClick={() => moveIn(section.key, i, 1)}
                                />
                                <Button size="sm" variant="plain" iconOnly icon="close" label={`Remove ${day}`} disabled={!open} onClick={() => removeFrom(section.key, i)} />
                              </span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Two optional extras */}
            <section className="pref-extras" aria-labelledby="pref-extras-title">
              <div className="pref-extras-head">
                <div>
                  <p className="pref-eyebrow">Only if useful</p>
                  <h2 id="pref-extras-title" className="pref-title">
                    Groups and a note
                  </h2>
                </div>
                <span className="text-footnote text-secondary">You can skip both of these.</span>
              </div>
              <div className="pref-cards">
                <ExtraCard
                  number="01"
                  title="Preferred groups"
                  summary={form.groups.length ? form.groups.map((g) => `Group ${g}`).join(', ') : ''}
                  open={openCard === 'groups'}
                  onToggle={() => setOpenCard((c) => (c === 'groups' ? null : 'groups'))}
                >
                  {groups.length ? (
                    <>
                      <p className="pref-field-label">Tap the groups you prefer.</p>
                      <div className="pref-pills" role="group" aria-label="Preferred groups">
                        {groups.map((g) => {
                          const on = form.groups.includes(g.group);
                          return (
                            <button
                              key={g.group}
                              type="button"
                              className={`pref-pill${on ? ' is-on' : ''}`}
                              aria-pressed={on}
                              onClick={() => toggleGroup(g.group)}
                              disabled={!open}
                            >
                              {on && <Icon name="check" size={14} />}
                              Group {g.group}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <p className="text-footnote text-secondary">No groups are published for your major and semester yet.</p>
                  )}
                </ExtraCard>
                <ExtraCard
                  number="02"
                  title="A note for your advisor"
                  summary={form.note.trim() ? 'Note added' : ''}
                  open={openCard === 'note'}
                  onToggle={() => setOpenCard((c) => (c === 'note' ? null : 'note'))}
                >
                  <label className="pref-field-label" htmlFor="pref-note">
                    What should your advisor know?
                  </label>
                  <TextArea
                    id="pref-note"
                    value={form.note}
                    maxLength={NOTE_MAX}
                    rows={4}
                    onChange={(e) => update(() => ({ note: e.target.value }))}
                    disabled={!open}
                  />
                  <span className="pref-count">
                    {form.note.length}/{NOTE_MAX}
                  </span>
                </ExtraCard>
              </div>
            </section>
          </>
        )}
      </div>
    </>
  );
}

// One optional extra: a header that opens it (number, title, what is set), then its controls and Done
function ExtraCard({ number, title, summary, open, onToggle, children }) {
  return (
    <section className={`pref-card${open ? ' is-open' : ''}`}>
      <button type="button" className="pref-card-head" aria-expanded={open} onClick={onToggle}>
        <span className="pref-card-number">{number}</span>
        <span className="pref-card-text">
          <span className="pref-eyebrow">Optional</span>
          <strong>{title}</strong>
          <span className="pref-card-summary">{summary}</span>
        </span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} />
      </button>
      {open && (
        <div className="pref-card-body">
          {children}
          <div className="pref-card-actions">
            <Button variant="primary" onClick={onToggle}>
              Done
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
