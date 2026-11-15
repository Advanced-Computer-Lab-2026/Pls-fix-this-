// Req 73: the draft's credit hours: Selected, Allowed, Extra (only when there is some) and Remaining,
// with a bar filling up to the limit (allowed + extra). Red with a negative Remaining when over it.
import { hoursBar } from './draftRules.js';

export function HoursCard({ hours, testId = 'draft-hours' }) {
  if (!hours) return null;
  const bar = hoursBar(hours);

  return (
    <aside className="panel draft-hours" aria-label="Credit hours" data-testid={testId}>
      <h3 className="draft-hours-title">Credit hours</h3>
      <dl className="draft-hours-numbers">
        <div>
          <dt>Selected</dt>
          <dd className="tabular" data-testid={`${testId}-selected`}>{hours.selected}</dd>
        </div>
        {hours.allowed == null ? (
          <div className="draft-hours-none">
            <dt>Allowed</dt>
            <dd className="muted">No allowance for this semester</dd>
          </div>
        ) : (
          <>
            <div>
              <dt>Allowed</dt>
              <dd className="tabular" data-testid={`${testId}-allowed`}>{hours.allowed}</dd>
            </div>
            {hours.extra > 0 && (
              <div>
                <dt>Extra</dt>
                <dd className="tabular" data-testid={`${testId}-extra`}>+{hours.extra}</dd>
              </div>
            )}
            <div>
              <dt>Remaining</dt>
              <dd
                className={`tabular ${hours.overLimit ? 'draft-hours-over' : ''}`}
                data-testid={`${testId}-remaining`}
              >
                {hours.remaining}
              </dd>
            </div>
          </>
        )}
      </dl>
      {hours.limit != null && (
        <div
          className="draft-hours-bar"
          role="meter"
          aria-label="Credit hours used"
          aria-valuemin={0}
          aria-valuemax={hours.limit}
          aria-valuenow={hours.selected}
          data-testid={`${testId}-bar`}
        >
          <span className={`draft-hours-fill draft-hours-fill-${bar.tone}`} style={{ width: `${bar.percent}%` }} />
        </div>
      )}
      {hours.limit != null && (
        <p className="muted draft-hours-caption tabular">
          {hours.selected} of {hours.limit} h
        </p>
      )}
    </aside>
  );
}
