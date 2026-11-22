// Req 54: a student's academic history. Where the student stands first (cumulative GPA on the GUC
// scale with its band and the probation line, credit hours as completed / this term / remaining,
// courses passed / to retake / remaining), then the record semester by semester: each semester shows
// its own GPA and opens to its courses and grades, this term on top and the courses still to take at
// the end. Shared by the student's own page and the staff's student details (same data, same look).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { Badge, DataTable, Icon, Notice, Panel, Skeleton } from '../../components/ui';
import { gpaText, standingLabel } from '../students/studentFormat.js';
import './academic.css';

// GUC (German) scale: 0.7 is the best grade, 5.0 the worst; a cumulative GPA of 3.70 or more is probation
const GPA_BEST = 0.7;
const GPA_WORST = 5.0;
const PROBATION_GPA = 3.7;

// The band a GPA falls in, with the badge tone that shows it
export function gpaBand(gpa) {
  if (typeof gpa !== 'number') return { label: 'No grades yet', tone: 'neutral' };
  if (gpa <= 1.3) return { label: 'Excellent', tone: 'success' };
  if (gpa <= 2.3) return { label: 'Very good', tone: 'success' };
  if (gpa <= 3.3) return { label: 'Good', tone: 'neutral' };
  if (gpa < PROBATION_GPA) return { label: 'Sufficient', tone: 'warning' };
  return { label: 'Probation range', tone: 'danger' };
}

// Where a GPA sits on the 0.7 (left) to 5.0 (right) scale, as a percentage
const scalePos = (gpa) => `${Math.min(100, Math.max(0, ((gpa - GPA_BEST) / (GPA_WORST - GPA_BEST)) * 100))}%`;

const sumHours = (rows = []) => rows.reduce((sum, r) => sum + (r.creditHours ?? 0), 0);
const termKey = (t) => `${t.academicYear}|${t.season}`;
const courseCell = (r) => (
  <span className="history-course">
    <strong className="tabular">{r.courseCode}</strong>
    <span>{r.courseName}</span>
  </span>
);

const TERM_COURSES = [
  { key: 'courseCode', header: 'Course', render: courseCell },
  { key: 'attempt', header: 'Exam', render: (r) => (r.attempt === 'Regular' ? 'Regular' : r.attempt) },
  { key: 'creditHours', header: 'Hours', align: 'end' },
  { key: 'grade', header: 'Grade', align: 'end', render: (r) => <Badge tone={r.passed ? 'success' : 'danger'}>{r.grade}</Badge> },
];
const CURRENT = [
  { key: 'courseCode', header: 'Course', render: courseCell },
  { key: 'creditHours', header: 'Hours', align: 'end' },
];
const REMAINING = [
  { key: 'courseCode', header: 'Course', render: courseCell },
  { key: 'prerequisites', header: 'Prerequisites', render: (r) => r.prerequisites.map((p) => p.courseCode).join(', ') || '—' },
  { key: 'offeringSeasons', header: 'Offered', render: (r) => (r.offeringSeasons?.length ? r.offeringSeasons.join(', ') : '—') },
  { key: 'creditHours', header: 'Hours', align: 'end' },
];

