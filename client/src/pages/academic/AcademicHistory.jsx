// Req 54: a student's academic history: GPA and hours, then completed, current and remaining
// courses. Shared by the student's own page and the staff's student details (same data, same look).
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { Badge, DataTable, Notice, Panel, Skeleton, Tabs } from '../../components/ui';
import { useQueryState } from '../../hooks/useQueryState.js';
import { gpaText } from '../students/studentFormat.js';

const gradeTone = (row) => (row.passed ? 'success' : 'danger');

const COMPLETED = [
  { key: 'courseCode', header: 'Code', render: (r) => <strong className="tabular">{r.courseCode}</strong> },
  { key: 'courseName', header: 'Course' },
  { key: 'when', header: 'Taken', render: (r) => `${r.season}${r.attempt !== 'Regular' ? ` · ${r.attempt}` : ''}` },
  { key: 'creditHours', header: 'Hours', align: 'end' },
  { key: 'grade', header: 'Grade', align: 'end', render: (r) => <Badge tone={gradeTone(r)}>{r.grade}</Badge> },
];
const CURRENT = [
  { key: 'courseCode', header: 'Code', render: (r) => <strong className="tabular">{r.courseCode}</strong> },
  { key: 'courseName', header: 'Course' },
  { key: 'creditHours', header: 'Hours', align: 'end' },
];
const REMAINING = [
  { key: 'courseCode', header: 'Code', render: (r) => <strong className="tabular">{r.courseCode}</strong> },
  { key: 'courseName', header: 'Course' },
  { key: 'recommendedSemester', header: 'Semester', render: (r) => r.recommendedSemester ?? '—' },
  { key: 'prerequisites', header: 'Needs', render: (r) => r.prerequisites.map((p) => p.courseCode).join(', ') || '—' },
  { key: 'creditHours', header: 'Hours', align: 'end' },
];

export function AcademicHistory({ studentId }) {
  const { data, error } = useLoad(() => (studentId ? api.get(`/academic-records/${studentId}/history`) : null), [studentId]);
  // The open list lives in the URL (?courses=), so each one is a page of its own: it can be
  // reloaded, linked to and left with Back. Its own key, because this also sits inside the
  // student workspace, whose tabs use ?tab=
  const [query, setQuery] = useQueryState();
  const tab = ['current', 'remaining'].includes(query.courses) ? query.courses : 'completed';
  const setTab = (next) => setQuery({ courses: next === 'completed' ? '' : next });

  if (error) return <Notice tone="danger">{error.message}</Notice>;

  const lists = {
    completed: { rows: data?.completedCourses, columns: COMPLETED, empty: 'No completed courses yet.' },
    current: { rows: data?.currentCourses, columns: CURRENT, empty: 'No courses this term.' },
    remaining: { rows: data?.remainingCourses, columns: REMAINING, empty: 'Every course of the major is done.' },
  };
  const list = lists[tab];

  return (
    <div className="stack">
      <Panel>
        {!data ? (
          <Skeleton width="50%" height="2.5rem" />
        ) : (
          <div className="figures">
            <div className="figure">
              <span className="figure-value">{gpaText(data.student.gpa)}</span>
              <span className="figure-label">Cumulative GPA (0.7 best, 5.0 worst)</span>
            </div>
            <div className="figure">
              <span className="figure-value">{data.student.completedHours}</span>
              <span className="figure-label">Completed credit hours</span>
            </div>
            <div className="figure">
              <span className="figure-value">{data.completedCourses.length}</span>
              <span className="figure-label">Courses passed</span>
            </div>
            <div className="figure">
              <span className="figure-value">{data.remainingCourses.length}</span>
              <span className="figure-label">Courses remaining</span>
            </div>
          </div>
        )}
      </Panel>
      <Panel padded={false}>
        <div className="schedule-tabs">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'completed', label: 'Completed', count: data?.completedCourses.length },
              { id: 'current', label: 'This term', count: data?.currentCourses.length },
              { id: 'remaining', label: 'Remaining', count: data?.remainingCourses.length },
            ]}
          />
        </div>
        <DataTable
          label={`${tab} courses`}
          columns={list.columns}
          rows={list.rows ?? []}
          rowKey={(r) => `${r.courseCode}-${r.season ?? ''}-${r.attempt ?? ''}`}
          loading={!data}
          empty={{ icon: 'courses', title: list.empty }}
        />
      </Panel>
    </div>
  );
}
