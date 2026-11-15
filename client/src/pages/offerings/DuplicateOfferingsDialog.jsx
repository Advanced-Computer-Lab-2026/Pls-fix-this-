// Req 24: copy the course offerings of a previous term into the term on screen, as unpublished drafts.
// Three steps in one dialog: choose the source term -> Preview (dryRun: what would be copied, skipped
// and flagged, nothing saved) -> Copy -> what was done. The server decides everything; this only shows it.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { ConfirmDialog, Field } from '../../components/ui';
import { groupsText } from './offeringFields.js';

// The terms that can be copied from: those that start before the target, newest first.
// The most recent term of the same season (last year's Winter for a Winter term) comes first.
function sourceTermsFor(terms, target) {
  const before = terms
    .filter((term) => term._id !== target._id && new Date(term.startDate) < new Date(target.startDate))
    .sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
  const sameSeason = before.find((term) => term.season === target.season);
  return sameSeason ? [sameSeason, ...before.filter((term) => term !== sameSeason)] : before;
}

// What a preview or a copy returned: copied offerings with their conflicts and warnings, and the skipped ones
function DuplicateSummary({ result }) {
  return (
    <div className="offering-warnings" data-testid="duplicate-summary">
      <p className={`notice ${result.dryRun ? '' : 'notice-success'}`} data-testid="duplicate-message">
        {result.message}
      </p>

      {result.copied.length > 0 && (
        <>
          <h3>{result.dryRun ? 'Would be copied' : 'Copied'} ({result.copied.length})</h3>
          <ul data-testid="duplicate-copied">
            {result.copied.map((copy) => (
              <li key={`${copy.course.code}-${groupsText(copy.eligibleGroups)}`}>
                <span className="tabular offering-code">{copy.course.code}</span> {copy.course.name} ·{' '}
                {groupsText(copy.eligibleGroups)} · {copy.slots.length} slot(s)
                {copy.conflicts.length > 0 && (
                  <ul className="notice notice-danger" data-testid="duplicate-conflicts">
                    {copy.conflicts.map((conflict) => (
                      <li key={conflict}>{conflict}</li>
                    ))}
                  </ul>
                )}
                {copy.warnings.length > 0 && (
                  <ul className="notice" data-testid="duplicate-warnings">
                    {copy.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {result.skipped.length > 0 && (
        <>
          <h3>Skipped ({result.skipped.length})</h3>
          <ul data-testid="duplicate-skipped">
            {result.skipped.map((skip) => (
              <li key={`${skip.course.code}-${groupsText(skip.eligibleGroups)}`}>
                <span className="tabular offering-code">{skip.course.code}</span> {skip.reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// targetTermId: the term on screen. onCopied() reloads the list after a copy was saved.
export function DuplicateOfferingsDialog({ open, targetTermId, onClose, onCopied }) {
  const [terms, setTerms] = useState(null);
  const [sourceId, setSourceId] = useState('');
  const [preview, setPreview] = useState(null); // the dryRun answer
  const [result, setResult] = useState(null); // the real copy's answer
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
        const target = all.find((term) => term._id === targetTermId);
        setSourceId(target ? sourceTermsFor(all, target)[0]?._id ?? '' : '');
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [open, targetTermId]);

  const target = terms?.find((term) => term._id === targetTermId);
  const sources = terms && target ? sourceTermsFor(terms, target) : [];
  const source = sources.find((term) => term._id === sourceId);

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
      if (dryRun) {
        setPreview(answer);
      } else {
        setResult(answer);
        onCopied();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Step 3 (done) -> close; step 2 (previewed) -> copy; step 1 -> preview
  const step = result ? 'done' : preview ? 'preview' : 'choose';
  const confirm = {
    choose: { label: 'Preview', action: () => run(true), disabled: !source },
    preview: {
      label: `Copy ${preview?.copied.length ?? 0} offering(s)`,
      action: () => run(false),
      disabled: !preview?.copied.length,
    },
    done: { label: 'Done', action: onClose, disabled: false },
  }[step];

  return (
    <ConfirmDialog
      open={open}
      title={`Copy offerings into ${target?.name ?? 'this term'}`}
      confirmLabel={confirm.label}
      cancelLabel={step === 'done' ? 'Close' : 'Cancel'}
      confirmDisabled={confirm.disabled}
      loading={loading}
      onConfirm={confirm.action}
      onCancel={onClose}
      testId="duplicate"
      message={
        <>
          {step !== 'done' && (
            <>
              <p>
                Copies are unpublished drafts. Students, assigned counts, schedules and publication are not copied, and
                offerings the term already has are skipped. Review and publish the copies before scheduling uses them.
              </p>
              {terms && sources.length === 0 ? (
                <p className="notice" data-testid="duplicate-no-sources">
                  No earlier term to copy from.
                </p>
              ) : (
                <Field
                  as="select"
                  label="Copy from"
                  options={terms ? sources.map((term) => ({ value: term._id, label: term.name })) : [{ value: '', label: 'Loading terms…' }]}
                  value={sourceId}
                  disabled={!terms || loading}
                  onChange={(event) => {
                    setSourceId(event.target.value);
                    setPreview(null); // another source needs a new preview
                  }}
                  testId="duplicate-source"
                />
              )}
            </>
          )}
          {error && (
            <p role="alert" className="notice notice-danger" data-testid="duplicate-error">
              {error}
            </p>
          )}
          {(result ?? preview) && <DuplicateSummary result={result ?? preview} />}
        </>
      }
    />
  );
}
