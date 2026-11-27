// Req 24: copy a previous term's course offerings into the term on screen, as unpublished drafts.
// Three steps in one dialog: choose the source -> Preview (a dry run, nothing saved) -> Copy -> done.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Badge, Dialog, ErrorNotice, Field, Icon, Notice, Select } from '../../components/ui';
import { groupsText } from './offeringFields.js';

// The terms that can take a copy: every term that has an earlier one, newest first
function targetsOf(terms) {
  return terms.filter((t) => sourcesFor(terms, t).length > 0).sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
}

// The terms that start before the target, newest first; the latest one of the same season first
function sourcesFor(terms, target) {
  const before = terms
    .filter((t) => t._id !== target._id && new Date(t.startDate) < new Date(target.startDate))
    .sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
  const same = before.find((t) => t.season === target.season);
  return same ? [same, ...before.filter((t) => t !== same)] : before;
}

// The semester(s) an offering is for, from its eligible groups: 5, or '5, 7', or null when it has none
function semesterKeyOf(offering) {
  const semesters = [...new Set((offering.eligibleGroups ?? []).map((g) => g.semester).filter((s) => s != null))].sort((a, b) => a - b);
  return semesters.length ? semesters.join(', ') : null;
}

// The offerings to copy and the skipped ones, grouped by semester, in semester order
function bySemester(result) {
  const groups = new Map();
  const add = (kind, item) => {
    const key = semesterKeyOf(item);
    if (!groups.has(key)) groups.set(key, { key, copied: [], skipped: [] });
    groups.get(key)[kind].push(item);
  };
  result.copied.forEach((c) => add('copied', c));
  result.skipped.forEach((s) => add('skipped', s));
  const order = (key) => (key == null ? Infinity : Number(String(key).split(',')[0]));
  return [...groups.values()].sort((a, b) => order(a.key) - order(b.key));
}

const semesterTitle = (key) => (key == null ? 'No semester' : key.includes(',') ? `Semesters ${key}` : `Semester ${key}`);

// One semester: a row that opens to show its offerings (same look as Pending work's groups)
function SemesterGroup({ group, dryRun, open, onToggle }) {
  const conflicts = group.copied.filter((c) => c.conflicts.length).length;
  const total = group.copied.length + group.skipped.length;
  const parts = [
    group.copied.length && `${group.copied.length} ${dryRun ? 'to copy' : 'copied'}`,
    group.skipped.length && `${group.skipped.length} skipped`,
  ].filter(Boolean);
  const bodyId = `copy-semester-${group.key ?? 'none'}`;
  return (
    <li className={`copy-group${open ? ' is-open' : ''}`}>
      <button type="button" className="copy-group-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={16} className="copy-group-chevron" />
        <span className="copy-group-title">
          <strong>{semesterTitle(group.key)}</strong>
          <span className="text-footnote text-secondary">{parts.join(' · ')}</span>
        </span>
        {conflicts > 0 && <Badge tone="danger">{`${conflicts} with conflicts`}</Badge>}
        <span className="copy-group-count tabular">{total}</span>
      </button>
      {open && (
        <div id={bodyId} className="copy-group-body stack-sm">
          {group.copied.length > 0 && <CopiedList items={group.copied} />}
          {group.skipped.length > 0 && (
            <section className="copy-skipped stack-sm">
              <h3 className="copy-skipped-title">
                <Icon name="alert" size={16} />
                {group.skipped.length} skipped, not copied
              </h3>
              <SkippedList items={group.skipped} />
            </section>
          )}
        </div>
      )}
    </li>
  );
}

