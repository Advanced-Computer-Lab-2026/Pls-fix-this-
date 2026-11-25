// A course's details from the catalogue (Team 3's GET /courses), opened from a list of courses in
// the student's workspace (the eligible courses and the mandatory ones).
//   courseCode: the course; badges: badges for this student (progression, Mandatory, failed…)
// Laid out as: the tags on top, the hours as one strip of figures, then a label / value list.
import { useLoad } from '../../hooks/useLoad.js';
import { api } from '../../lib/api.js';
import { Badge, Dialog, Notice, Skeleton } from '../../components/ui';
import { typeLabel } from '../courses/courseFields.js';

// The list finds the course by code; its details (prerequisites with their names) come by id
async function loadCourse(courseCode) {
  const { courses } = await api.get('/courses', { search: courseCode });
  const match = (courses ?? []).find((c) => c.code === courseCode);
  if (!match) throw new Error(`${courseCode} isn't in the catalogue`);
  return (await api.get(`/courses/${match._id}`)).course;
}

const Chips = ({ items, empty = 'None' }) =>
  items.length ? (
    <span className="course-details-chips">
      {items.map((item) => (
        <span key={item} className="course-details-chip">
          {item}
        </span>
      ))}
    </span>
  ) : (
    <span className="text-secondary">{empty}</span>
  );

export function CourseDetailsDialog({ courseCode, badges = null, onClose }) {
  const { data: course, error } = useLoad(() => loadCourse(courseCode), [courseCode]);
  const hours = course
    ? [
        ['Credit hours', course.creditHours, true],
        ['Lecture', course.lectureHours],
        ['Tutorial', course.tutorialHours],
        ['Lab', course.labHours],
      ]
    : [];

  return (
    <Dialog open wide title={course ? `${course.code} · ${course.name}` : courseCode} onClose={onClose} cancelLabel="Close">
      {error ? (
        <Notice tone="danger">{error.message}</Notice>
      ) : !course ? (
        <div className="stack-sm">
          <Skeleton width="40%" />
          <Skeleton width="100%" height="4.5rem" />
          <Skeleton width="80%" />
        </div>
      ) : (
        <div className="course-details">
          <div className="inline course-details-tags">
            <Badge tone={course.courseType === 'core' ? 'accent' : 'neutral'}>{typeLabel(course.courseType)}</Badge>
            {badges}
          </div>

          <div className="course-details-hours" aria-label="Hours">
            {hours.map(([label, value, main]) => (
              <div key={label} className={`course-details-hour${main ? ' is-main' : ''}`}>
                <span className="course-details-hour-value tabular">{value}</span>
                <span className="course-details-hour-label">{main ? label : `${label} h/week`}</span>
              </div>
            ))}
          </div>

          <dl className="course-details-list">
            <div>
              <dt>Prerequisites</dt>
              <dd>
                <Chips items={(course.prerequisites ?? []).map((p) => (p.name ? `${p.code} ${p.name}` : p.code))} />
              </dd>
            </div>
            <div>
              <dt>Recommended for</dt>
              <dd>
                <Chips items={(course.recommendedFor ?? []).map((r) => (r.semester ? `${r.major} · semester ${r.semester}` : r.major))} empty="—" />
              </dd>
            </div>
            <div>
              <dt>Offered in</dt>
              <dd>
                <Chips items={course.offeringSeasons ?? []} empty="—" />
              </dd>
            </div>
            <div>
              <dt>Faculty</dt>
              <dd>{course.faculty ?? '—'}</dd>
            </div>
          </dl>
        </div>
      )}
    </Dialog>
  );
}
