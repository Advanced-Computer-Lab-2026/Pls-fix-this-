// API tests for exam schedules and exam clashes: staff enter and publish midterms, finals and make-ups,
// see the clash report and swap exams only when no major or student gets a new clash; publishing
// opens a case for each advising student with a clash; the student chooses back-to-back (advisors
// have no part) (approved by the coordinator) or the alternative (arranged at once). Run against Timeplex_test.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend, outbox, emailsTo } from './helpers/emailFixtures.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import ClashCase from '../src/modules/exams/clash-cases.model.js';
import { runClashReminders } from '../src/modules/exams/exams.service.js';
import { addDays } from '../src/modules/exams/exams.rules.js';
import { cairoCalendarDate } from '../src/core/utils/cairoDate.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/exams';
const DAY = 24 * 60 * 60 * 1000;

const users = {};
const tokens = {};
const courses = {};
const exams = {};
let term;
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

// Midterms in 3 weeks, finals in 6, make-ups in 9 (so every choice is still open)
const today = cairoCalendarDate(new Date());
const M1 = addDays(today, 21);
const M2 = addDays(today, 22);
const F1 = addDays(today, 42);
const F2 = addDays(today, 43);
const MK = addDays(today, 63);
const F3 = addDays(today, 44);

const addExam = (kind, code, date, startTime, extra = {}) =>
  api().post(URL).set(as('admin')).send({ termId: String(term._id), kind, courseCode: code, date, startTime, ...extra });

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  const now = Date.now();
  term = await AcademicTerm.create({
    academicYear: '2026/2027', season: 'Winter',
    startDate: new Date(now - 60 * DAY), endDate: new Date(now + 120 * DAY),
    teachingStartDate: new Date(now - 50 * DAY), teachingEndDate: new Date(now + 40 * DAY),
    registrationStartDate: new Date(now - 70 * DAY), registrationEndDate: new Date(now - 65 * DAY),
    advisingDeadline: new Date(now - 64 * DAY), swapDeadline: new Date(now - 64 * DAY),
  });
  users.admin = await createUser('administrator');
  users.coordinator = await createUser('coordinator');
  users.advisor = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  users.otherAdvisor = await createUser('advisor', { inAdvisingSystem: true });

  // CSEN 301 is common to CSEN and DMET semester 3; CSEN 401 needs CSEN 301
  const courseDefs = [
    ['MATH 103', [{ major: 'CSEN', semester: 1 }]],
    ['CSEN 102', [{ major: 'CSEN', semester: 1 }]],
    ['CSEN 301', [{ major: 'CSEN', semester: 3 }, { major: 'DMET', semester: 3 }]],
    ['PHYS 301', [{ major: 'CSEN', semester: 3 }]],
    ['CSEN 501', [{ major: 'CSEN', semester: 5 }]],
    ['NOTO 999', [{ major: 'CSEN', semester: 9 }]], // not offered this term
  ];
  for (const [code, recommendedFor] of courseDefs) {
    courses[code] = await Course.create({
      code, name: `${code} course`, major: recommendedFor[0].major, recommendedFor, lectureHours: 2, tutorialHours: 2, labHours: 0,
      creditHours: 4, courseType: 'core', faculty: 'MET', offeringSeasons: ['Winter'],
    });
  }
  await Course.create({
    code: 'CSEN 401', name: 'Next course', major: 'CSEN', recommendedFor: [{ major: 'CSEN', semester: 4 }], lectureHours: 2, tutorialHours: 2, labHours: 0,
    creditHours: 4, courseType: 'core', faculty: 'MET', offeringSeasons: ['Spring'], prerequisites: [courses['CSEN 301']._id],
  });
  const slots = {};
  let hour = 8;
  for (const code of ['MATH 103', 'CSEN 102', 'CSEN 301', 'PHYS 301', 'CSEN 501']) {
    const offering = await CourseOffering.create({
      course: courses[code]._id, term: term._id, eligibleGroups: [{ major: 'CSEN', semester: 1 }], status: 'published', createdBy: users.admin._id,
    });
    slots[code] = await Slot.create({
      offering: offering._id, term: term._id, course: courses[code]._id, type: 'Lecture', groupNumber: 1,
      day: 'Sun', startTime: `${String(hour).padStart(2, '0')}:00`, endTime: `${String(hour + 1).padStart(2, '0')}:00`, room: `H${hour}`, maxCapacity: 100,
    });
    hour += 1;
  }
  const register = async (user, studentType, codes) => {
    const schedule = await Schedule.create({ student: user._id, termId: term._id, studentType, status: 'Processed' });
    await ScheduleSlot.insertMany(codes.map((c) => ({ scheduleId: schedule._id, slotId: slots[c]._id })));
  };
  // Mona: an advising student with courses of semesters 1, 3 and 5 (her exams can clash)
  users.mona = await createUser('student', { fullName: 'Mona Adel', studentId: '58-2001', studentType: 'advising', advisorId: users.advisor._id, currentSemester: 7 });
  users.normal = await createUser('student', { fullName: 'Nour Normal', studentId: '58-2002', major: 'CSEN', currentSemester: 3 });
  await register(users.mona, 'advising', ['MATH 103', 'CSEN 301', 'CSEN 501']);
  await register(users.normal, 'normal', ['CSEN 301', 'PHYS 301']);

  for (const who of ['admin', 'coordinator', 'advisor', 'otherAdvisor', 'mona', 'normal']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('exam schedule: entering and checking', () => {
  it('staff add exams; the course must be offered and listed once per kind', SLOW, async () => {
    const res = await addExam('midterm', 'MATH 103', M1, '09:00');
    assert.equal(res.status, 201, res.text);
    assert.equal(res.body.data.durationMinutes, 120); // the midterm length by default
    assert.equal(res.body.data.endTime, '11:00');
    exams.mMath = res.body.data.id;
    exams.mCsen301 = (await addExam('midterm', 'CSEN 301', M1, '09:00')).body.data.id; // clashes with MATH 103 for Mona
    exams.mCsen102 = (await addExam('midterm', 'CSEN 102', M1, '12:00')).body.data.id;
    exams.mPhys = (await addExam('midterm', 'PHYS 301', M2, '09:00')).body.data.id;
    exams.mCsen501 = (await addExam('midterm', 'CSEN 501', M2, '12:00')).body.data.id;

    assertError(await addExam('midterm', 'MATH 103', M2, '09:00'), 409, /already has a midterm/);
    assertError(await addExam('midterm', 'NOTO 999', M2, '09:00'), 400, /not offered/);
    // A whole major and semester never has two exams at once: adding or moving onto one is refused
    const sameCohort = await addExam('final', 'CSEN 102', M1, '10:00');
    assert.equal(sameCohort.status, 201, sameCohort.text); // a final: other kind, no clash with the midterms
    await api().delete(`${URL}/${sameCohort.body.data.id}`).set(as('admin'));
    const moved = await api().patch(`${URL}/${exams.mCsen102}`).set(as('admin')).send({ startTime: '10:00' });
    assert.equal(moved.status, 409, moved.text);
    assert.match(moved.body.message, /CSEN semester 1 already has MATH 103/);
    const added = await api().patch(`${URL}/${exams.mPhys}`).set(as('admin')).send({ date: M1, startTime: '10:00' });
    assert.equal(added.status, 409, added.text);
    assert.match(added.body.message, /CSEN semester 3 already has CSEN 301/);
    assertError(await api().post(URL).set(as('mona')).send({ termId: String(term._id), kind: 'midterm', courseCode: 'CSEN 102', date: M1, startTime: '09:00' }), 403);

    // Finals (3 hours by default) and make-ups
    exams.fMath = (await addExam('final', 'MATH 103', F1, '09:00')).body.data.id;
    exams.fCsen301 = (await addExam('final', 'CSEN 301', F2, '09:00')).body.data.id;
    exams.fCsen501 = (await addExam('final', 'CSEN 501', F2, '09:00')).body.data.id; // clashes with CSEN 301 for Mona
    await addExam('final', 'CSEN 102', F1, '13:00');
    await addExam('final', 'PHYS 301', F1, '13:00');
    await addExam('makeup', 'CSEN 301', MK, '09:00');
    await addExam('makeup', 'CSEN 501', MK, '13:00');

    const list = await api().get(URL).query({ termId: String(term._id), kind: 'midterm' }).set(as('admin'));
    assert.equal(list.status, 200);
    assert.equal(list.body.data.exams.length, 5);
    assert.equal(list.body.data.exams.find((e) => e.courseCode === 'CSEN 301').registeredStudents, 2);
    assert.deepEqual(list.body.data.exams.find((e) => e.courseCode === 'CSEN 301').cohorts.map((c) => c.major), ['CSEN', 'DMET']);
  });

  it('the clash report shows no cohort clash and Mona\'s clash', SLOW, async () => {
    // The coordinator has no part in the exam schedule
    assertError(await api().get(`${URL}/clash-report`).query({ termId: String(term._id), kind: 'midterm' }).set(as('coordinator')), 403);
    assertError(await api().get(URL).query({ termId: String(term._id), kind: 'midterm' }).set(as('coordinator')), 403);
    const res = await api().get(`${URL}/clash-report`).query({ termId: String(term._id), kind: 'midterm' }).set(as('admin'));
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.summary.cohortClashes, 0);
    assert.equal(res.body.data.summary.studentClashes, 1);
    assert.equal(res.body.data.studentClashes[0].student.studentId, '58-2001');
    assert.deepEqual(res.body.data.studentClashes[0].exams.map((e) => e.courseCode), ['CSEN 301', 'MATH 103']);
  });

  it('a swap is refused when it gives a whole major and semester a clash', SLOW, async () => {
    // CSEN 102 to 09:00 would put it with MATH 103 for every CSEN semester 1 student
    const check = await api().get(`${URL}/swap-check`).query({ firstId: exams.mCsen102, secondId: exams.mCsen301 }).set(as('admin'));
    assert.equal(check.status, 200, check.text);
    assert.equal(check.body.data.allowed, false);
    assert.equal(check.body.data.created.cohort[0].major, 'CSEN');
    assert.equal(check.body.data.created.cohort[0].semester, 1);
    assert.ok(check.body.data.affectedCohorts.includes('DMET 3')); // CSEN 301 is common to DMET too
    const swap = await api().post(`${URL}/swap`).set(as('admin')).send({ firstId: exams.mCsen102, secondId: exams.mCsen301 });
    assert.equal(swap.status, 409);
    assert.ok(swap.body.details.some((d) => /CSEN semester 1/.test(d)));
  });

  it('a safe swap shows what it fixes (checked, not applied here)', SLOW, async () => {
    // CSEN 301 <-> PHYS 301: Mona's clash disappears, and nobody gets a new one. Nour (a normal
    // student) takes both exams too, but normal students have no exam clashes, so she isn't counted.
    const check = await api().get(`${URL}/swap-check`).query({ firstId: exams.mCsen301, secondId: exams.mPhys }).set(as('admin'));
    assert.equal(check.body.data.allowed, true);
    assert.equal(check.body.data.fixed.student.length, 1);
    assert.equal(check.body.data.affectedStudents, 1);
  });
});

