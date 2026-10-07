// Unit tests for the users module's pure rules: which profile fields each role sees, and what an
// administrator is shown after changing an account's status (no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildAccountStatus, buildProfile } from '../src/modules/users/users.rules.js';

// Shaped like the populated assignedAdvisor of a stored student
const advisor = { _id: 'a1', fullName: 'Mona Adel', gucEmail: 'mona.adel@guc.edu.eg' };

// A stored account as the service loads it, including fields a profile must never show
const account = (role, overrides = {}) => ({
  _id: 'u1',
  fullName: 'Omar Khaled',
  gucEmail: role === 'student' ? 'omar.khaled@student.guc.edu.eg' : 'omar.khaled@guc.edu.eg',
  role,
  password: '$2b$10$not-a-real-hash',
  isActive: true,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

const student = (overrides = {}) =>
  account('student', {
    studentId: '61-1234',
    studentType: 'advising',
    major: 'CSEN',
    currentSemester: 5,
    academicStanding: 'probation',
    assignedAdvisor: advisor,
    advisorHistory: [{ advisor: 'a1', assignedAt: new Date(0) }],
    ...overrides,
  });

describe('buildProfile', () => {
  for (const role of ['advisor', 'coordinator', 'administrator']) {
    it(`gives the ${role} role exactly the full name, GUC email and role`, () => {
      assert.deepEqual(buildProfile(account(role, { inAdvisingSystem: true })), {
        fullName: 'Omar Khaled',
        gucEmail: 'omar.khaled@guc.edu.eg',
        role,
      });
    });
  }

  it('gives staff no student fields even when it is handed some', () => {
    const staff = account('coordinator', { studentId: '61-1234', major: 'CSEN', assignedAdvisor: advisor });
    assert.deepEqual(Object.keys(buildProfile(staff, 'Draft')), ['fullName', 'gucEmail', 'role']);
  });

  it('gives a student the shared fields, the student fields and the schedule status', () => {
    assert.deepEqual(buildProfile(student(), 'Ready for Student Review'), {
      fullName: 'Omar Khaled',
      gucEmail: 'omar.khaled@student.guc.edu.eg',
      role: 'student',
      studentId: '61-1234',
      studentType: 'advising',
      major: 'CSEN',
      currentSemester: 5,
      academicStanding: 'probation',
      assignedAdvisor: { fullName: 'Mona Adel', gucEmail: 'mona.adel@guc.edu.eg' },
      scheduleStatus: 'Ready for Student Review',
    });
  });

  it('shows only the name and email of the assigned advisor', () => {
    const detailed = { ...advisor, role: 'advisor', isActive: false, password: '$2b$10$not-a-real-hash' };
    const { assignedAdvisor } = buildProfile(student({ assignedAdvisor: detailed }), 'Draft');
    assert.deepEqual(assignedAdvisor, { fullName: 'Mona Adel', gucEmail: 'mona.adel@guc.edu.eg' });
  });

  it('gives an advising student with no advisor yet a null assignedAdvisor', () => {
    for (const assignedAdvisor of [undefined, null]) {
      const profile = buildProfile(student({ assignedAdvisor }), 'Not Started');
      assert.equal(profile.assignedAdvisor, null);
      assert.ok('assignedAdvisor' in profile, 'the key is missing');
    }
  });

  it('gives a normal student a null assignedAdvisor even when one is stored', () => {
    const profile = buildProfile(student({ studentType: 'normal' }), 'Schedule Assigned');
    assert.equal(profile.assignedAdvisor, null);
    assert.equal(profile.scheduleStatus, 'Schedule Assigned');
  });

  it('never includes the password, the id or the account status', () => {
    for (const user of [student(), account('advisor'), account('administrator')]) {
      const keys = Object.keys(buildProfile(user, 'Draft'));
      for (const hidden of ['password', '_id', 'id', 'isActive', 'advisorHistory', 'createdAt', 'updatedAt']) {
        assert.equal(keys.includes(hidden), false, `${hidden} is in the ${user.role} profile`);
      }
    }
  });
});

describe('buildAccountStatus', () => {
  it('names the account by a string "id" and shows its name, email, role and status, for every role', () => {
    for (const user of [student({ isActive: false }), account('advisor'), account('administrator')]) {
      assert.deepEqual(buildAccountStatus(user), {
        id: 'u1',
        fullName: 'Omar Khaled',
        gucEmail: user.gucEmail,
        role: user.role,
        isActive: user.isActive,
      });
    }
  });

  it('turns a database id into its string', () => {
    const _id = { toString: () => '66f1c0a2b3c4d5e6f7a8b9c0' };
    assert.equal(buildAccountStatus(account('coordinator', { _id })).id, '66f1c0a2b3c4d5e6f7a8b9c0');
  });

  it('never includes the password, the student fields or the timestamps', () => {
    const keys = Object.keys(buildAccountStatus(student()));
    assert.deepEqual(keys, ['id', 'fullName', 'gucEmail', 'role', 'isActive']);
  });
});
