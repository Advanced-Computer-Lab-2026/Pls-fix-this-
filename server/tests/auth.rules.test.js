// Unit tests for the auth module's pure rules: the GUC email pattern, refresh-token status, the emailed
// code format and the password requirements (no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GUC_EMAIL,
  OTP_CODE,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  PASSWORD_REQUIREMENTS,
  refreshTokenStatus,
} from '../src/modules/auth/auth.rules.js';

const accepted = (email) => assert.equal(GUC_EMAIL.test(email), true, `expected "${email}" to be accepted`);
const rejected = (email) => assert.equal(GUC_EMAIL.test(email), false, `expected "${email}" to be rejected`);

describe('GUC_EMAIL', () => {
  it('accepts staff emails ending in @guc.edu.eg', () => {
    ['x@guc.edu.eg', 'ahmed.hassan@guc.edu.eg', 'a_b-c+tag@guc.edu.eg', '123@guc.edu.eg'].forEach(accepted);
  });

  it('accepts student emails ending in @student.guc.edu.eg', () => {
    ['x@student.guc.edu.eg', 'ahmed.hassan@student.guc.edu.eg', '52-1234@student.guc.edu.eg'].forEach(accepted);
  });

  it('rejects other domains', () => {
    ['x@gmail.com', 'x@guc.edu', 'x@edu.eg', 'x@guc.edu.com', 'x@guc.com.eg', 'x@aucegypt.edu'].forEach(rejected);
  });

  it('rejects the lookalike domains named in the requirements', () => {
    ['x@guc.edu.eg.evil.com', 'x@notguc.edu.eg', 'x@staff.guc.edu.eg', 'x@student.guc.edu.eg.co'].forEach(rejected);
  });

  it('rejects other lookalike domains', () => {
    [
      'x@student.student.guc.edu.eg',
      'x@students.guc.edu.eg',
      'x@studentguc.edu.eg',
      'x@student-guc.edu.eg',
      'x@.guc.edu.eg',
      'x@student..guc.edu.eg',
      // An unescaped dot in the pattern would let any character stand in for it
      'x@gucXeduXeg',
      'x@studentXguc.edu.eg',
      'x@guc-edu-eg',
    ].forEach(rejected);
  });

  it('rejects an address with more than one @', () => {
    ['x@evil.com@guc.edu.eg', 'x@guc.edu.eg@evil.com', 'x@@guc.edu.eg'].forEach(rejected);
  });

  it('rejects a missing local part', () => {
    ['@guc.edu.eg', '@student.guc.edu.eg'].forEach(rejected);
  });

  it('rejects a missing @ or an empty string', () => {
    ['xguc.edu.eg', 'guc.edu.eg', 'student.guc.edu.eg', ''].forEach(rejected);
  });

  it('rejects embedded, leading and trailing whitespace', () => {
    [
      'x y@guc.edu.eg',
      'x\t@guc.edu.eg',
      'x@ guc.edu.eg',
      'x@guc.edu .eg',
      ' x@guc.edu.eg',
      'x@guc.edu.eg ',
    ].forEach(rejected);
  });

  it('rejects line breaks, so a second line cannot hide after a valid address', () => {
    ['x@guc.edu.eg\n', '\nx@guc.edu.eg', 'x@guc.edu.eg\nx@evil.com', 'x@evil.com\nx@guc.edu.eg'].forEach(rejected);
  });

  it('gives the same answer every time it is reused', () => {
    // A global or sticky pattern remembers where it last matched, which makes .test() flip between calls
    assert.equal(GUC_EMAIL.global, false);
    assert.equal(GUC_EMAIL.sticky, false);
    for (let i = 0; i < 3; i += 1) {
      accepted('x@guc.edu.eg');
      rejected('x@gmail.com');
    }
  });
});

