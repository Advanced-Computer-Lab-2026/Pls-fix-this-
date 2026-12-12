// API tests for the sick leave and temporary cover (Sprint 3), run against Timeplex_test:
// file a leave, split the students, offer the cover, first to accept wins, the cover can act,
// students are told, extend, end (early and on the date), and who may do what.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import User from '../src/modules/users/user.model.js';
import AdvisorLeave from '../src/modules/advisor-leaves/advisor-leaves.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { endDueLeaves } from '../src/modules/advisor-leaves/advisor-leaves.service.js';

const SLOW = { timeout: 120_000 };
const VERY_SLOW = { timeout: 300_000 };
const users = {};
const tokens = {};

const as = (who, method, path) => api()[method](`/api/advisor-leaves${path}`).set('Authorization', `Bearer ${tokens[who]}`);
const inDays = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const advisorOf = async (student) => String((await User.findById(student._id).lean()).advisorId);
const notes = (user) => Notification.find({ user: user._id }).lean();

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  users.coordinator = await createUser('coordinator');
  const advisor = (name) => createUser('advisor', { fullName: name, gucEmail: `${name.toLowerCase().replace(/ /g, '.')}@guc.edu.eg`, inAdvisingSystem: true });
  users.sick = await advisor('Sara Sick');
  users.cover1 = await advisor('Omar Cover');
  users.cover2 = await advisor('Mona Cover');
  users.cover3 = await advisor('Hany Cover');
  users.outside = await createUser('advisor', { fullName: 'Not In System', inAdvisingSystem: false });
  users.s1 = await createUser('student', { studentId: '58-7001', studentType: 'advising', advisorId: users.sick._id, advisorHistory: [{ advisor: users.sick._id }] });
  users.s2 = await createUser('student', { studentId: '58-7002', studentType: 'advising', advisorId: users.sick._id, advisorHistory: [{ advisor: users.sick._id }] });
  users.s3 = await createUser('student', { studentId: '58-7003', studentType: 'advising', advisorId: users.sick._id, advisorHistory: [{ advisor: users.sick._id }] });
  for (const who of ['coordinator', 'sick', 'cover1', 'cover2', 'cover3', 's1']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
});

