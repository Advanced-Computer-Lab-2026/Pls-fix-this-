// Unit tests for the advisor added/removed emails: they go out from the notify domain (no database, no real email)
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  notifyAdvisorAdded,
  notifyAdvisorRemoved,
} from '../src/modules/advisors/advisorNotification.service.js';
import { DEFAULT_NOTIFY_FROM } from '../src/config/email.js';
import { withEnv } from './helpers/authFixtures.js';
import { TEST_FROM, TEST_NOTIFY_FROM, mockResend, outbox } from './helpers/emailFixtures.js';

const advisor = { fullName: 'Test Advisor', gucEmail: 'delivered@resend.dev' };

describe('advisor notifications', () => {
  before(() => {
    mockResend();
    mock.method(console, 'log', () => {});
  });
  after(() => mock.restoreAll());

  for (const [event, notify] of [['added', notifyAdvisorAdded], ['removed', notifyAdvisorRemoved]]) {
    it(`sends the ${event} email from EMAIL_FROM_NOTIFY, not the auth sender`, async () => {
      const result = await notify(advisor, { name: 'Coordinator' });
      assert.equal(result.sent, true);
      assert.equal(outbox.at(-1).from, TEST_NOTIFY_FROM);
      assert.notEqual(outbox.at(-1).from, TEST_FROM);
      assert.equal(outbox.at(-1).to, advisor.gucEmail);
    });
  }

  it('sends from the notify domain when EMAIL_FROM_NOTIFY is not set', async () => {
    await withEnv('EMAIL_FROM_NOTIFY', '', () => notifyAdvisorAdded(advisor));
    assert.equal(outbox.at(-1).from, DEFAULT_NOTIFY_FROM);
  });
});
