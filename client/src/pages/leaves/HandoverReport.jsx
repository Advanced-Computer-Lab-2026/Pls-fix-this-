// Sprint 3, sick leave: where each student stands, so the cover (or the advisor back from leave) can
// pick up their work. Kept light: a one-line summary, then one compact row per student (name, schedule
// status, and a tag only when something needs attention); a row opens to its details (advising reasons,
// allowed hours, next step, requests waiting). Students needing attention come first.
// report: GET /advisor-leaves/:id/report (or /mine), one entry per student.
import { useState } from 'react';
import { Badge, EmptyState, Icon, Skeleton, StatusBadge } from '../../components/ui';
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

const hasNextStep = (s) => Boolean(s.blockingStep) && s.blockingStep !== 'None';
const needsAttention = (s) => s.waitingRequests.length > 0 || s.academicStanding === 'probation';

export function HandoverReport({ report, empty = 'No students in this report.' }) {
  const [open, setOpen] = useState(() => new Set());
  if (!report?.length) return <EmptyState icon="students" title={empty} />;

  const toggle = (id) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const rows = [...report].sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) || a.fullName.localeCompare(b.fullName));
  const waiting = report.filter((s) => s.waitingRequests.length).length;
  const probation = report.filter((s) => s.academicStanding === 'probation').length;

  return (
    <div className="handover">
      <p className="handover-summary text-footnote text-secondary">
        {report.length} student{report.length === 1 ? '' : 's'}
        {waiting > 0 && ` · ${waiting} with requests waiting`}
        {probation > 0 && ` · ${probation} on probation`}
        {' · '}click a student for details
      </p>
      <ul className="handover-rows">
        {rows.map((s) => {
          const isOpen = open.has(s.studentId);
          return (
            <li key={s.studentId} className={`handover-row${isOpen ? ' is-open' : ''}`}>
              <button type="button" className="handover-row-head" aria-expanded={isOpen} onClick={() => toggle(s.studentId)}>
                <span className="handover-name">
                  <strong>{s.fullName}</strong>
                  <span className="text-footnote text-secondary tabular">
                    {s.studentId} · {s.major} {s.currentSemester}
                  </span>
                </span>
                <span className="handover-row-tags">
                  {s.waitingRequests.length > 0 && <Badge tone="accent">{s.waitingRequests.length} waiting</Badge>}
                  {s.academicStanding === 'probation' && <Badge tone="warning">Probation</Badge>}
                  <StatusBadge status={s.workflowStatus} />
                  <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} />
                </span>
              </button>
              {isOpen && (
                <dl className="handover-details">
                  <div>
                    <dt>Next step</dt>
                    <dd>{hasNextStep(s) ? s.blockingStep : 'Nothing to do'}</dd>
                  </div>
                  <div>
                    <dt>Waiting</dt>
                    <dd>{s.waitingRequests.length ? s.waitingRequests.map((r) => REQUESTS[r] ?? r).join(', ') : '—'}</dd>
                  </div>
                  <div>
                    <dt>Reasons</dt>
                    <dd>{s.advisingReasons.length ? s.advisingReasons.map((r) => REASONS[r] ?? r).join(', ') : '—'}</dd>
                  </div>
                  <div>
                    <dt>Allowed</dt>
                    <dd className="tabular">{s.allowedHours != null ? `${s.allowedHours} hours` : '—'}</dd>
                  </div>
                </dl>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// While the report loads: compact rows shaped like the real ones, so nothing jumps
export function HandoverReportSkeleton({ count = 2 }) {
  return (
    <div className="handover" aria-busy="true" aria-label="Loading the students' report">
      <Skeleton width="14rem" height="0.75rem" />
      <ul className="handover-rows">
        {Array.from({ length: Math.max(1, count) }, (_, i) => (
          <li key={i} className="handover-row">
            <span className="handover-row-head">
              <span className="handover-name">
                <Skeleton width="9rem" height="0.9375rem" />
                <Skeleton width="6rem" height="0.6875rem" />
              </span>
              <Skeleton width="5rem" height="1.25rem" radius="999px" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
