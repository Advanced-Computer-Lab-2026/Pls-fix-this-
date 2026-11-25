// Req 80: what stands between the draft and "Ready for Student Review" (Team 3's validation plus the
// course list and hours). Issues are grouped by kind, blocking first, each group collapsible with one
// open at a time, so a long list stays readable. A course's issue names the course once, as a tag.
import { useEffect, useId, useState } from 'react';
import { Badge, Button, Icon, Panel, Skeleton } from '../../components/ui';
import './advising.css';

// The kinds of issue, in the order they're worth fixing
const KINDS = [
  { key: 'schedule', label: 'Empty schedule', types: ['emptySchedule'] },
  { key: 'hours', label: 'Credit hours', types: ['creditHours'] },
  { key: 'mandatory', label: 'Mandatory courses missing', types: ['missingMandatory'] },
  { key: 'slots', label: 'Slots to assign', types: ['missingSlot'] },
  { key: 'unlisted', label: 'Slots without a course', types: ['notInCourseList'] },
  { key: 'clash', label: 'Time clashes', types: ['clash'] },
  { key: 'capacity', label: 'Over capacity', types: ['overCapacity'] },
  { key: 'duplicate', label: 'Duplicate groups', types: ['duplicateGroup'] },
  { key: 'prerequisite', label: 'Prerequisites not met', types: ['prerequisite'] },
  { key: 'offering', label: 'Unpublished offerings', types: ['unpublishedOffering'] },
  { key: 'lecture', label: 'Groups from another lecture', types: ['lectureGroupMismatch'] },
];
// Issues fixed by picking other slots (a full slot is fixed by moving to one with seats)
const FIXABLE = ['missingSlot', 'duplicateGroup', 'clash', 'overCapacity', 'lectureGroupMismatch'];

