// Unit tests for the wallet module's pure rules: who has a wallet (no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mayHaveWallet } from '../src/modules/wallet/wallet.rules.js';

describe('mayHaveWallet', () => {
  it('is true for an advising student', () => {
    assert.equal(mayHaveWallet({ role: 'student', studentType: 'advising' }), true);
  });

  it('is false for a normal student', () => {
    assert.equal(mayHaveWallet({ role: 'student', studentType: 'normal' }), false);
  });

  it('is false for staff, even with a student type stored on the record', () => {
    for (const role of ['advisor', 'coordinator', 'administrator']) {
      assert.equal(mayHaveWallet({ role }), false, role);
      assert.equal(mayHaveWallet({ role, studentType: 'advising' }), false, role);
    }
  });

  it('is false when there is no account', () => {
    assert.equal(mayHaveWallet(null), false);
    assert.equal(mayHaveWallet(undefined), false);
  });
});
