// What the course screens know about a course: allowed values, form values <-> API body, and how
// its lists are shown. Pure: no React.

export const MAJORS = ['CSEN', 'DMET'];
export const SEASONS = ['Winter', 'Spring', 'Summer'];
export const COURSE_TYPES = [
  { value: 'core', label: 'Core' },
  { value: 'elective', label: 'Elective' },
  { value: 'huma', label: 'Humanities' },
];
export const SEMESTERS = Array.from({ length: 10 }, (_, i) => i + 1);
export const HOURS = [
  ['lectureHours', 'Lecture'],
  ['tutorialHours', 'Tutorial'],
  ['labHours', 'Lab'],
];
export const FIELD_KEYS = [
  'code', 'name', 'lectureHours', 'tutorialHours', 'labHours', 'courseType', 'faculty',
  'recommendedFor', 'offeringSeasons', 'prerequisites',
];

export const typeLabel = (type) => COURSE_TYPES.find((t) => t.value === type)?.label ?? type;

// "CSEN semester 5, DMET semester 7"; a major without a fixed semester on its own
export const recommendedText = (list = []) =>
  list.map(({ major, semester }) => (semester ? `${major} · semester ${semester}` : major)).join(', ') || '—';

export const majorsText = (list = []) => list.map(({ major }) => major).join(', ') || '—';

// Credit hours are always lecture + tutorial + lab; the server calculates and stores them
export const creditHoursOf = ({ lectureHours, tutorialHours, labHours }) =>
  (Number(lectureHours) || 0) + (Number(tutorialHours) || 0) + (Number(labHours) || 0);

export const EMPTY_COURSE = {
  code: '',
  name: '',
  lectureHours: '0', // every hour starts at 0, so the Weekly hours step only ticks once hours are entered
  tutorialHours: '0',
  labHours: '0',
  courseType: 'core',
  faculty: 'MET',
  recommended: Object.fromEntries(MAJORS.map((m) => [m, { listed: false, semester: '' }])),
  seasons: Object.fromEntries(SEASONS.map((s) => [s, false])),
  prerequisites: [],
};

export function toFormValues(course) {
  const byMajor = new Map(course.recommendedFor.map((e) => [e.major, e]));
  return {
    code: course.code,
    name: course.name,
    lectureHours: String(course.lectureHours),
    tutorialHours: String(course.tutorialHours),
    labHours: String(course.labHours),
    courseType: course.courseType,
    faculty: course.faculty,
    recommended: Object.fromEntries(
      MAJORS.map((m) => [m, { listed: byMajor.has(m), semester: String(byMajor.get(m)?.semester ?? '') }])
    ),
    seasons: Object.fromEntries(SEASONS.map((s) => [s, course.offeringSeasons.includes(s)])),
    prerequisites: course.prerequisites.map((p) => p.code),
  };
}

// A course code as the server stores it (the same rule as its validation): any case and spacing in,
// "CSEN 102" out; a 5th letter is the variant and stays lowercase ("chemp102" -> "CHEMp 102", and
// "David 900" -> "DAVId 900"). A code in the wrong format is left as typed (the server reports it).
export function normalizeCode(code) {
  const parts = String(code ?? '').trim().replace(/\s+/g, '').match(/^([A-Za-z]{2,5})(\d{3,4})$/);
  if (!parts) return String(code ?? '').trim();
  const [, letters, number] = parts;
  const dept = letters.length === 5 ? letters.slice(0, 4).toUpperCase() + letters[4].toLowerCase() : letters.toUpperCase();
  return `${dept} ${number}`;
}

export function toBody(values) {
  return {
    code: normalizeCode(values.code),
    name: values.name.trim(),
    lectureHours: Number(values.lectureHours),
    tutorialHours: Number(values.tutorialHours),
    labHours: Number(values.labHours),
    courseType: values.courseType,
    faculty: values.faculty.trim(),
    recommendedFor: MAJORS.filter((m) => values.recommended[m].listed).map((m) => {
      const { semester } = values.recommended[m];
      return semester ? { major: m, semester: Number(semester) } : { major: m };
    }),
    offeringSeasons: SEASONS.filter((s) => values.seasons[s]),
    prerequisites: values.prerequisites,
  };
}

export function changedBody(values, original) {
  const next = toBody(values);
  const before = toBody(original);
  return Object.fromEntries(
    Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(before[k])).map((k) => [k, next[k]])
  );
}
