// Req 32: the student's registered courses and their total credit hours, as the course cards of
// Lina's design: one card per department (with its picture), each course a pill that opens it.
// Hovering a card (or moving focus into it) tints it with the accent.
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { EmptyState, Notice, Panel, Skeleton } from '../../components/ui';
import { groupByDepartment } from './scheduleFormat.js';
import { departmentImage } from './departments.js';
import './myCourses.css';

function DepartmentCards({ courses }) {
  return (
    <div className="courses-columns" data-testid="my-courses">
      {groupByDepartment(courses).map((group, index) => (
        <section
          key={group.department}
          className={`courses-column${departmentImage(group.department) ? ' has-image' : ''}`}
          style={{
            '--column-delay': `${index * 90}ms`,
            ...(departmentImage(group.department) && { '--department-image': `url("${departmentImage(group.department)}")` }),
          }}
          aria-labelledby={`courses-dept-${group.department}`}
        >
          <header className="courses-column-head">
            <span className="courses-column-kicker">Department</span>
            <h2 id={`courses-dept-${group.department}`}>{group.department}</h2>
            <span className="courses-column-meta tabular">
              {group.courses.length} {group.courses.length === 1 ? 'course' : 'courses'} · {group.creditHours} credit hours
            </span>
          </header>
          <ul className="courses-column-list">
            {group.courses.map((course) => (
              <li key={course.code}>
                <Link to={`/schedule/courses/${encodeURIComponent(course.code)}`} className="courses-pill" data-testid={`my-courses-${course.code}`}>
                  <span className="courses-pill-name">{course.name}</span>
                  <span className="courses-pill-meta tabular">
                    {course.code} · {course.creditHours} credit hours
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function MyCoursesPage() {
  const { data, error, loading } = useLoad(() => api.get('/schedules/me/courses'), []);

  if (error?.status === 404) {
    return (
      <>
        <PageHeader title="My courses" />
        <Panel>
          <EmptyState icon="courses" title="No courses yet">
            Your courses show here once your schedule is ready.
          </EmptyState>
        </Panel>
      </>
    );
  }

  const courses = data?.courses ?? [];
  return (
    <>
      <PageHeader title="My courses" subtitle="Open a course to see where and when it meets." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {/* Req 32: the total credit hours, as a big figure so it stands out from the per-course hours */}
      {courses.length > 0 && (
        <Panel className="my-courses-summary">
          <div className="figures my-courses-totals">
            <div className="figure">
              <span className="figure-value">{data.totalCreditHours}</span>
              <span className="figure-label">Total credit hours</span>
            </div>
            <div className="figure">
              <span className="figure-value">{courses.length}</span>
              <span className="figure-label">{courses.length === 1 ? 'Course' : 'Courses'}</span>
            </div>
          </div>
        </Panel>
      )}
      {loading && !data && (
        <Panel>
          <div className="stack-sm">
            <Skeleton width="60%" />
            <Skeleton width="40%" />
          </div>
        </Panel>
      )}
      {data && courses.length === 0 && (
        <Panel>
          <EmptyState icon="courses" title="No courses in your schedule" />
        </Panel>
      )}
      {courses.length > 0 && <DepartmentCards courses={courses} />}
    </>
  );
}
