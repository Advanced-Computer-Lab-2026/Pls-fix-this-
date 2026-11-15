// Req 80: why the draft can't be marked Ready for Student Review. One line per blocking issue, with a
// way to fix it where there is one; non-blocking warnings listed separately in grey.
import { Button } from '../../components/ui';

const SLOT_ISSUES = ['missingSlot', 'duplicateGroup', 'notInCourseList', 'clash', 'lectureGroupMismatch'];

// readiness: { blocking, warnings } from GET .../draft-schedule/readiness; draftCodes: the draft's
// course codes; onAssign(courseCode) opens the slot picker; onClose hides the panel
export function ReadinessPanel({ readiness, draftCodes, editable, onAssign, onClose, testId = 'draft-issues' }) {
  const { blocking = [], warnings = [] } = readiness;

  function fix(issue) {
    if (editable && issue.courseCode && draftCodes.includes(issue.courseCode) && SLOT_ISSUES.includes(issue.type)) {
      return (
        <Button size="sm" variant="ghost" onClick={() => onAssign(issue.courseCode)} testId={`${testId}-fix`}>
          Assign slots
        </Button>
      );
    }
    if (issue.type === 'missingMandatory') {
      return <span className="muted">Add it from the mandatory list</span>;
    }
    return null;
  }

  return (
    <section className={`draft-issues ${blocking.length ? 'draft-issues-blocking' : ''}`} aria-live="polite" data-testid={testId}>
      <div className="draft-issues-head">
        <h3>
          {blocking.length
            ? `Can't mark ready: ${blocking.length} issue${blocking.length === 1 ? '' : 's'}`
            : 'No blocking issues: the draft can be marked ready'}
        </h3>
        <Button size="sm" variant="ghost" onClick={onClose} testId={`${testId}-close`}>
          Hide
        </Button>
      </div>
      {blocking.length > 0 && (
        <ul className="draft-issues-list">
          {blocking.map((issue, i) => (
            <li key={`${issue.type}-${issue.courseCode}-${i}`} data-testid={`${testId}-blocking`} data-type={issue.type}>
              <span>{issue.message}</span>
              {fix(issue)}
            </li>
          ))}
        </ul>
      )}
      {warnings.length > 0 && (
        <ul className="draft-issues-list draft-issues-warnings">
          {warnings.map((issue, i) => (
            <li key={`${issue.type}-${issue.courseCode}-${i}`} data-testid={`${testId}-warning`}>
              <span>{issue.message}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
