// Req 57: an advising student submits or updates their scheduling preferences for the current term,
// before its advising deadline. Everything is optional. The week is one grid (days x periods): pick a
// tool (Prefer or Avoid) and tap periods; tap a day's name to mark the whole day (a preferred day, or
// an avoided day, saved as a day off). Tapping a mark again removes it; tapping it with the other tool
// switches it. Reset clears the week. Groups and a note sit below as two optional cards.
//
// Preferred and avoided periods can be mixed; marking a period (or a whole row) only replaces what was
// in that period (or row). A day cannot be both a preferred day and a day off.
// The order things are marked in is their priority: the first counts most.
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
// 'free' is stored as avoided periods (avoidedTimes) and, for a whole day, a day off (daysOff)
const TOOLS = [
  { id: 'prefer', label: 'Prefer' },
  { id: 'free', label: 'Avoid' },
];
const range = (from, to) => SLOTS.filter((s) => s >= Number(from) && s <= Number(to));
const keyOf = (day, slot) => `${day}|${slot}`;

// The server's time items ({ day | null, fromSlot, toSlot }) as single cells, in order
const expand = (items = []) =>
  items.flatMap((t) => (t.day ? [t.day] : DAYS).flatMap((day) => range(t.fromSlot, t.toSlot).map((slot) => ({ day, slot }))));

// Cells back to time items: each day's neighbouring periods joined, ranked by their earliest mark
function toRuns(cells) {
  const firstMark = new Map(cells.map((c, i) => [keyOf(c.day, c.slot), i]));
  const runs = [];
  for (const day of DAYS) {
    const slots = cells.filter((c) => c.day === day).map((c) => c.slot).sort((a, b) => a - b);
    for (const slot of slots) {
      const last = runs[runs.length - 1];
      if (last && last.day === day && last.toSlot === slot - 1) last.toSlot = slot;
      else runs.push({ day, fromSlot: slot, toSlot: slot });
    }
  }
  const rank = (run) => Math.min(...range(run.fromSlot, run.toSlot).map((s) => firstMark.get(keyOf(run.day, s))));
  return runs.sort((a, b) => rank(a) - rank(b));
}

const withPriority = (items) => items.map((item, i) => ({ ...item, priority: i + 1 }));
const EMPTY = { cells: [], preferredDays: [], avoidedDays: [], daysOff: [], groups: [], note: '' };