describe('refreshTokenStatus', () => {
  const when = new Date('2026-10-04T12:00:00Z');

  it('is active when the token has been neither used nor revoked', () => {
    assert.equal(refreshTokenStatus({}), 'active');
    assert.equal(refreshTokenStatus({ usedAt: null, revokedAt: null }), 'active');
    assert.equal(refreshTokenStatus({ usedAt: undefined, revokedAt: undefined }), 'active');
  });

  it('is used once the token has been exchanged', () => {
    assert.equal(refreshTokenStatus({ usedAt: when }), 'used');
    assert.equal(refreshTokenStatus({ usedAt: when, revokedAt: null }), 'used');
  });

  it('is revoked once the session has been ended', () => {
    assert.equal(refreshTokenStatus({ revokedAt: when }), 'revoked');
    assert.equal(refreshTokenStatus({ usedAt: null, revokedAt: when }), 'revoked');
  });

  it('is revoked when both timestamps are set, whichever came first', () => {
    const later = new Date(when.getTime() + 1000);
    assert.equal(refreshTokenStatus({ usedAt: when, revokedAt: later }), 'revoked');
    assert.equal(refreshTokenStatus({ usedAt: later, revokedAt: when }), 'revoked');
  });

  it('is pure: the token is left untouched and the answer is repeatable', () => {
    const token = Object.freeze({ usedAt: when, revokedAt: null });
    assert.equal(refreshTokenStatus(token), 'used');
    assert.equal(refreshTokenStatus(token), 'used');
    assert.deepEqual(token, { usedAt: when, revokedAt: null });
  });
});

describe('OTP_CODE', () => {
  it('accepts exactly six digits', () => {
    for (const code of ['100000', '482913', '999999', '000000']) assert.equal(OTP_CODE.test(code), true, code);
  });

  it('rejects anything else', () => {
    for (const code of ['', '12345', '1234567', '12345a', '12 456', ' 123456', '123456 ', '123456\n', '١٢٣٤٥٦']) {
      assert.equal(OTP_CODE.test(code), false, JSON.stringify(code));
    }
  });
});

describe('password requirements', () => {
  // The name of every requirement the password does not meet
  const missing = (password) =>
    PASSWORD_REQUIREMENTS.filter(({ pattern }) => !pattern.test(password)).map(({ name }) => name);

  // The maximum is in bytes because bcrypt reads only the first 72 bytes of a password
  it('allows 8 characters to 72 bytes, the same maximum login accepts', () => {
    assert.equal(PASSWORD_MIN_LENGTH, 8);
    assert.equal(PASSWORD_MAX_BYTES, 72);
  });

  it('is met by a password with an uppercase letter, a lowercase letter, a digit and a special character', () => {
    for (const password of ['New-Passw0rd!', 'aB3$', 'Correct-Horse-42!', 'Pass word1_']) {
      assert.deepEqual(missing(password), [], password);
    }
  });

  it('names each character group that is missing', () => {
    assert.deepEqual(missing('new-passw0rd!'), ['an uppercase letter']);
    assert.deepEqual(missing('NEW-PASSW0RD!'), ['a lowercase letter']);
    assert.deepEqual(missing('New-Password!'), ['a digit']);
    assert.deepEqual(missing('NewPassw0rd'), ['a special character']);
    assert.deepEqual(missing('password'), ['an uppercase letter', 'a digit', 'a special character']);
    assert.deepEqual(missing(''), ['an uppercase letter', 'a lowercase letter', 'a digit', 'a special character']);
  });

  it('does not count a space, a tab or a line break as a special character', () => {
    for (const password of ['New Passw0rd', 'New\tPassw0rd', 'New\nPassw0rd']) {
      assert.deepEqual(missing(password), ['a special character'], JSON.stringify(password));
    }
  });

  it('gives the same answer every time a pattern is reused', () => {
    for (const { pattern } of PASSWORD_REQUIREMENTS) {
      assert.equal(pattern.global, false);
      assert.equal(pattern.sticky, false);
    }
  });
});