function Summary({ result }) {
  const groups = bySemester(result);
  // Each semester opens on its own (several can be open to compare); a single semester starts open
  const [openKeys, setOpenKeys] = useState(() => new Set(groups.length === 1 ? [groups[0].key] : []));
  const toggle = (key) =>
    setOpenKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return (
    <div className="copy-summary stack-sm">
      <Notice tone={result.dryRun ? 'info' : 'success'}>{result.message}</Notice>
      {groups.length > 0 && (
        <ul className="copy-groups" aria-label="Offerings by semester">
          {groups.map((g) => (
            <SemesterGroup key={g.key ?? 'none'} group={g} dryRun={result.dryRun} open={openKeys.has(g.key)} onToggle={() => toggle(g.key)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CopiedList({ items }) {
  return (
          <ul className="rows text-callout">
            {items.map((c) => (
              <li key={`${c.course.code}-${groupsText(c.eligibleGroups)}`}>
                <div>
                  <strong className="tabular">{c.course.code}</strong> {c.course.name}
                </div>
                <div className="text-footnote text-secondary">
                  {groupsText(c.eligibleGroups)} · {c.slots.length} slots
                </div>
                {/* each conflict on its own line, wrapping (a badge doesn't wrap, so a long one was cut off) */}
                {c.conflicts.length > 0 && (
                  <ul className="copy-conflicts mt-2">
                    {c.conflicts.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
  );
}

// The reason in a few words: the course, semester and term are already on screen
function shortReason({ course, reason }) {
  if (/already has an offering/.test(reason)) return 'Already has an offering';
  const rest = reason.startsWith(course.code) ? reason.slice(course.code.length).trim() : reason;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

function SkippedList({ items }) {
  return (
    <ul className="copy-skipped-list text-callout">
      {items.map((s) => (
        <li key={`${s.course.code}-${groupsText(s.eligibleGroups)}`}>
          <div>
            <strong className="tabular">{s.course.code}</strong> {s.course.name}
          </div>
          <div className="text-footnote">{shortReason(s)}</div>
        </li>
      ))}
    </ul>
  );
}

// targetTermId: the term the page shows, the first choice for "Copy into"; any term with an earlier
// term to copy from can be picked in the dialog. onCopied(termId) runs after the copy.
export function DuplicateOfferingsDialog({ open, targetTermId, onClose, onCopied }) {
  const [terms, setTerms] = useState(null);
  const [intoId, setIntoId] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Fresh every time it opens, so a term created meanwhile shows up
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setPreview(null);
    setResult(null);
    setError('');
    setTerms(null);
    api
      .get('/academic-terms')
      .then(({ terms: all }) => {
        if (cancelled) return;
        setTerms(all);
        // Into: the page's term when it can take a copy, else the newest term that can
        const targets = targetsOf(all);
        const target = targets.find((t) => t._id === targetTermId) ?? targets[0];
        setIntoId(target?._id ?? '');
        setSourceId(target ? sourcesFor(all, target)[0]?._id ?? '' : '');
      })
      .catch((e) => !cancelled && setError(e));
    return () => {
      cancelled = true;
    };
  }, [open, targetTermId]);

  const targets = terms ? targetsOf(terms) : [];
  const target = targets.find((t) => t._id === intoId);
  const sources = terms && target ? sourcesFor(terms, target) : [];
  const source = sources.find((t) => t._id === sourceId);

  async function run(dryRun) {
    setLoading(true);
    setError('');
    try {
      const answer = await api.post('/course-offerings/duplicate', {
        sourceAcademicYear: source.academicYear,
        sourceSeason: source.season,
        targetTermId: intoId,
        dryRun,
      });
      if (dryRun) setPreview(answer);
      else {
        setResult(answer);
        onCopied(intoId);
      }
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }

  const step = result ? 'done' : preview ? 'preview' : 'choose';
  const submit = {
    choose: { label: 'Preview', run: () => run(true), disabled: !source },
    preview: { label: `Copy ${preview?.copied.length ?? 0} offerings`, run: () => run(false), disabled: !preview?.copied.length },
    done: null,
  }[step];

  return (
    <Dialog
      open={open}
      wide
      side={step === 'choose' ? undefined : 'right'}
      title={step === 'done' && target ? `Copied into ${target.name}` : 'Copy offerings from a previous term'}
      description={
        step !== 'done' &&
        'Copies are unpublished drafts. Students, seat counts and schedules are not copied, and offerings the term already has are skipped.'
      }
      onClose={onClose}
      cancelLabel={step === 'done' ? 'Close' : 'Cancel'}
      submitLabel={submit?.label}
      onSubmit={submit?.run}
      submitting={loading}
      submitDisabled={submit?.disabled}
      submitVariant="primary"
    >
      {step !== 'done' &&
        (terms && targets.length === 0 ? (
          <Notice>There’s no earlier term to copy from.</Notice>
        ) : (
          <div className="form-fields">
          {/* Into which term first: the terms to copy from depend on it */}
          <Field label="Copy into">
            <Select
              value={intoId}
              disabled={!terms || loading}
              onChange={(e) => {
                const next = targets.find((t) => t._id === e.target.value);
                setIntoId(e.target.value);
                setSourceId(next ? sourcesFor(terms, next)[0]?._id ?? '' : '');
                setPreview(null);
              }}
              data-testid="copy-into"
            >
              {!terms && <option>Loading terms…</option>}
              {targets.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Copy from">
            <Select
              value={sourceId}
              disabled={!terms || loading}
              onChange={(e) => {
                setSourceId(e.target.value);
                setPreview(null);
              }}
            >
              {!terms && <option>Loading terms…</option>}
              {sources.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          </div>
        ))}
      <ErrorNotice error={error} />
      {(result ?? preview) && <Summary result={result ?? preview} />}
    </Dialog>
  );
}