describe('Sprint 3: sick leave and temporary cover', () => {
  let leaveId;

  it('lets the advisor file a sick leave with no approval, and tells the Coordinator', SLOW, async () => {
    assertError(await as('sick', 'post', '/').send({ expectedReturn: inDays(0) }), 400, /after today/);
    const res = await as('sick', 'post', '/').send({ expectedReturn: inDays(10), reason: 'Flu' });
    assert.equal(res.status, 201, res.text);
    leaveId = res.body.leave.id;
    assert.equal(res.body.leave.status, 'awaiting_cover');
    assert.equal(res.body.leave.advisor.fullName, 'Sara Sick');
    assertError(await as('sick', 'post', '/').send({ expectedReturn: inDays(5) }), 409, /already on sick leave/);
    assert.ok((await notes(users.coordinator)).some((n) => n.title === 'Sick leave needs cover'));
    assertError(await as('s1', 'post', '/').send({ expectedReturn: inDays(5) }), 403);
  });

  it('shows the Coordinator the students waiting and the advisors who may cover', SLOW, async () => {
    const res = await as('coordinator', 'get', `/${leaveId}`);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.leave.studentsWaiting.map((s) => s.studentId).sort(), ['58-7001', '58-7002', '58-7003']);
    const available = await as('coordinator', 'get', `/${leaveId}/available-advisors`);
    const names = available.body.advisors.map((a) => a.fullName).sort();
    assert.deepEqual(names, ['Hany Cover', 'Mona Cover', 'Omar Cover']); // not the sick advisor, not one outside the system
    // The split it suggests places every student and can be saved as it is
    const suggested = await as('coordinator', 'get', `/${leaveId}/suggested-groups`);
    assert.equal(suggested.status, 200, suggested.text);
    assert.deepEqual(suggested.body.groups.flatMap((g) => g.students).sort(), [users.s1, users.s2, users.s3].map((s) => String(s._id)).sort());
    assertError(await as('cover1', 'get', `/${leaveId}/suggested-groups`), 403);
  });

  it('refuses groups that leave a student out or offer an unavailable advisor', SLOW, async () => {
    const put = (groups) => as('coordinator', 'put', `/${leaveId}/groups`).send({ groups });
    assertError(await put([{ students: [String(users.s1._id)], candidates: [String(users.cover1._id)] }]), 400, /in no group/);
    assertError(await put([{ students: [users.s1, users.s2, users.s3].map((s) => String(s._id)), candidates: [String(users.outside._id)] }]), 400, /not available/);
  });

  it('splits the students into two groups and offers each to several advisors', SLOW, async () => {
    const res = await as('coordinator', 'put', `/${leaveId}/groups`).send({
      groups: [
        { students: [String(users.s1._id), String(users.s2._id)], candidates: [String(users.cover1._id), String(users.cover2._id)] },
        { students: [String(users.s3._id)], candidates: [String(users.cover3._id)] },
      ],
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.leave.groups.length, 2);
    assert.ok((await notes(users.cover2)).some((n) => n.title === 'Cover request'));
    const offers = await as('cover1', 'get', '/offers');
    assert.equal(offers.body.offers.length, 1);
    assert.equal(offers.body.offers[0].myStatus, 'pending');
    assert.equal(offers.body.offers[0].myStudentCount, 0);
    assert.deepEqual(offers.body.offers[0].alsoAsked, ['Mona Cover']);
  });

  it('gives the cover to the first to accept, closes the other offer and moves the students', SLOW, async () => {
    const leave = await AdvisorLeave.findById(leaveId).lean();
    const [g1, g2] = leave.groups.map((g) => String(g._id));
    // Both accept at the same moment: exactly one wins
    const [a, b] = await Promise.all([
      as('cover1', 'post', `/${leaveId}/groups/${g1}/accept`),
      as('cover2', 'post', `/${leaveId}/groups/${g1}/accept`),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409], `${a.text} / ${b.text}`);
    const winner = a.status === 200 ? users.cover1 : users.cover2;
    assert.equal(await advisorOf(users.s1), String(winner._id));
    assert.equal(await advisorOf(users.s2), String(winner._id));
    assert.equal(await advisorOf(users.s3), String(users.sick._id)); // group 2 not covered yet

    // The history records a temporary cover for the sick advisor
    const s1 = await User.findById(users.s1._id).lean();
    const open = s1.advisorHistory.find((h) => !h.to);
    assert.equal(open.temporary, true);
    assert.equal(String(open.coverFor), String(users.sick._id));

    // The student is told who their temporary advisor is, and their profile shows it
    assert.ok((await notes(users.s1)).some((n) => n.type === 'advisor_cover_started'));
    const profile = await api().get('/api/users/me/profile').set('Authorization', `Bearer ${tokens.s1}`);
    assert.equal(profile.status, 200, profile.text);
    const me = profile.body.profile ?? profile.body;
    assert.equal(me.assignedAdvisor.fullName, winner.fullName);
    assert.equal(me.advisorCover.coverFor.fullName, 'Sara Sick');

    // The cover's Advising students list marks them as covered for the sick advisor
    const list = await api().get('/api/advising/students').set('Authorization', `Bearer ${tokens[winner === users.cover1 ? 'cover1' : 'cover2']}`);
    const row = list.body.students.find((s) => s.studentId === '58-7001');
    assert.equal(row.coveringFor.coverFor.fullName, 'Sara Sick');

    // Group 2: the only candidate declines, so the Coordinator is asked to pick again
    const declined = await as('cover3', 'post', `/${leaveId}/groups/${g2}/decline`);
    assert.equal(declined.status, 200, declined.text);
    assert.ok((await notes(users.coordinator)).some((n) => n.title === 'Cover declined by everyone'));
    const detail = await as('coordinator', 'get', `/${leaveId}`);
    assert.equal(detail.body.leave.status, 'awaiting_cover');
  });

  it('lets the Coordinator offer the remaining student again, keeping the covered group', SLOW, async () => {
    const res = await as('coordinator', 'put', `/${leaveId}/groups`).send({
      groups: [{ students: [String(users.s3._id)], candidates: [String(users.cover3._id)] }],
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.leave.groups.length, 2);
    const g = (await AdvisorLeave.findById(leaveId).lean()).groups.find((x) => !x.coverAdvisor);
    const ok = await as('cover3', 'post', `/${leaveId}/groups/${g._id}/accept`);
    assert.equal(ok.status, 200, ok.text);
    assert.equal(await advisorOf(users.s3), String(users.cover3._id));
    assert.equal((await as('coordinator', 'get', `/${leaveId}`)).body.leave.status, 'covered');
  });

  it('lets the advisor on leave view and filter their students, but not act for them', SLOW, async () => {
    const sickToken = `Bearer ${tokens.sick}`;
    // "Only my students" (?advisor=) still finds their covered students, marked as covered
    const list = await api().get('/api/advising/students').query({ advisor: String(users.sick._id) }).set('Authorization', sickToken);
    assert.equal(list.status, 200, list.text);
    assert.deepEqual(list.body.students.map((st) => st.studentId).sort(), ['58-7001', '58-7002', '58-7003']);
    assert.ok(list.body.students.every((st) => st.coveringFor?.coverFor?.fullName === 'Sara Sick'));
    // Their details say who covers them
    const one = await api().get('/api/advising/students/58-7003').set('Authorization', sickToken);
    assert.equal(one.status, 200, one.text);
    assert.equal(one.body.student.coveringFor.coverFor.fullName, 'Sara Sick');
    // Viewing the draft passes the permission check (an unknown term then answers 404, not 403)...
    const unknownTerm = '0123456789abcdef01234567';
    const view = await api().get(`/api/students/${users.s3._id}/draft-schedule`).query({ termId: unknownTerm }).set('Authorization', sickToken);
    assert.equal(view.status, 404, view.text);
    // ...while another advisor who is not covering them is refused
    const other = await api().get(`/api/students/${users.s3._id}/draft-schedule`).query({ termId: unknownTerm }).set('Authorization', `Bearer ${tokens.cover2}`);
    assert.equal(other.status, 403, other.text);
    // Acting is refused: creating the draft is the cover's job now
    const act = await api().post(`/api/students/${users.s3._id}/draft-schedule`).send({ termId: unknownTerm }).set('Authorization', sickToken);
    assertError(act, 403, /not one of your advising students/);
  });

  it('shows the advisor on leave their leave read-only, and refuses new students for them', SLOW, async () => {
    const mine = await as('sick', 'get', '/mine');
    assert.equal(mine.status, 200, mine.text);
    assert.equal(mine.body.leave.id, leaveId);
    const extra = await createUser('student', { studentId: '58-7009', studentType: 'advising' });
    const res = await api().put(`/api/advisors/students/${extra._id}`).set('Authorization', `Bearer ${tokens.coordinator}`).send({ advisorId: String(users.sick._id) });
    assert.equal(res.status, 409, res.text);
    assert.match(res.body.message, /sick leave/);
  });

  it('moves the return date, then ends early: the students go back to the sick advisor', SLOW, async () => {
    const ext = await as('coordinator', 'patch', `/${leaveId}/extend`).send({ expectedReturn: inDays(20) });
    assert.equal(ext.status, 200, ext.text);
    const end = await as('coordinator', 'patch', `/${leaveId}/end`);
    assert.equal(end.status, 200, end.text);
    assert.equal(end.body.leave.status, 'ended');
    for (const s of [users.s1, users.s2, users.s3]) assert.equal(await advisorOf(s), String(users.sick._id));
    assert.ok((await notes(users.s3)).some((n) => n.type === 'advisor_cover_ended'));
    assert.ok((await notes(users.sick)).some((n) => n.title === 'Welcome back'));
    assertError(await as('coordinator', 'patch', `/${leaveId}/end`), 409, /already ended/);
  });

  it('sums up the leave for the advisor who is back, until they close it', SLOW, async () => {
    const { returned } = (await as('sick', 'get', '/mine')).body;
    assert.equal(returned.total, returned.changed.length + returned.same.length);
    assert.ok(returned.total > 0);
    assert.ok(returned.covers.length > 0);
    assertError(await as('cover1', 'patch', `/${leaveId}/return-seen`), 404); // not their leave
    const seen = await as('sick', 'patch', `/${leaveId}/return-seen`);
    assert.equal(seen.status, 200, seen.text);
    assert.equal(seen.body.returned, null);
    assert.equal((await as('sick', 'get', '/mine')).body.returned, null);
  });

  it('ends a leave on its return date through the daily job', SLOW, async () => {
    const res = await as('coordinator', 'post', '/').send({ expectedReturn: inDays(3), advisorId: String(users.cover1._id) });
    assert.equal(res.status, 201, res.text);
    await AdvisorLeave.updateOne({ _id: res.body.leave.id }, { $set: { expectedReturn: new Date(Date.now() - 1000) } });
    assert.equal(await endDueLeaves(), 1);
    const stored = await AdvisorLeave.findById(res.body.leave.id).lean();
    assert.equal(stored.endReason, 'returned_on_date');
  });

  it('keeps the Coordinator pages for the Coordinator', SLOW, async () => {
    assertError(await as('cover1', 'get', '/'), 403);
    assertError(await as('cover1', 'put', `/${leaveId}/groups`).send({ groups: [] }), 403);
  });
});
