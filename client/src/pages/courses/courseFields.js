// What the course screens know about a course: the allowed values, how a stored course becomes
// form values and back, and how its lists are shown. Pure data and helpers, no React.

export const MAJORS = ['CSEN', 'DMET'];
export const SEASONS = ['Winter', 'Spring', 'Summer'];
export const COURSE_TYPES = [
  { value: 'core', label: 'Core' },
  { value: 'elective', label: 'Elective' },
  { value: 'huma', label: 'Humanities' },
];
export const SEMESTERS = Array.from({ length: 10 }, (_, index) => index + 1);

export const typeLabel = (courseType) => COURSE_TYPES.find((type) => type.value === courseType)?.label ?? courseType;

// "CSEN semester 5, DMET semester 7"; a major without a fixed semester is shown on its own
export const recommendedText = (recommendedFor = []) =>
  recommendedFor.map(({ major, semester }) => (semester ? `${major} semester ${semester}` : major)).join(', ') || '—';

export const majorsText = (recommendedFor = []) => recommendedFor.map(({ major }) => major).join(', ') || '—';

// Credit hours are always lecture + tutorial + lab hours; the server calculates and stores them
export const creditHoursOf = ({ lectureHours, tutorialHours, labHours }) =>
  (Number(lectureHours) || 0) + (Number(tutorialHours) || 0) + (Number(labHours) || 0);

export const EMPTY_COURSE = {
  code: '',
  name: '',
  lectureHours: '2',
  tutorialHours: '0',
  labHours: '0',
  courseType: 'core',
  faculty: 'MET',
  // One entry per major: listed or not, and its semester ('' = no fixed semester)
  recommended: Object.fromEntries(MAJORS.map((major) => [major, { listed: false, semester: '' }])),
  seasons: Object.fromEntries(SEASONS.map((season) => [season, false])),
  prerequisites: [], // course codes
};

// A stored course as form values
export function toFormValues(course) {
  const byMajor = new Map(course.recommendedFor.map((entry) => [entry.major, entry]));
  return {
    code: course.code,
    name: course.name,
    lectureHours: String(course.lectureHours),
    tutorialHours: String(course.tutorialHours),
    labHours: String(course.labHours),
    courseType: course.courseType,
    faculty: course.faculty,
    recommended: Object.fromEntries(
      MAJORS.map((major) => [major, { listed: byMajor.has(major), semester: String(byMajor.get(major)?.semester ?? '') }])
    ),
    seasons: Object.fromEntries(SEASONS.map((season) => [season, course.offeringSeasons.includes(season)])),
    prerequisites: course.prerequisites.map((prerequisite) => prerequisite.code),
  };
}

// Form values as the body the API takes
export function toBody(values) {
  return {
    code: values.code.trim(),
    name: values.name.trim(),
    lectureHours: Number(values.lectureHours),
    tutorialHours: Number(values.tutorialHours),
    labHours: Number(values.labHours),
    courseType: values.courseType,
    faculty: values.faculty.trim(),
    recommendedFor: MAJORS.filter((major) => values.recommended[major].listed).map((major) => {
      const { semester } = values.recommended[major];
      return semester ? { major, semester: Number(semester) } : { major };
    }),
    offeringSeasons: SEASONS.filter((season) => values.seasons[season]),
    prerequisites: values.prerequisites,
  };
}

// Only the fields whose value differs from the stored course, for PATCH
export function changedBody(values, original) {
  const next = toBody(values);
  const before = toBody(original);
  return Object.fromEntries(Object.keys(next).filter((key) => JSON.stringify(next[key]) !== JSON.stringify(before[key])).map((key) => [key, next[key]]));
}

// The fields a server message names in quotes ("code" must look like "CSEN 102"), so the form can
// mark them. The message itself is always shown in full above the form.
export function fieldsNamedIn(message) {
  const known = ['code', 'name', 'lectureHours', 'tutorialHours', 'labHours', 'courseType', 'faculty', 'recommendedFor', 'offeringSeasons', 'prerequisites'];
  return known.filter((key) => String(message).includes(`"${key}`));
}