describe('exam clashes: midterms', () => {
  let caseId;

  it('publishing opens a case for the advising student and tells her (not her advisor)', SLOW, async () => {
    // Only the administrator enters, changes and publishes the exam schedule
    assertError(await api().post(`${URL}/publish`).set(as('coordinator')).send({ termId: String(term._id), kind: 'midterm' }), 403);
    const res = await api().post(`${URL}/publish`).set(as('admin')).send({ termId: String(term._id), kind: 'midterm' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.casesOpened, 1);
    assert.equal(await Notification.countDocuments({ user: users.mona._id, title: /Midterm clash/ }), 1);
    assert.equal(await Notification.countDocuments({ user: users.advisor._id, title: /clash/i }), 0);
    assertError(await api().patch(`${URL}/${exams.mMath}`).set(as('coordinator')).send({ startTime: '10:00' }), 403);
    assertError(await api().post(`${URL}/publish`).set(as('admin')).send({ termId: String(term._id), kind: 'midterm' }), 409);
  });

  it('the student and the administrator see the case; advisors and others do not', SLOW, async () => {
    const mine = await api().get(`${URL}/clashes`).set(as('mona'));
    assert.equal(mine.status, 200, mine.text);
    assert.equal(mine.body.data.length, 1);
    caseId = mine.body.data[0].id;
    assert.equal(mine.body.data[0].status, 'Open');
    assert.equal(mine.body.data[0].deadline, addDays(M1, -3));
    // Advisors have no part in exam clashes
    assertError(await api().get(`${URL}/clashes`).set(as('advisor')), 403);
    assertError(await api().get(`${URL}/clashes/${caseId}`).set(as('advisor')), 403);
    // The coordinator only sees back-to-back requests, and there is none yet
    assert.equal((await api().get(`${URL}/clashes`).set(as('coordinator'))).body.data.length, 0);
    assertError(await api().get(`${URL}/clashes/${caseId}`).set(as('coordinator')), 404);
    assert.equal((await api().get(`${URL}/clashes`).set(as('admin'))).body.data.length, 1);
    assert.equal((await api().get(`${URL}/clashes`).set(as('normal'))).body.data.length, 0);
  });

  it('reminds the student once when the deadline is close', SLOW, async () => {
    const nearDeadline = new Date(`${addDays(M1, -4)}T08:00:00Z`);
    assert.equal((await runClashReminders(nearDeadline)).reminded, 1);
    assert.equal((await runClashReminders(nearDeadline)).reminded, 0);
    assert.equal(await Notification.countDocuments({ user: users.mona._id, title: /Choose how to sit/ }), 1);
  });

  it('offers back-to-back (4 hours) and each midterm on its final day, checked', SLOW, async () => {
    const res = await api().get(`${URL}/clashes/${caseId}`).set(as('mona'));
    assert.equal(res.status, 200, res.text);
    const { plans } = res.body.data;
    assert.equal(res.body.data.canChoose, true);
    assert.equal(plans.length, 3);
    assert.equal(plans[0].id, 'back-to-back');
    assert.equal(plans[0].totalMinutes, 240);
    assert.equal(plans[0].valid, true);
    const moveMath = plans.find((p) => p.moved[0]?.courseCode === 'MATH 103');
    assert.equal(moveMath.valid, true);
    assert.equal(moveMath.moved[0].date, F1);
    // CSEN 301's final day also has her CSEN 501 final
    const moveCsen = plans.find((p) => p.moved[0]?.courseCode === 'CSEN 301');
    assert.equal(moveCsen.valid, false);
    assert.match(moveCsen.blockers[0], /CSEN 501 final/);
    const refused = await api().post(`${URL}/clashes/${caseId}/choice`).set(as('mona')).send({ planId: moveCsen.id });
    assert.equal(refused.status, 409, refused.text);
    assert.match(refused.body.message, /CSEN 501 final/);
  });

  it('back-to-back waits for the coordinator; a rejection lets them choose again', SLOW, async () => {
    const chose = await api().post(`${URL}/clashes/${caseId}/choice`).set(as('mona')).send({ planId: 'back-to-back', note: 'I prefer to finish both' });
    assert.equal(chose.status, 200, chose.text);
    assert.equal(chose.body.data.status, 'Awaiting approval');
    assert.equal(await Notification.countDocuments({ user: users.coordinator._id, title: /Back-to-back midterms to approve/ }), 1);
    // Now the request reaches the coordinator's list
    assert.equal((await api().get(`${URL}/clashes`).set(as('coordinator'))).body.data.length, 1);
    assertError(await api().post(`${URL}/clashes/${caseId}/choice`).set(as('mona')).send({ planId: 'back-to-back' }), 409);
    assertError(await api().post(`${URL}/clashes/${caseId}/choice`).set(as('advisor')).send({ planId: 'back-to-back' }), 403);
    assertError(await api().patch(`${URL}/clashes/${caseId}/decision`).set(as('advisor')).send({ decision: 'reject' }), 403);

    const rejected = await api().patch(`${URL}/clashes/${caseId}/decision`).set(as('coordinator')).send({ decision: 'reject', note: 'No clash hall that morning' });
    assert.equal(rejected.status, 200, rejected.text);
    assert.equal(rejected.body.data.status, 'Open');
    assert.equal(await Notification.countDocuments({ user: users.mona._id, title: /not approved/ }), 1);
  });

  it('the student chooses the alternate midterm: arranged at once, with an email', SLOW, async () => {
    outbox.length = 0;
    const { body } = await api().get(`${URL}/clashes/${caseId}`).set(as('mona'));
    const moveMath = body.data.plans.find((p) => p.moved[0]?.courseCode === 'MATH 103');
    const res = await api().post(`${URL}/clashes/${caseId}/choice`).set(as('mona')).send({ planId: moveMath.id });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.status, 'Arranged');
    assert.equal(res.body.data.choice.byRole, 'student');
    assert.deepEqual(res.body.data.history.map((h) => h.action), ['opened', 'reminded', 'chosen', 'rejected', 'chosen']);
    const [mail] = emailsTo(users.mona.gucEmail);
    assert.match(mail.subject, /Midterm clash arranged/);
    assert.match(mail.text, /MATH 103 midterm on its final day/);
  });

  it('her timetable shows the MATH 103 midterm moved to its final day', SLOW, async () => {
    const res = await api().get(`${URL}/timetable`).query({ termId: String(term._id) }).set(as('mona'));
    assert.equal(res.status, 200, res.text);
    const math = res.body.data.rows.find((r) => r.courseCode === 'MATH 103');
    assert.equal(math.arrangement, 'alternate_midterm');
    assert.equal(math.date, F1);
    assert.equal(res.body.data.rows.length, 3); // finals are not published yet
    // The administrator sees her timetable; advisors and the coordinator do not
    assert.equal((await api().get(`${URL}/timetable`).query({ termId: String(term._id), studentId: String(users.mona._id) }).set(as('admin'))).status, 200);
    assertError(await api().get(`${URL}/timetable`).query({ termId: String(term._id), studentId: String(users.mona._id) }).set(as('advisor')), 403);
    assertError(await api().get(`${URL}/timetable`).query({ termId: String(term._id), studentId: String(users.mona._id) }).set(as('coordinator')), 403);
    const pdf = await api().get(`${URL}/timetable/pdf`).query({ termId: String(term._id) }).set(as('mona'));
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers['content-type'], /pdf/);
  });
});

