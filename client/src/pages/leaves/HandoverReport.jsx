// Sprint 3, sick leave: where each student stands, so the cover (or the advisor back from leave) can
// pick up their work: advising reasons, allowance, schedule status with the next step, and what is
// waiting on a decision. report: GET /advisor-leaves/:id/report (or /mine), one entry per student.
import { Badge, EmptyState, Skeleton, StatusBadge } from '../../components/ui';
import './leaves.css';

const REASONS = {
  probation: 'Probation',
  failed_courses: 'Failed courses',
  unattended_courses: 'Unattended courses',
  undeclared_major: 'Undeclared major',
  transfer: 'Transfer',
};
const REQUESTS = {
  slot_change: 'Slot change',
  mandatory_removal: 'Mandatory removal',
  extra_hours: 'Extra hours',
  exit_exam: 'Exit exam',
  graduation_plan: 'Graduation plan',
};

export function HandoverReport({ report, empty = 'No students in this report.' }) {
  if (!report?.length) return <EmptyState icon="students" title={empty} />;
  return (
    <ul className="handover-list">
      {report.map((s) => (
        <li key={s.studentId} className="handover-card">
          <div className="handover-head">
            <span className="handover-name">
              <strong>{s.fullName}</strong>
              <span className="text-footnote text-secondary tabular">
                {s.studentId} · {s.major} semester {s.currentSemester}
              </span>
            </span>
            <StatusBadge status={s.workflowStatus} />
          </div>
          <dl className="handover-facts">
            <div>
              <dt>Advising reasons</dt>
              <dd>{s.advisingReasons.length ? s.advisingReasons.map((r) => REASONS[r] ?? r).join(', ') : '—'}</dd>
            </div>
            <div>
              <dt>Allowed hours</dt>
              <dd className="tabular">
                {s.allowedHours ?? '—'}
                {s.academicStanding === 'probation' && <Badge tone="warning">Probation</Badge>}
              </dd>
            </div>
            <div>
              <dt>Next step</dt>
              <dd>{!s.blockingStep || s.blockingStep === 'None' ? 'Nothing to do' : s.blockingStep}</dd>
            </div>
            <div>
              <dt>Waiting on a decision</dt>
              <dd>
                {s.waitingRequests.length ? (
                  <span className="handover-tags">
                    {s.waitingRequests.map((r) => (
                      <Badge key={r} tone="accent">
                        {REQUESTS[r] ?? r}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  '—'
                )}
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

// While the report loads: one card per student, shaped like the real ones, so nothing jumps
export function HandoverReportSkeleton({ count = 2 }) {
  return (
    <ul className="handover-list" aria-busy="true" aria-label="Loading the students' report">
      {Array.from({ length: Math.max(1, count) }, (_, i) => (
        <li key={i} className="handover-card">
          <div className="handover-head">
            <span className="handover-name">
              <Skeleton width="9rem" height="1rem" />
              <Skeleton width="7rem" height="0.75rem" />
            </span>
            <Skeleton width="4.5rem" height="1.25rem" radius="999px" />
          </div>
          <div className="handover-facts">
            {[0, 1, 2, 3].map((k) => (
              <span key={k} className="handover-name">
                <Skeleton width="5rem" height="0.625rem" />
                <Skeleton width={k % 2 ? '60%' : '85%'} height="0.875rem" />
              </span>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
