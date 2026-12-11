// A plan-recovery response (GET /api/plan-recovery/mine) for client tests: Omar failed CSEN 601 in
// Spring 2025/2026; it can go to Summer Round 1 2026/2027 (recommended, on time) or Winter
// 2027/2028 (one semester later). CSEN 701 runs this term, so "what if" can try it.
const option = (kind, season, academicYear, extra = {}) => ({
  kind,
  academicYear,
  season,
  name: `${season} ${academicYear}`,
  semester: 8,
  graduationSemester: 10,
  graduatesOnTime: true,
  bachelorEligible: true,
  pushedCourses: [],
  swappedElectives: [],
  warnings: [],
  recommended: false,
  extraHours: null,
  hints: [],
  ...extra,
});
export const SUMMER = option('summer', 'Summer Round 1', '2026/2027', { recommended: true });
export const NEXT = option('nextSemester', 'Winter', '2027/2028', { semester: 9, graduationSemester: 11, graduatesOnTime: false });

const term = (name, order, phase, courses, extra = {}) => ({ name, order, phase, semester: 7 + order, courses, ...extra });
const course = (courseCode, extra = {}) => ({ courseCode, courseName: `${courseCode} name`, creditHours: 4, courseType: 'core', ...extra });

export function recoveryWith(selected = SUMMER, extra = {}) {
  return {
    graduationPlanId: 'p',
    student: { studentId: '58-1001', fullName: 'Omar Khaled', major: 'CSEN', currentSemester: 7 },
    currentTerm: { academicYear: '2026/2027', season: 'Winter', name: 'Winter 2026/2027' },
    status: 'offTrack',
    issues: [
      {
        courseCode: 'CSEN 601',
        courseName: 'Compilers',
        reason: 'failed',
        grade: 'F',
        plannedTerm: { academicYear: '2025/2026', season: 'Spring' },
        neededBy: [],
        chosen: selected !== SUMMER,
        recommendation: 'Recommended: keeps your graduation on time',
        creditHours: 4,
        courseType: 'core',
        options: [SUMMER, NEXT],
        selected,
        hints: [],
      },
    ],
    original: {
      terms: [
        term('Spring 2025/2026', 0, 'ended', [course('CSEN 601', { outcome: 'failed' })]),
        term('Winter 2026/2027', 1, 'running', [course('CSEN 701', { outcome: 'inProgress' })]),
        term('Spring 2026/2027', 2, 'ahead', [course('BACH 800', { outcome: 'planned' })]),
      ],
      lastSemester: 10,
      graduatesOnTime: true,
    },
    projected: {
      terms: [
        term('Winter 2026/2027', 1, 'running', [course('CSEN 701')]),
        term('Spring 2026/2027', 2, 'ahead', [course('BACH 800')]),
        term(selected.name, 3, 'ahead', [course('CSEN 601', { change: 'retake' })]),
      ],
      lastSemester: selected.graduationSemester,
      graduatesOnTime: selected.graduatesOnTime,
      bachelor: null,
      warnings: [],
    },
    prerequisites: {},
    savedAt: null,
    acknowledgedAt: null,
    canChoose: true,
    canAcknowledge: false,
    ...extra,
  };
}
