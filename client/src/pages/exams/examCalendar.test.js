import { describe, expect, it } from 'vitest';
import { backToBackOrder, calendarExams, calendarHours, calendarWeeks, clashMarks, dayIndex, groupClashes, layoutCalendar, layoutSchedule, rangeLabel, scheduleWeeks, timetableWeeks, weekStart } from './examCalendar.js';

const exam = (id, courseCode, startTime, date = '2027-01-11', durationMinutes = 180) => ({ id, kind: 'final', courseCode, courseName: courseCode, date, startTime, durationMinutes });
const clash = (changes = {}) => ({
  id: 'c1', kind: 'final', status: 'Open', deadline: '2027-01-08', choice: null, decision: null,
  exams: [exam('a', 'CSEN 501', '09:00'), exam('b', 'CSEN 403', '11:00')], ...changes,
});
const rows = [exam('p', 'MATH 301', '09:00', '2027-01-09'), ...clash().exams].map((e) => ({ ...e, endTime: '12:00', arrangement: null }));
const makeup = {
  id: 'a', valid: true, backToBack: null, totalMinutes: null,
  moved: [{ courseCode: 'CSEN 501', kind: 'makeup', date: '2027-02-07', startTime: '13:00', durationMinutes: 180 }],
};
const together = { id: 'back-to-back', valid: true, backToBack: ['CSEN 501', 'CSEN 403'], totalMinutes: 360, moved: [] };
const find = (list, id) => list.find((e) => e.id === id);

describe('days', () => {
  it('starts a week on Saturday', () => {
    expect(weekStart('2027-01-11')).toBe('2027-01-09');
    expect(weekStart('2027-01-09')).toBe('2027-01-09');
    expect(dayIndex('2027-01-15')).toBe(6);
  });

  it('writes a range inside one month or over two', () => {
    expect(rangeLabel('2027-01-09', '2027-01-15')).toBe('9 – 15 January');
    expect(rangeLabel('2027-01-30', '2027-02-05')).toBe('30 January – 5 February');
  });
});

describe('where the exams are', () => {
  it('keeps a clash at its scheduled times and marks the shared hour', () => {
    const exams = calendarExams({ rows, cases: [clash()] });
    expect(find(exams, 'a')).toMatchObject({ date: '2027-01-11', start: 540, end: 720, tone: 'first' });
    expect(find(exams, 'p').tone).toBe('plain');
    expect(clashMarks({ cases: [clash()] })).toEqual([{ caseId: 'c1', date: '2027-01-11', start: 660, end: 720, examIds: ['a', 'b'], on: true }]);
  });

  it('moves an exam while a way is tried, and leaves the other', () => {
    const trying = { caseId: 'c1', plan: makeup };
    const exams = calendarExams({ rows, cases: [clash()], trying });
    expect(find(exams, 'a')).toMatchObject({ date: '2027-02-07', start: 780, end: 960, tone: 'moved' });
    expect(find(exams, 'b')).toMatchObject({ date: '2027-01-11', start: 660 });
    expect(clashMarks({ cases: [clash()], trying })[0].on).toBe(false);
  });

  it('puts back-to-back exams one after the other, in the order the coordinator gave', () => {
    const tried = calendarExams({ rows, cases: [clash()], trying: { caseId: 'c1', plan: together } });
    expect([find(tried, 'a').start, find(tried, 'b').start]).toEqual([540, 720]);

    const approved = clash({ status: 'Arranged', choice: together, decision: { hall: 'H1', firstCourseCode: 'CSEN 403' } });
    const exams = calendarExams({ rows, cases: [approved] });
    expect([find(exams, 'b').start, find(exams, 'a').start]).toEqual([540, 720]);
    expect(backToBackOrder(approved, 'CSEN 403').map((e) => e.start)).toEqual(['09:00', '12:00']);
  });

  it('gives an alternate midterm its day but no time', () => {
    const plan = { ...makeup, moved: [{ courseCode: 'CSEN 501', kind: 'alternate_midterm', date: '2027-01-20', startTime: null }] };
    const exams = calendarExams({ rows, cases: [clash()], trying: { caseId: 'c1', plan } });
    expect(find(exams, 'a')).toMatchObject({ date: '2027-01-20', start: null, end: null });
  });

  it('forgets a clash that the schedule solved', () => {
    const cases = [clash({ status: 'Resolved' })];
    expect(clashMarks({ cases })).toEqual([]);
    expect(find(calendarExams({ rows, cases }), 'a').tone).toBe('plain');
  });
});

describe('the weeks shown', () => {
  it('runs from the last day to choose to the last exam, then the make-up week', () => {
    const weeks = calendarWeeks({ kind: 'final', rows, cases: [clash()], plans: [makeup, together] });
    expect(weeks.map((w) => [w.start, w.heading])).toEqual([
      ['2027-01-02', null],
      ['2027-01-09', null],
      ['2027-02-06', 'Make-up week, 6 – 12 February'],
    ]);
  });

  it('does not add a week for a way that is not possible', () => {
    expect(calendarWeeks({ kind: 'final', rows, cases: [clash()], plans: [{ ...makeup, valid: false }] })).toHaveLength(2);
  });
});

