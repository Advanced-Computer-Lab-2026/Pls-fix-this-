// Test helper: stands in for Resend by replacing the network call behind it, so no test sends a real email
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mock } from 'node:test';

export const TEST_API_KEY = 're_test_key_that_is_not_real';
export const TEST_FROM = 'Advisely <no-reply@auth.guc-advisely.com>';
export const TEST_NOTIFY_FROM = 'Advisely <no-reply@notify.guc-advisely.com>';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

// Every email the app handed to Resend, in order: the JSON it posted plus the headers that matter
export const outbox = [];

const delivered = () => Response.json({ id: randomUUID() });
let respond = delivered;

// Call once per test file, before the first request. The key is a fake one on purpose: even if the
// fake fetch were somehow bypassed, Resend would refuse it.
export function mockResend() {
  process.env.RESEND_API_KEY = TEST_API_KEY;
  process.env.EMAIL_FROM = TEST_FROM;
  process.env.EMAIL_FROM_NOTIFY = TEST_NOTIFY_FROM;
  mock.method(globalThis, 'fetch', async (url, options) => {
    // Resend is the only thing in the server that uses fetch; anything else would be a real network call
    assert.equal(String(url), RESEND_EMAILS_URL, `unexpected network call to ${url}`);
    assert.equal(options.method, 'POST');
    outbox.push({
      authorization: options.headers.get('authorization'),
      idempotencyKey: options.headers.get('idempotency-key'),
      ...JSON.parse(options.body),
    });
    return respond();
  });
}

// Runs fn while Resend answers with whatever reply() returns or throws
export async function withResendReply(reply, fn) {
  const previous = respond;
  respond = reply;
  try {
    return await fn();
  } finally {
    respond = previous;
  }
}

// An error answer in Resend's own shape, e.g. resendError(429, 'daily_quota_exceeded', '...')
export const resendError = (statusCode, name, message) => () =>
  Response.json({ statusCode, name, message }, { status: statusCode });

// What fetch does when the network is down
export const networkDown = () => {
  throw new TypeError('fetch failed');
};

export const emailsTo = (address) => outbox.filter((mail) => mail.to === address);

// The 6-digit code in an email, read from its plain-text part the way a user would
export function codeIn(mail) {
  const codes = mail.text.match(/\b\d{6}\b/g) ?? [];
  assert.equal(codes.length, 1, `expected exactly one 6-digit code in the email text, found ${codes.length}`);
  return codes[0];
}