describe('exam clashes: finals', () => {
  let caseId;

  it('a final swap is refused when it moves an arranged alternate midterm onto a busy day', SLOW, async () => {
    // Swapping the MATH 103 and CSEN 301 finals moves Mona's alternate MATH 103 midterm to F2, where she has CSEN 501
    const check = await api().get(`${URL}/swap-check`).query({ firstId: exams.fMath, secondId: exams.fCsen301 }).set(as('admin'));
    assert.equal(check.status, 200, check.text);
    assert.equal(check.body.data.arrangementConflicts.length, 1);
    assert.equal(check.body.data.allowed, false);
  });

  it('publishing finals opens her final clash: back-to-back (6 hours) or a make-up, with warnings', SLOW, async () => {
    const pub = await api().post(`${URL}/publish`).set(as('admin')).send({ termId: String(term._id), kind: 'final' });
    assert.equal(pub.body.data.casesOpened, 1);
    const list = await api().get(`${URL}/clashes`).query({ kind: 'final' }).set(as('mona'));
    caseId = list.body.data[0].id;
    const { body } = await api().get(`${URL}/clashes/${caseId}`).set(as('mona'));
    const plans = body.data.plans;
    assert.equal(plans[0].totalMinutes, 360);
    assert.equal(plans[0].valid, true);
    const makeup301 = plans.find((p) => p.moved[0]?.courseCode === 'CSEN 301');
    assert.equal(makeup301.moved[0].date, MK);
    assert.ok(makeup301.warnings.some((w) => /prerequisite of CSEN 401/.test(w)));
    assert.ok(makeup301.warnings.some((w) => /last year/.test(w)));
  });

  it('the coordinator approves back-to-back with a hall and the order', SLOW, async () => {
    await api().post(`${URL}/clashes/${caseId}/choice`).set(as('mona')).send({ planId: 'back-to-back' });
    assertError(await api().patch(`${URL}/clashes/${caseId}/decision`).set(as('coordinator')).send({ decision: 'approve', hall: 'H12', firstCourseCode: 'MATH 103' }), 400, /first exam must be one of/);
    outbox.length = 0;
    const res = await api().patch(`${URL}/clashes/${caseId}/decision`).set(as('coordinator')).send({ decision: 'approve', hall: 'H12', firstCourseCode: 'CSEN 501' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.status, 'Arranged');
    assert.equal(res.body.data.decision.hall, 'H12');
    assert.match(emailsTo(users.mona.gucEmail)[0].text, /CSEN 501 then CSEN 301 back-to-back/);

    const timetable = await api().get(`${URL}/timetable`).query({ termId: String(term._id) }).set(as('mona'));
    const csen501 = timetable.body.data.rows.find((r) => r.courseCode === 'CSEN 501' && r.kind === 'final');
    assert.equal(csen501.arrangement, 'back_to_back');
    assert.match(csen501.note, /H12: exam 1 of 2/);
    assert.equal(await ClashCase.countDocuments(), 2);
  });
});

describe('changing a published schedule', () => {
  const finalCase = async () => (await api().get(`${URL}/clashes`).query({ kind: 'final' }).set(as('mona'))).body.data[0];

  it('refuses a move that puts her alternate midterm on a day with other exams', SLOW, async () => {
    // Her alternate MATH 103 midterm is sat on the MATH 103 final's day; F2 has her CSEN 301 and CSEN 501 finals
    const res = await api().patch(`${URL}/${exams.fMath}`).set(as('admin')).send({ date: F2, startTime: '13:00' });
    assert.equal(res.status, 409, res.text);
    assert.match(res.body.message, /alternate MATH 103 midterm would fall on/);
  });

  it('moving a final tells its students and moves the alternate midterm with it', SLOW, async () => {
    const res = await api().patch(`${URL}/${exams.fMath}`).set(as('admin')).send({ date: F3 });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.effects.arrangementsUpdated, 1);
    assert.equal(await Notification.countDocuments({ user: users.mona._id, title: 'MATH 103 final moved' }), 1);
    const timetable = await api().get(`${URL}/timetable`).query({ termId: String(term._id) }).set(as('mona'));
    const alternate = timetable.body.data.rows.find((r) => r.courseCode === 'MATH 103' && r.kind === 'midterm');
    assert.equal(alternate.arrangement, 'alternate_midterm');
    assert.equal(alternate.date, F3);
  });

  it('a clash the change removes is resolved; one it brings back opens again', SLOW, async () => {
    // CSEN 501's final after CSEN 301's (09:00-12:00): no clash any more
    const apart = await api().patch(`${URL}/${exams.fCsen501}`).set(as('admin')).send({ startTime: '13:00' });
    assert.equal(apart.status, 200, apart.text);
    assert.equal(apart.body.data.effects.casesResolved, 1);
    assert.equal((await finalCase()).status, 'Resolved');
    assert.equal(await Notification.countDocuments({ user: users.mona._id, title: /Final clash solved/ }), 1);
    const timetable = await api().get(`${URL}/timetable`).query({ termId: String(term._id) }).set(as('mona'));
    assert.equal(timetable.body.data.rows.find((r) => r.courseCode === 'CSEN 501' && r.kind === 'final').arrangement, null);

    const back = await api().patch(`${URL}/${exams.fCsen501}`).set(as('admin')).send({ startTime: '09:00' });
    assert.equal(back.body.data.effects.casesReopened, 1);
    const reopened = await finalCase();
    assert.equal(reopened.status, 'Open');
    assert.equal(reopened.choice, null);
    assert.equal(await ClashCase.countDocuments(), 2);
  });
});