describe('the weeks of the whole timetable', () => {
  it('shows the midterms, the finals and the make-up each under a heading, without the weeks between', () => {
    const midterm = { ...rows[0], id: 'm', kind: 'midterm', date: '2026-12-21' };
    const arranged = clash({ status: 'Arranged', choice: makeup });
    const weeks = timetableWeeks(calendarExams({ rows: [midterm, ...rows], cases: [arranged] }));
    expect(weeks.map((w) => [w.start, w.heading])).toEqual([
      ['2026-12-19', 'Midterms, 19 – 25 December'],
      ['2027-01-09', 'Finals, 9 – 15 January'],
      ['2027-02-06', 'Make-up finals, 6 – 12 February'],
    ]);
  });
});

describe('the drawing', () => {
  const draw = (cases, options = {}) => {
    const plans = [makeup, together];
    const exams = calendarExams({ rows, cases });
    return layoutCalendar({ weeks: calendarWeeks({ kind: 'final', rows, cases, plans }), exams, marks: clashMarks({ cases }), hours: calendarHours(exams, cases, plans), ...options });
  };

  it('stacks the exams of a closed week with the clash between them', () => {
    const layout = draw([clash()]);
    const [a, b] = [find(layout.bars, 'a'), find(layout.bars, 'b')];
    expect(b.top).toBeGreaterThan(a.top + a.height);
    expect(layout.bands[0].top).toBeGreaterThan(a.top);
    expect([a.width, b.width]).toEqual([1, 1]);
  });

  it('puts clashing exams side by side at their hours in an open week', () => {
    const layout = draw([clash()], { openWeek: '2027-01-09' });
    const [a, b] = [find(layout.bars, 'a'), find(layout.bars, 'b')];
    expect([a.width, b.width]).toEqual([0.5, 0.5]);
    expect(b.top - a.top).toBe(88); // two hours later
    expect(layout.bands[0].top).toBe(b.top); // the shared hour starts with the second exam
    expect(b.pad).toBeGreaterThan(44); // its name is written below the mark
  });

  it('keeps both names readable when the exams are at exactly the same time', () => {
    const same = clash({ exams: [exam('a', 'CSEN 501', '09:00', '2027-01-11', 120), exam('b', 'CSEN 403', '09:00', '2027-01-11', 120)] });
    const layout = draw([same], { openWeek: '2027-01-09' });
    expect(layout.bands[0].top).toBeGreaterThanOrEqual(find(layout.bars, 'a').top + 42);
    expect(layout.bands[0].height).toBeGreaterThanOrEqual(20);
  });

  it('folds the other weeks away in the weekly view', () => {
    const layout = draw([clash()], { view: 'week', openWeek: '2027-01-09' });
    expect(layout.rows.map((r) => r.height > 0)).toEqual([false, true, false]);
    expect(layout.height).toBe(layout.rows[1].height);
  });
});

describe('the staff calendar', () => {
  const item = (id, date, start = 540, end = 660) => ({ id, label: id, date, start, end });
  const items = [...['a', 'b', 'c', 'd', 'e'].map((id) => item(id, '2026-12-21')), item('f', '2026-12-21', 780, 900)];
  const hours = { from: 9, to: 15 };

  it('shows empty weeks between exams, but leaves a long empty stretch out', () => {
    const weeks = (...days) => scheduleWeeks(days.map((d, i) => item(String(i), d))).map((w) => w.start);
    expect(weeks('2026-12-21', '2027-01-04')).toEqual(['2026-12-19', '2026-12-26', '2027-01-02']);
    expect(weeks('2026-12-21', '2027-02-08')).toEqual(['2026-12-19', '2027-02-06']);
  });

  it('puts the exams of one time in one block, two beside each other', () => {
    const { slots, chips } = layoutSchedule({ weeks: scheduleWeeks(items), items, hours });
    expect(slots.map((s) => s.id)).toEqual(['2026-12-21-540-660', '2026-12-21-780-900']);
    expect(find(chips, 'a').top).toBe(find(chips, 'b').top);
    expect(find(chips, 'c').top).toBeGreaterThan(find(chips, 'a').top);
    expect(slots[1].top).toBeGreaterThan(slots[0].top + slots[0].height);
  });

  it('keeps every chip inside its block when the week is open at its hours', () => {
    const { slots, chips } = layoutSchedule({ weeks: scheduleWeeks(items), items, hours, openWeek: '2026-12-19' });
    const last = find(chips, 'e');
    expect(last.top + last.height).toBeLessThanOrEqual(slots[0].top + slots[0].height);
    expect(slots[1].top).toBeGreaterThanOrEqual(slots[0].top + slots[0].height);
  });

  it('makes one thing of the same clash of several students', () => {
    const groups = groupClashes([clash(), clash({ id: 'c2' }), clash({ id: 'c3', status: 'Arranged' })], (c) => c.status);
    expect(groups.map((g) => [g.label, g.people.length, g.state])).toEqual([['CSEN 403 + CSEN 501', 2, 'Open'], ['CSEN 403 + CSEN 501', 1, 'Arranged']]);
    expect([groups[0].start, groups[0].end]).toEqual([540, 840]);
  });
});
