// Unit tests for the auth module's pure rules: the GUC email pattern and refresh-token status (no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GUC_EMAIL, refreshTokenStatus } from '../src/modules/auth/auth.rules.js';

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
