// Rules: advisor chat. Pure functions only.

export const MAX_MESSAGE_LENGTH = 2000;
const PREVIEW_LENGTH = 80;

// An id, or a populated document's id
const idOf = (v) => (v && typeof v === 'object' && v._id ? v._id : v);
const same = (a, b) => idOf(a) != null && idOf(b) != null && String(idOf(a)) === String(idOf(b));

// Which side of the conversation a user is: 'student', 'advisor', or null (not theirs: private)
export function sideOf(conversation, userId) {
  if (same(conversation.student, userId)) return 'student';
  if (same(conversation.advisor, userId)) return 'advisor';
  return null;
}

// Can these two chat? Only an active advising student and their current advisor (also active).
// student / advisor: { _id, role, studentType, advisorId, isActive } → null, or why not
export function chatBlocker(student, advisor) {
  if (!student || student.role !== 'student') return 'Only students and their advisor can chat';
  if (student.studentType !== 'advising') return 'Only advising students have an advisor to chat with';
  if (!advisor || advisor.role !== 'advisor') return 'Only students and their advisor can chat';
  if (!same(student.advisorId, advisor._id)) return `${advisor.fullName ?? 'This advisor'} is not this student's current advisor`;
  if (student.isActive === false || advisor.isActive === false) return 'This account is deactivated';
  return null;
}

// A conversation is active (messages can be sent, edited, deleted) only while its advisor is still
// the student's current advisor; otherwise it is read-only history
export const isActive = (conversation, student, advisor) => chatBlocker(student, advisor) === null
  && same(conversation.student, student._id) && same(conversation.advisor, advisor._id);

// Why a read-only conversation is read-only, worded for the side reading it
export const readOnlyReason = (side) => (side === 'student'
  ? 'This advisor is no longer your advisor, so this conversation is read-only.'
  : 'This student is no longer your advisee, so this conversation is read-only.');

// Can this user edit or delete this message? Only its sender, only until the other side has seen
// it, never once deleted, and only in an active conversation → null, or why not
export function changeBlocker(message, userId, active) {
  if (!same(message.sender, userId)) return 'You can only change your own messages';
  if (message.deletedAt) return 'This message was deleted';
  if (message.readAt) return 'The message was already seen, so it can no longer be changed';
  if (!active) return 'This conversation is read-only: the advisor is no longer the student\'s advisor';
  return null;
}

// A message as it is sent to a client: a deleted one keeps its place but not its text
export function publicMessage(message, userId) {
  const deleted = Boolean(message.deletedAt);
  return {
    id: message._id,
    conversationId: message.conversation,
    senderId: message.sender ?? null,
    system: Boolean(message.system),
    mine: !message.system && same(message.sender, userId),
    body: deleted ? '' : message.body,
    deleted,
    edited: Boolean(message.editedAt) && !deleted,
    seen: Boolean(message.readAt),
    seenAt: message.readAt ?? null,
    createdAt: message.createdAt,
    editedAt: message.editedAt ?? null,
  };
}

// A short one-line preview of a message's text
export function previewOf(body) {
  const line = String(body ?? '').replace(/\s+/g, ' ').trim();
  return line.length > PREVIEW_LENGTH ? `${line.slice(0, PREVIEW_LENGTH - 1)}…` : line;
}

// The system lines of a sick-leave cover, in the chat with the temporary advisor and in the one with
// the student's own advisor. names: { cover, advisor } (full names); until: the expected return date
const day = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export function coverStartedLines({ cover, advisor }, until) {
  return {
    coverChat: `${cover} is your temporary advisor while ${advisor} is on sick leave${until ? ` (expected back ${day(until)})` : ''}. You can message ${cover} here.`,
    advisorChat: `${advisor} is on sick leave, so this chat is read-only for now. Message your temporary advisor, ${cover}, instead.`,
  };
}

export function coverEndedLines({ cover, advisor }) {
  return {
    coverChat: `${advisor} is back as your advisor, so ${cover}'s temporary advising has ended and this chat is now read-only.`,
    advisorChat: `${advisor} is back. You can message them here again.`,
  };
}

// ---------- the email about a new message: who sent it and when, never what it says ----------

const BRAND = 'Advisely';
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// "Wednesday 9 December 2026 at 6:57 PM" in Cairo time
export function cairoDateTime(at) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year} at ${parts.hour}:${parts.minute} ${parts.dayPeriod.toUpperCase()}`;
}

// recipient / sender: { fullName, role, studentId }; at: when it was sent → { subject, text, html }
export function newMessageEmail({ recipient, sender, at }) {
  const from = sender.role === 'student'
    ? `your student ${sender.fullName}${sender.studentId ? ` (${sender.studentId})` : ''}`
    : `your advisor ${sender.fullName}`;
  const title = `New message from ${sender.fullName}`;
  const paragraphs = [
    `Dear ${recipient.fullName},`,
    `You received a message from ${from} on ${cairoDateTime(at)}.`,
    `Sign in to ${BRAND} and open Messages to read it.`,
  ];
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center">
          <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border-radius:8px;">
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 24px;font-size:20px;font-weight:bold;">${BRAND}</p>
                <p style="margin:0 0 16px;font-size:18px;font-weight:bold;">${escapeHtml(title)}</p>
                ${paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:24px;">${escapeHtml(p)}</p>`).join('\n                ')}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  return { subject: title, text: `${title}\n\n${paragraphs.join('\n\n')}\n\n${BRAND}\n`, html };
}
