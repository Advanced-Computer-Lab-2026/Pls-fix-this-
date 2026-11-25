// Req 13: email an advisor when they are added to or removed from the advising system.
// Called by addAdvisor / removeAdvisor in service.js AFTER the change is saved.

import { sendNotificationEmail } from '../../shared/services/email.service.js';

const SITE_URL = 'https://advisely.site';

// Any text that comes from users must be escaped before it goes into email HTML
const escapeHtml = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const formatDate = (date) =>
  date.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo',
  });

function wrap(heading, bodyHtml) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; color: #222;">
      <h2 style="color: #1a3c6e;">${heading}</h2>
      ${bodyHtml}
      <p style="margin-top: 24px; font-size: 14px; line-height: 22px; color: #52606d;">Sincerely,<br/><strong>Pls-fix-this- team</strong></p>
    </div>`;
}

function buildAddedEmail(advisor, performedBy, date) {
  const name = escapeHtml(advisor.fullName);
  const by = performedBy?.name ? ` by ${escapeHtml(performedBy.name)}` : '';

  return {
    subject: 'You have been added to the advising system',
    html: wrap('You have been added as an advisor', `
      <p>Dear ${name},</p>
      <p>You were added as an advisor in the GUC advising system${by} on ${formatDate(date)}.</p>
      <p>You can now log in with your GUC email.</p>
      <p><a href="${SITE_URL}" style="color: #1a3c6e;">Go to Advisely</a></p>`),
    text: `Dear ${advisor.fullName}, you were added as an advisor in the GUC advising system${
      performedBy?.name ? ` by ${performedBy.name}` : ''} on ${formatDate(date)}. You can now log in with your GUC email at ${SITE_URL}.\n\nSincerely,\nPls-fix-this- team\n`,
  };
}

function buildRemovedEmail(advisor, performedBy, date) {
  const name = escapeHtml(advisor.fullName);
  const by = performedBy?.name ? ` by ${escapeHtml(performedBy.name)}` : '';

  return {
    subject: 'You have been removed from the advising system',
    html: wrap('You have been removed as an advisor', `
      <p>Dear ${name},</p>
      <p>You were removed from the GUC advising system${by} on ${formatDate(date)}.</p>
      <p>Your previous actions stay in the schedule activity history.
         Please contact the coordinator if you think this is a mistake.</p>`),
    text: `Dear ${advisor.fullName}, you were removed from the GUC advising system${
      performedBy?.name ? ` by ${performedBy.name}` : ''} on ${formatDate(date)}. Your previous actions stay in the schedule activity history. Please contact the coordinator if you think this is a mistake.\n\nSincerely,\nPls-fix-this- team\n`,
  };
}

// sendEmail throws a 503 AppError when Resend fails. An email problem must never
// undo or block adding/removing the advisor, so it is caught here and reported back.
async function send(advisor, email, type) {
  if (!advisor?.gucEmail) {
    return { sent: false, reason: 'Advisor has no GUC email' };
  }

  try {
    const id = await sendNotificationEmail({
      to: advisor.gucEmail,
      subject: email.subject,
      html: email.html,
      text: email.text,
      tags: [{ name: 'category', value: 'notification' }, { name: 'type', value: type }],
    });
    return { sent: true, id };
  } catch (err) {
    console.error(`Email "${type}" to ${advisor.gucEmail} failed: ${err.message}`);
    return { sent: false, reason: err.message };
  }
}

// One email per event, never in a loop over many advisors (shared 100/day limit)
export const notifyAdvisorAdded = (advisor, performedBy) =>
  send(advisor, buildAddedEmail(advisor, performedBy, new Date()), 'advisor_added');

export const notifyAdvisorRemoved = (advisor, performedBy) =>
  send(advisor, buildRemovedEmail(advisor, performedBy, new Date()), 'advisor_removed');