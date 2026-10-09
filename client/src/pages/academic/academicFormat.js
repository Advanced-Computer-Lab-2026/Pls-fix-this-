// Display helpers for the academic record screens. Pure: API values in, text out.

export const gpaText = (gpa) => (typeof gpa === 'number' ? gpa.toFixed(2) : '—');

export const listText = (values) => (values?.length ? values.join(', ') : '—');

export const COURSE_TYPE_LABELS = { core: 'Core', elective: 'Elective', huma: 'Humanities' };
export const courseTypeLabel = (value) => COURSE_TYPE_LABELS[value] ?? value ?? '—';

// "transcript-58-1001-2023-2024.pdf": a file name cannot hold the "/" of 2023/2024
export const transcriptFileName = (studentId, year) => `transcript-${studentId}-${year.replace('/', '-')}.pdf`;