function fromServer(prefs) {
  if (!prefs) return EMPTY;
  const seen = new Set();
  const cells = [
    ...expand(prefs.preferredTimes).map((c) => ({ ...c, kind: 'prefer' })),
    ...expand(prefs.avoidedTimes).map((c) => ({ ...c, kind: 'free' })),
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
    avoidedTimes: withPriority(toRuns(form.cells.filter((c) => c.kind === 'free'))),
    preferredGroups: withPriority(form.groups.map((group) => ({ group: Number(group) }))),
    note: form.note.trim(),
  };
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

  const loaded = useMemo(() => fromServer(data?.preferences), [data]);
  useEffect(() => {
    if (data) setForm(loaded);
  }, [data, loaded]);

  const open = Boolean(data?.term.isOpen);
  const dirty = JSON.stringify(toBody(form)) !== JSON.stringify(toBody(loaded));
  const cellOf = new Map(form.cells.map((c) => [keyOf(c.day, c.slot), c.kind]));
  const preferCount = form.cells.filter((c) => c.kind === 'prefer').length;
  const freeCount = form.cells.length - preferCount;
  const avoidedDayCount = form.daysOff.length + form.avoidedDays.length;

  const update = (change) => {
    setForm((f) => ({ ...f, ...change(f) }));
    setSaveError('');
  };

  // Tap a period: marked with the same tool, it is removed; otherwise it takes the tool's mark
  function paint(day, slot) {
    if (!open) return;
    const key = keyOf(day, slot);
    update((f) => {
      const same = f.cells.find((c) => keyOf(c.day, c.slot) === key)?.kind === tool;
      // Only this period changes; every other mark stays as it is
      let cells = f.cells.filter((c) => keyOf(c.day, c.slot) !== key);
      if (!same) cells = [...cells, { day, slot, kind: tool }];
      return { cells };
    });
  }

  // Tap a period's name (e.g. "5th"): marks that period on every day (days avoided whole are left
  // as they are). If it is already marked with the tool on all of them, it is removed instead.
  function paintPeriod(slot) {
    if (!open) return;
    update((f) => {
      const days = DAYS.filter((d) => !f.daysOff.includes(d) && !f.avoidedDays.includes(d));
      const allSet = days.length > 0 && days.every((d) => f.cells.some((c) => c.day === d && c.slot === slot && c.kind === tool));
      // Only this row changes: marks in other rows stay as they are
      const otherRows = f.cells.filter((c) => c.slot !== slot);
      if (allSet) return { cells: otherRows };
      // In this row: what already has the tool's mark keeps its place (priority); the rest takes it
      const row = f.cells.filter((c) => c.slot === slot && c.kind === tool);
      const added = days.filter((d) => !row.some((c) => c.day === d)).map((day) => ({ day, slot, kind: tool }));
      return { cells: [...otherRows, ...row, ...added] };
    });
  }

  // Tap a day's name: marked with the same tool, it is removed; otherwise it switches to the tool's mark
  function paintDay(day) {
    if (!open) return;
    const without = (list) => list.filter((d) => d !== day);
    update((f) => {
      const preferred = f.preferredDays.includes(day);
      const avoided = f.daysOff.includes(day) || f.avoidedDays.includes(day);
      if (tool === 'prefer') {
        return preferred
          ? { preferredDays: without(f.preferredDays) }
          : { preferredDays: [...f.preferredDays, day], daysOff: without(f.daysOff), avoidedDays: [] };
      }
      return avoided
        ? { daysOff: without(f.daysOff), avoidedDays: without(f.avoidedDays) }
        : { daysOff: [...f.daysOff, day], preferredDays: without(f.preferredDays) };
    });
  }

  const resetWeek = () => update(() => ({ cells: [], preferredDays: [], avoidedDays: [], daysOff: [] }));

  async function save() {
    setSaving(true);
    setSaveError('');
    try {
      await api.put(`/schedule-preferences/${termId}`, toBody(form));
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
  const marked = form.cells.length + form.preferredDays.length + form.daysOff.length + form.avoidedDays.length;

  return (
    <>
      <PageHeader
        title="Scheduling preferences"
        subtitle="Optional. Mark the times you prefer or want to avoid."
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

        {!data ? (
          <Skeleton width="100%" height="24rem" radius="var(--radius-lg)" />
        ) : (
          <>
            <div className="pref-main">
              {/* How it works, and what is marked so far */}
              <aside className="pref-guide" aria-label="How it works">
                <p className="pref-eyebrow">How it works</p>
                <ol className="pref-steps">
                  <li>
                    <strong>Choose Prefer or Avoid.</strong>
                  </li>
                  <li>
                    <strong>Tap a period. Tap a day’s name for the whole day, or a period’s name (e.g. 5th) for every day.</strong>
                  </li>
                  <li>
                    <strong>Tap it again to remove it.</strong>
                  </li>
                </ol>
                <ul className="pref-counts">
                  <li>
                    <span className="pref-swatch is-prefer" aria-hidden="true" />
                    <strong>{preferCount + form.preferredDays.length}</strong> preferred
                    {form.preferredDays.length > 0 ? ` (${form.preferredDays.map((d) => d.slice(0, 3)).join(', ')})` : ''}
                  </li>
                  <li>
                    <span className="pref-swatch is-free" aria-hidden="true" />
                    <strong>{freeCount + avoidedDayCount}</strong> avoided
                    {avoidedDayCount > 0 ? ` (${[...form.daysOff, ...form.avoidedDays].map((d) => d.slice(0, 3)).join(', ')})` : ''}
                  </li>
                </ul>
                <p className="pref-guide-note">First marked counts most.</p>
              </aside>

              {/* The week */}
              <section className="pref-grid-card" aria-labelledby="pref-grid-title">
                <header className="pref-grid-head">
                  <div>
                    <p className="pref-eyebrow">Optional availability</p>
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
                          className={`pref-tool${tool === t.id ? ' is-on' : ''}`}
                          onClick={() => setTool(t.id)}
                          disabled={!open}
                        >
                          <span className={`pref-swatch is-${t.id}`} aria-hidden="true" />
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <Button onClick={resetWeek} disabled={!open || marked === 0}>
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
                          const state =
                            form.daysOff.includes(day) || form.avoidedDays.includes(day)
                              ? 'Avoided'
                              : form.preferredDays.includes(day)
                                ? 'Preferred'
                                : '';
                          return (
                            <th key={day} scope="col">
                              <button
                                type="button"
                                className="pref-day"
                                onClick={() => paintDay(day)}
                                disabled={!open}
                                aria-label={`${day}${state ? `, ${state.toLowerCase()}` : ''}: mark the whole day`}
                              >
                                {day.slice(0, 3)}
                                {state && <span className={`pref-day-state is-${state === 'Preferred' ? 'prefer' : 'free'}`}>{state}</span>}
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {SLOTS.map((slot) => {
                        const p = PERIODS.find((x) => x.number === slot);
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
                              // A whole avoided day covers its periods; tapping one of them acts on the day
                              const off = form.daysOff.includes(day) || form.avoidedDays.includes(day);
                              const kind = off ? 'free' : cellOf.get(keyOf(day, slot));
                              const text = kind === 'prefer' ? 'Prefer' : kind === 'free' ? 'Avoid' : '';
                              return (
                                <td key={day}>
                                  <button
                                    type="button"
                                    className={`pref-cell${kind ? ` is-${kind}` : ''}${off ? ' is-off' : ''}`}
                                    onClick={() => (off ? paintDay(day) : paint(day, slot))}
                                    disabled={!open}
                                    aria-pressed={Boolean(kind)}
                                    aria-label={`${day} ${ORDINALS[slot - 1]} period${text ? `: ${text}` : ''}`}
                                  >
                                    {kind === 'prefer' && <Icon name="check" size={14} />}
                                    {text}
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
                      <span className="pref-swatch is-free" aria-hidden="true" /> Avoid
                    </span>
                    <span>
                      <span className="pref-swatch" aria-hidden="true" /> No preference
                    </span>
                  </span>
                </footer>
              </section>
            </div>

            {/* Two optional extras */}
            <section className="pref-extras" aria-labelledby="pref-extras-title">
              <div className="pref-extras-head">
                <div>
                  <p className="pref-eyebrow">Only if useful</p>
                  <h2 id="pref-extras-title" className="pref-title">
                    Add a little more context
                  </h2>
                </div>
                <span className="text-footnote text-secondary">You can skip both of these.</span>
              </div>
              <div className="pref-cards">
                <ExtraCard
                  number="01"
                  title="Preferred class group"
                  summary={form.groups.length ? form.groups.map((g) => `Group ${g}`).join(', ') : ''}
                  open={openCard === 'groups'}
                  onToggle={() => setOpenCard((c) => (c === 'groups' ? null : 'groups'))}
                >
                  {groups.length ? (
                    <>
                      <p className="pref-field-label">Tap in order of preference.</p>
                      <div className="pref-pills" role="group" aria-label="Preferred groups">
                        {groups.map((g) => {
                          const rank = form.groups.indexOf(g.group) + 1;
                          return (
                            <button
                              key={g.group}
                              type="button"
                              className={`pref-pill${rank ? ' is-on' : ''}`}
                              aria-pressed={rank > 0}
                              aria-label={rank ? `Group ${g.group}, choice ${rank}` : `Group ${g.group}`}
                              onClick={() => toggleGroup(g.group)}
                              disabled={!open}
                            >
                              {rank > 0 && <span className="pref-pill-rank">{rank}</span>}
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

            <p className="text-footnote text-secondary">{data.disclaimer ?? 'We’ll do our best, but preferences can’t always be guaranteed.'}</p>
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
