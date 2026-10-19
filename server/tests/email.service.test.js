// Unit tests for the shared email service and the code email template (no database, no real email)
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { sendEmail, sendOtpEmail } from '../src/shared/services/email.service.js';
import { otpEmail } from '../src/shared/emails/otpEmail.js';
import { AppError } from '../src/core/errors/AppError.js';
import { DEFAULT_AUTH_FROM } from '../src/config/email.js';
import { withEnv } from './helpers/authFixtures.js';
import {
  TEST_API_KEY,
  TEST_FROM,
  TEST_NOTIFY_FROM,
  codeIn,
  mockResend,
  networkDown,
  outbox,
  resendError,
  withResendReply,
} from './helpers/emailFixtures.js';

const SEND_FAILED = 'We could not send the email. Please try again later';
const TO = 'delivered@resend.dev';
const message = { to: TO, subject: 'Hello', html: '<p>Hello</p>', text: 'Hello' };

// Everything printed while fn runs, as one string, so a test can check what was and was not logged
async function logsDuring(t, fn) {
  const log = t.mock.method(console, 'log', () => {});
  const error = t.mock.method(console, 'error', () => {});
  await fn();
  return [...log.mock.calls, ...error.mock.calls].map((call) => call.arguments.map(String).join(' ')).join('\n');
}

// A 503 with the one message the client is allowed to see
async function assertSendFails(promise) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof AppError, `expected an AppError, got ${err}`);
    assert.equal(err.status, 503);
    assert.equal(err.message, SEND_FAILED);
    return true;
  });
}

before(() => mockResend());
after(() => mock.restoreAll());

describe('otpEmail template', () => {
  const mail = otpEmail({ code: '482913', ttlMinutes: 10 });

  it('returns a subject, an HTML part and a plain-text part', () => {
    assert.deepEqual(Object.keys(mail).sort(), ['html', 'subject', 'text']);
    assert.equal(mail.subject, 'Your Advisely password reset code');
  });

  it('puts the code and its lifetime in both parts, and keeps the code out of the subject', () => {
    for (const part of [mail.html, mail.text]) {
      assert.ok(part.includes('482913'), 'the code is missing');
      assert.ok(part.includes('expires in 10 minutes'), 'the lifetime is missing');
      assert.ok(part.includes('Advisely'), 'the brand name is missing');
    }
    assert.equal(mail.subject.includes('482913'), false);
    assert.equal(codeIn(mail), '482913');
  });

  it('states the lifetime it is given', () => {
    assert.ok(otpEmail({ code: '482913', ttlMinutes: 3 }).text.includes('expires in 3 minutes'));
  });

  it('uses inline styles only, with no stylesheet, script, image or link', () => {
    assert.match(mail.html, /style="/);
    assert.doesNotMatch(mail.html, /<style|<link|<script|<img|<a\s/i);
  });
});

describe('sendEmail', () => {
  it('posts the email to Resend with the configured key and sender, and returns its id', async (t) => {
    const sentBefore = outbox.length;
    let id;
    const logs = await logsDuring(t, async () => {
      id = await sendEmail({ ...message, tags: [{ name: 'category', value: 'test' }] });
    });

    assert.match(id, /^[0-9a-f-]{36}$/);
    assert.equal(outbox.length, sentBefore + 1);
    assert.deepEqual(outbox.at(-1), {
      authorization: `Bearer ${TEST_API_KEY}`,
      idempotencyKey: null,
      from: TEST_FROM,
      to: TO,
      subject: 'Hello',
      html: '<p>Hello</p>',
      text: 'Hello',
      tags: [{ name: 'category', value: 'test' }],
    });
    assert.ok(logs.includes(id), 'the Resend id was not logged');
  });

  it('passes an idempotency key on as a header', async (t) => {
    await logsDuring(t, () => sendEmail({ ...message, idempotencyKey: 'otp/123' }));
    assert.equal(outbox.at(-1).idempotencyKey, 'otp/123');
  });

  const failures = [
    ['Resend rejects the API key', resendError(403, 'invalid_api_key', 'API key is invalid'), 'invalid_api_key'],
    [
      'the daily quota is used up',
      resendError(429, 'daily_quota_exceeded', 'You have reached your daily email sending quota'),
      'daily_quota_exceeded',
    ],
    ['Resend answers with something that is not JSON', () => new Response('<html>Bad gateway</html>', { status: 502 }), 'application_error'],
    ['the network is down', networkDown, 'application_error'],
  ];

  for (const [name, reply, logged] of failures) {
    it(`throws a 503 with a generic message when ${name}, and logs the cause`, async (t) => {
      const logs = await logsDuring(t, () => withResendReply(reply, () => assertSendFails(sendEmail(message))));
      assert.ok(logs.includes(`Email not sent (${logged})`), `the cause was not logged:\n${logs}`);
    });
  }

  it('throws a 503 without calling Resend when RESEND_API_KEY is not set', async (t) => {
    const sentBefore = outbox.length;
    const logs = await logsDuring(t, () => withEnv('RESEND_API_KEY', '', () => assertSendFails(sendEmail(message))));
    assert.equal(outbox.length, sentBefore, 'Resend was called');
    assert.ok(logs.includes('RESEND_API_KEY and EMAIL_FROM must be set'));
  });

  it('sends from the auth domain when EMAIL_FROM is not set', async (t) => {
    await logsDuring(t, () => withEnv('EMAIL_FROM', '', () => sendEmail(message)));
    assert.equal(outbox.at(-1).from, DEFAULT_AUTH_FROM);
  });

  it('sends from the sender it is given instead of EMAIL_FROM', async (t) => {
    await logsDuring(t, () => sendEmail({ ...message, from: TEST_NOTIFY_FROM }));
    assert.equal(outbox.at(-1).from, TEST_NOTIFY_FROM);
  });

  it('never logs the API key', async (t) => {
    const logs = await logsDuring(t, async () => {
      await sendEmail(message);
      await withResendReply(resendError(403, 'invalid_api_key', 'API key is invalid'), () =>
        assertSendFails(sendEmail(message))
      );
    });
    assert.equal(logs.includes(TEST_API_KEY), false);
  });
});

describe('sendOtpEmail', () => {
  it('sends the code email to the address, tagged as a password reset', async (t) => {
    await logsDuring(t, () => sendOtpEmail(TO, '482913'));
    const mail = outbox.at(-1);
    assert.equal(mail.to, TO);
    assert.equal(mail.from, TEST_FROM);
    assert.equal(mail.subject, 'Your Advisely password reset code');
    assert.equal(codeIn(mail), '482913');
    assert.ok(mail.html.includes('482913'));
    assert.deepEqual(mail.tags, [{ name: 'category', value: 'password_reset' }]);
  });

  it('never logs the code, whether the send works or fails', async (t) => {
    const logs = await logsDuring(t, async () => {
      await sendOtpEmail(TO, '482913');
      await withResendReply(networkDown, () => assertSendFails(sendOtpEmail(TO, '482913')));
    });
    assert.equal(logs.includes('482913'), false, 'the code was logged');
  });
});
