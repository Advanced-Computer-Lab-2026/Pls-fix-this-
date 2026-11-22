// Req 24: copy a previous term's course offerings into the term on screen, as unpublished drafts.
// Three steps in one dialog: choose the source -> Preview (a dry run, nothing saved) -> Copy -> done.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Badge, Dialog, Field, Notice, Select } from '../../components/ui';
import { groupsText } from './offeringFields.js';

// The terms that start before the target, newest first; the latest one of the same season first
function sourcesFor(terms, target) {
  const before = terms
    .filter((t) => t._id !== target._id && new Date(t.startDate) < new Date(target.startDate))
    .sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
  const same = before.find((t) => t.season === target.season);
  return same ? [same, ...before.filter((t) => t !== same)] : before;
}

function Summary({ result }) {
  return (
    <div className="stack-sm">
      <Notice tone={result.dryRun ? 'info' : 'success'}>{result.message}</Notice>
      {result.copied.length > 0 && (
        <section className="stack-sm">
          <h3 className="text-callout">
            {result.dryRun ? 'Would be copied' : 'Copied'} ({result.copied.length})
          </h3>
          <ul className="rows text-callout">
            {result.copied.map((c) => (
              <li key={`${c.course.code}-${groupsText(c.eligibleGroups)}`}>
                <div className="inline-between">
                  <span>
                    <strong className="tabular">{c.course.code}</strong> {c.course.name}
                  </span>
                  <span className="text-footnote text-secondary">
                    {groupsText(c.eligibleGroups)} · {c.slots.length} slots
                  </span>
                </div>
                {c.conflicts.length > 0 && (
                  <div className="inline mt-2">
                    {c.conflicts.map((x) => (
                      <Badge key={x} tone="danger">
                        {x}
                      </Badge>
                    ))}
                  </div>
                )}
                {c.warnings.length > 0 && (
                  <p className="text-footnote text-secondary">{c.warnings.join(' · ')}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {result.skipped.length > 0 && (
        <section className="stack-sm">
          <h3 className="text-callout">Skipped ({result.skipped.length})</h3>
          <ul className="rows text-callout">
            {result.skipped.map((s) => (
              <li key={`${s.course.code}-${groupsText(s.eligibleGroups)}`}>
                <strong className="tabular">{s.course.code}</strong> <span className="text-secondary">{s.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function DuplicateOfferingsDialog({ open, targetTermId, onClose, onCopied }) {
  const [terms, setTerms] = useState(null);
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
        const target = all.find((t) => t._id === targetTermId);
        setSourceId(target ? sourcesFor(all, target)[0]?._id ?? '' : '');
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [open, targetTermId]);

  const target = terms?.find((t) => t._id === targetTermId);
  const sources = terms && target ? sourcesFor(terms, target) : [];
  const source = sources.find((t) => t._id === sourceId);

  async function run(dryRun) {
    setLoading(true);
    setError('');
    try {
      const answer = await api.post('/course-offerings/duplicate', {
        sourceAcademicYear: source.academicYear,
        sourceSeason: source.season,
        targetTermId,
        dryRun,
      });
      if (dryRun) setPreview(answer);
      else {
        setResult(answer);
        onCopied();
      }
    } catch (e) {
      setError(e.message);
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
      title={`Copy offerings into ${target?.name ?? 'this term'}`}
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
        (terms && sources.length === 0 ? (
          <Notice>There’s no earlier term to copy from.</Notice>
        ) : (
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
        ))}
      {error && <Notice tone="danger">{error}</Notice>}
      {(result ?? preview) && <Summary result={result ?? preview} />}
    </Dialog>
  );
}