// "CSEN 701 has no Lab assigned" -> "has no Lab assigned" (the code is shown as a tag)
const withoutCode = (message, code) => (code && message.startsWith(`${code} `) ? message.slice(code.length + 1) : message);
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Team 3's validation and Team 4's course-list check both report a course with slots but not in the
// list; such a course is shown once (the first, fuller message). Identical messages are shown once.
function dedupe(issues) {
  const seen = new Set();
  return issues.filter((i) => {
    const key = i.type === 'notInCourseList' ? `${i.type}|${i.courseCode}` : `${i.type}|${i.courseCode}|${i.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// One row per course (its messages under each other); issues without a course are rows of their own
function rowsOf(issues) {
  const rows = [];
  for (const issue of issues) {
    const row = issue.courseCode && rows.find((r) => r.courseCode === issue.courseCode);
    if (row) row.issues.push(issue);
    else rows.push({ courseCode: issue.courseCode, issues: [issue] });
  }
  return rows;
}

function groupIssues(issues, severity) {
  const ofSeverity = issues.filter((i) => i.severity === severity);
  const groups = KINDS.map((kind) => ({ ...kind, issues: ofSeverity.filter((i) => kind.types.includes(i.type)) }));
  const known = new Set(KINDS.flatMap((k) => k.types));
  groups.push({ key: 'other', label: 'Other', issues: ofSeverity.filter((i) => !known.has(i.type)) });
  return groups.filter((g) => g.issues.length).map((g) => ({ ...g, key: `${severity}-${g.key}`, severity, rows: rowsOf(g.issues) }));
}

// readiness: GET .../readiness (null while loading); courses: the draft's course codes;
// onAssign(code): opens a course's slots, offered on slot issues while the draft can change
export function ReadyCheck({ readiness, courseCodes, editable, onAssign }) {
  const issues = dedupe([...(readiness?.blocking ?? []), ...(readiness?.warnings ?? [])]);
  const groups = [...groupIssues(issues, 'blocking'), ...groupIssues(issues, 'warning')];
  const count = (severity) => groups.filter((g) => g.severity === severity).reduce((n, g) => n + g.rows.length, 0);
  const blockingCount = count('blocking');
  const warningCount = count('warning');
  const firstKey = groups[0]?.key ?? null;
  const [openKey, setOpenKey] = useState(firstKey);
  // when the list changes and the open group is gone, open the first one again
  const keys = groups.map((g) => g.key).join('|');
  useEffect(() => {
    setOpenKey((current) => (current && keys.split('|').includes(current) ? current : firstKey));
  }, [keys, firstKey]);

  const status = !readiness
    ? null
    : blockingCount
      ? { tone: 'danger', label: `${blockingCount} to fix` }
      : { tone: 'success', label: warningCount ? 'Ready, with notes' : 'Ready' };

  return (
    <Panel
      padded={false}
      title="Ready for student review?"
      description={
        !readiness
          ? 'Checking the schedule…'
          : blockingCount
            ? 'Fix these before marking the schedule ready for the student.'
            : 'Nothing blocks marking the schedule ready for the student.'
      }
      actions={status && <Badge tone={status.tone}>{status.label}</Badge>}
    >
      {!readiness ? (
        <div className="ready-empty">
          <Skeleton width="70%" />
        </div>
      ) : issues.length === 0 ? (
        <p className="ready-empty ready-clear text-callout">
          <Icon name="check" size={16} strokeWidth={2.5} /> Every check passed.{editable ? ' Use Ready for review at the top.' : ''}
        </p>
      ) : (
        <div className="ready-groups">
          {groups.map((g, i) => (
            <ReadyGroup
              key={g.key}
              group={g}
              firstWarning={g.severity === 'warning' && groups[i - 1]?.severity !== 'warning'}
              open={openKey === g.key}
              onToggle={() => setOpenKey((k) => (k === g.key ? null : g.key))}
              canAssign={(issue) => editable && issue.courseCode && courseCodes.includes(issue.courseCode) && FIXABLE.includes(issue.type)}
              onAssign={onAssign}
            />
          ))}
        </div>
      )}
    </Panel>
  );
}

function ReadyGroup({ group, firstWarning, open, onToggle, canAssign, onAssign }) {
  const bodyId = useId();
  const blocking = group.severity === 'blocking';
  // Several courses with the very same problem: the sentence once, then the courses
  const texts = group.rows.map((r) => (r.courseCode && r.issues.length === 1 ? capitalize(withoutCode(r.issues[0].message, r.courseCode)) : null));
  const shared = group.rows.length > 1 && texts[0] && texts.every((t) => t === texts[0]) ? texts[0] : null;
  return (
    <section className={`ready-group is-${group.severity}`}>
      {firstWarning && <p className="ready-section-label">Worth checking (doesn’t block)</p>}
      <button type="button" className="ready-group-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="ready-group-icon" aria-hidden="true">
          <Icon name={blocking ? 'alert' : 'info'} size={14} strokeWidth={2.25} />
        </span>
        <span className="ready-group-label">{group.label}</span>
        <span className="ready-group-count tabular">{group.rows.length}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
      </button>
      {open && shared != null && (
        <div id={bodyId} className="ready-items">
          <span className="ready-item-text">{shared}</span>
          <span className="course-chips">
            {group.rows.map((row) => (
              <span key={row.courseCode} className="course-chip-action">
                <span className="course-chip tabular">{row.courseCode}</span>
                {row.issues.some(canAssign) && (
                  <Button size="sm" variant="plain" onClick={() => onAssign(row.courseCode)}>
                    Assign
                  </Button>
                )}
              </span>
            ))}
          </span>
        </div>
      )}
      {open && shared == null && (
        <ul id={bodyId} className="ready-items">
          {group.rows.map((row, i) => (
            <li key={row.courseCode ?? `row-${i}`} className="ready-item">
              {row.courseCode && <span className="course-chip tabular">{row.courseCode}</span>}
              <span className="ready-item-text">
                {row.issues.map((issue, j) => (
                  <span key={j}>{capitalize(withoutCode(issue.message, issue.courseCode))}</span>
                ))}
              </span>
              {row.issues.some(canAssign) && (
                <Button size="sm" variant="plain" onClick={() => onAssign(row.courseCode)}>
                  Assign
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
