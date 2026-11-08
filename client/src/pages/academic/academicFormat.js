// Display helpers for the academic record screens. Pure: API values in, text out.

export const gpaText = (gpa) => (typeof gpa === 'number' ? gpa.toFixed(2) : '—');

export const listText = (values) => (values?.length ? values.join(', ') : '—');

export const COURSE_TYPE_LABELS = { core: 'Core', elective: 'Elective', huma: 'Humanities' };
export const courseTypeLabel = (value) => COURSE_TYPE_LABELS[value] ?? value ?? '—';

// The colour of a grade pill, from its points on the German scale (0.7 best, 5.0 fail):
// 'top' up to 1.3 (the A grades), 'good' up to 2.3, 'pass' up to 4.0, 'fail' above, 'none' without points
export function gradeTone(points) {
  if (typeof points !== 'number') return 'none';
  if (points <= 1.3) return 'top';
  if (points <= 2.3) return 'good';
  if (points <= 4.0) return 'pass';
  return 'fail';
}

// How far through the major the student is, by number of courses, for the progress bar:
//   → { completed: 24, current: 5, remaining: 11, total: 40 }
export function historyProgress(history) {
  const completed = history?.completedCourses?.length ?? 0;
  const current = history?.currentCourses?.length ?? 0;
  const remaining = history?.remainingCourses?.length ?? 0;
  return { completed, current, remaining, total: completed + current + remaining };
}

// "transcript-58-1001-2023-2024.pdf": a file name cannot hold the "/" of 2023/2024
export const transcriptFileName = (studentId, year) => `transcript-${studentId}-${year.replace('/', '-')}.pdf`;