export function AcademicHistory({ studentId }) {
  const { data, error } = useLoad(() => (studentId ? api.get(`/academic-records/${studentId}/history`) : null), [studentId]);
  // Which semesters are open; null = the default (the newest finished semester)
  const [open, setOpen] = useState(null);

  if (error) return <Notice tone="danger">{error.message}</Notice>;
  if (!data) {
    return (
      <div className="history-cards">
        {[0, 1, 2].map((i) => (
          <div key={i} className="history-card">
            <Skeleton width="40%" />
            <Skeleton width="60%" height="2rem" />
          </div>
        ))}
      </div>
    );
  }

  const { student, currentCourses = [], remainingCourses = [], completedCourses = [], failedCourses = [], terms = [] } = data;
  const completedHours = student.completedHours ?? 0;
  const currentHours = sumHours(currentCourses);
  const remainingHours = sumHours(remainingCourses);
  const totalHours = completedHours + currentHours + remainingHours || 1;
  const pct = (h) => `${(h / totalHours) * 100}%`;
  const band = gpaBand(student.gpa);
  const hasGpa = typeof student.gpa === 'number';

  const openKeys = open ?? new Set(terms[0] ? [termKey(terms[0])] : []);
  const toggle = (key) =>
    setOpen(() => {
      const next = new Set(openKeys);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="stack">
      {/* Who the student is: Advisor, major and current semester (GPA and hours are in the cards below) */}
      <dl className="history-facts">
        <div>
          <dt>Advisor</dt>
          <dd>{student.assignedAdvisor?.fullName ?? 'Not assigned'}</dd>
        </div>
        <div>
          <dt>Major</dt>
          <dd>{student.major ?? '—'}</dd>
        </div>
        <div>
          <dt>Current semester</dt>
          <dd className="tabular">{student.currentSemester ?? '—'}</dd>
        </div>
        <div>
          <dt>GPA</dt>
          <dd className="tabular">{gpaText(student.gpa)}</dd>
        </div>
        <div>
          <dt>Completed hours</dt>
          <dd className="tabular">{completedHours}</dd>
        </div>
      </dl>

      {/* Where the student stands */}
      <div className="history-cards">
        <section className="history-card" aria-labelledby="history-gpa">
          <h3 id="history-gpa" className="history-card-label">
            Cumulative GPA
          </h3>
          <div className="history-gpa-row">
            <span className="history-card-value tabular">{gpaText(student.gpa)}</span>
            <Badge tone={band.tone}>{band.label}</Badge>
          </div>
          {hasGpa && (
            <div className="history-scale">
              <div
                className="history-scale-track"
                role="img"
                aria-label={`GPA ${gpaText(student.gpa)} on a scale from 0.7 (best) to 5.0 (worst); probation from 3.70`}
              >
                <span className="history-scale-good" style={{ width: scalePos(2.3) }} />
                <span
                  className="history-scale-middle"
                  style={{ left: scalePos(2.3), right: `calc(100% - ${scalePos(PROBATION_GPA)})` }}
                />
                <span className="history-scale-probation" style={{ left: scalePos(PROBATION_GPA) }} />
                <span className="history-scale-tick" style={{ left: scalePos(PROBATION_GPA) }} />
                <span className="history-scale-marker" style={{ left: scalePos(student.gpa) }} />
              </div>
              <div className="history-scale-labels">
                <span>0.7 best</span>
                <span className="history-scale-line" style={{ left: scalePos(PROBATION_GPA) }}>
                  3.70 probation
                </span>
                <span>5.0 worst</span>
              </div>
            </div>
          )}
          {student.academicStanding && (
            <p className="history-card-note">
              Standing: <strong>{standingLabel(student.academicStanding)}</strong>
            </p>
          )}
        </section>

        <section className="history-card" aria-labelledby="history-hours">
          <h3 id="history-hours" className="history-card-label">
            Credit hours
          </h3>
          <span className="history-card-value tabular">
            {completedHours} <span className="history-card-unit">completed</span>
          </span>
          <div
            className="history-bar"
            role="img"
            aria-label={`${completedHours} hours completed, ${currentHours} this term, ${remainingHours} remaining`}
          >
            <span className="history-bar-done" style={{ width: pct(completedHours) }} />
            <span className="history-bar-now" style={{ width: pct(currentHours) }} />
          </div>
          <ul className="history-legend">
            <li>
              <i className="history-dot history-dot-done" /> {completedHours} completed
            </li>
            <li>
              <i className="history-dot history-dot-now" /> {currentHours} this term
            </li>
            <li>
              <i className="history-dot" /> {remainingHours} remaining
            </li>
          </ul>
        </section>

        <section className="history-card" aria-labelledby="history-courses">
          <h3 id="history-courses" className="history-card-label">
            Courses
          </h3>
          <dl className="history-counts">
            <div>
              <dt>Passed</dt>
              <dd className="tabular">{completedCourses.length}</dd>
            </div>
            <div>
              <dt>To retake</dt>
              <dd className={`tabular${failedCourses.length ? ' history-count-fail' : ''}`}>{failedCourses.length}</dd>
            </div>
            <div>
              <dt>Remaining</dt>
              <dd className="tabular">{remainingCourses.length}</dd>
            </div>
          </dl>
        </section>
      </div>

      {/* The record, semester by semester (newest first) */}
      <Panel padded={false} title="By semester" description="Newest first. Open a semester to see its courses and grades.">
        <div className="history-terms">
          {currentCourses.length > 0 && (
            <TermRow
              id="current"
              open={openKeys.has('current')}
              onToggle={() => toggle('current')}
              title={`${currentCourses[0].season} ${currentCourses[0].academicYear}`}
              badge={<Badge tone="accent">In progress</Badge>}
              meta={`${currentCourses.length} course${currentCourses.length === 1 ? '' : 's'} · ${currentHours} h`}
            >
              <DataTable label="Courses this term" columns={CURRENT} rows={currentCourses} rowKey={(r) => r.courseCode} />
            </TermRow>
          )}

          {terms.map((t) => {
            const termBand = gpaBand(t.gpa);
            return (
              <TermRow
                key={termKey(t)}
                id={termKey(t)}
                open={openKeys.has(termKey(t))}
                onToggle={() => toggle(termKey(t))}
                title={`${t.season} ${t.academicYear}`}
                gpa={
                  <span className={`history-term-gpa tone-${termBand.tone}`} title={termBand.label}>
                    Semester GPA <strong className="tabular">{gpaText(t.gpa)}</strong>
                  </span>
                }
                meta={`${t.courses.length} course${t.courses.length === 1 ? '' : 's'} · ${t.creditHours} h`}
              >
                <DataTable label={`${t.season} ${t.academicYear} courses`} columns={TERM_COURSES} rows={t.courses} rowKey={(r) => `${r.courseCode}-${r.attempt}`} />
              </TermRow>
            );
          })}

          {terms.length === 0 && currentCourses.length === 0 && <p className="history-none">No graded courses yet.</p>}

          <TermRow
            id="remaining"
            open={openKeys.has('remaining')}
            onToggle={() => toggle('remaining')}
            title="Still to take"
            meta={`${remainingCourses.length} course${remainingCourses.length === 1 ? '' : 's'} · ${remainingHours} h`}
            muted
          >
            <DataTable
              label="Remaining courses"
              columns={REMAINING}
              rows={remainingCourses}
              rowKey={(r) => r.courseCode}
              empty={{ icon: 'check', title: 'Every course of the major is done.' }}
            />
          </TermRow>
        </div>
      </Panel>
    </div>
  );
}

// One semester: a full-width row that opens to its courses
function TermRow({ id, open, onToggle, title, badge, gpa, meta, muted = false, children }) {
  const panelId = `history-term-${id.replace(/[^a-zA-Z0-9]/g, '-')}`;
  return (
    <section className={`history-term${open ? ' is-open' : ''}${muted ? ' is-muted' : ''}`}>
      <button type="button" className="history-term-head" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
        <Icon name="chevron-right" size={16} className="history-term-chevron" />
        <span className="history-term-title">{title}</span>
        {badge}
        <span className="history-term-side">
          {gpa}
          <span className="history-term-meta">{meta}</span>
        </span>
      </button>
      {open && (
        <div id={panelId} className="history-term-body">
          {children}
        </div>
      )}
    </section>
  );
}
