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

export const otherSide = (side) => (side === 'student' ? 'advisor' : 'student');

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
    senderId: message.sender,
    mine: same(message.sender, userId),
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

// The text of the one "new messages" notification of a conversation
export function messageNotification(senderName, unreadCount, lastBody) {
  return {
    title: `New message${unreadCount === 1 ? '' : 's'} from ${senderName}`,
    message: `${unreadCount} unread message${unreadCount === 1 ? '' : 's'}: “${previewOf(lastBody)}”`,
  };
}
