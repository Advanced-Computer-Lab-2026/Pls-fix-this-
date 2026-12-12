// Service: advisor chat. An advising student and their current advisor chat in one conversation
// per pair; once the advisor changes (reassigned, or a sick-leave cover takes over) the old
// conversation is read-only and the new pair gets its own. Private: only the two of them see it.
import mongoose from 'mongoose';
import { Conversation, Message } from './conversations.model.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { findStudentByStudentId, findStudents, findUserById } from '../users/users.service.js';
import { sendNotificationEmail } from '../../shared/services/email.service.js';
import {
  changeBlocker,
  readOnlyReason,
  chatBlocker,
  coverEndedLines,
  coverStartedLines,
  isActive,
  newMessageEmail,
  previewOf,
  publicMessage,
  sideOf,
} from './conversations.rules.js';

const oid = (id) => new mongoose.Types.ObjectId(String(id));
const DEFAULT_PAGE = 50;

// The other person; a student also with what the advisor's inbox filters on
const person = (user) =>
  user
    ? {
        id: user._id,
        fullName: user.fullName,
        gucEmail: user.gucEmail,
        role: user.role,
        ...(user.role === 'student' && { studentId: user.studentId, major: user.major, semester: user.currentSemester }),
      }
    : null;

// ---------- helpers ----------

// The conversation, if the user is one of its two sides (404 otherwise: it is private)
async function loadOwn(userId, conversationId) {
  const conversation = await Conversation.findById(conversationId).lean();
  const side = conversation && sideOf(conversation, userId);
  if (!side) throw new NotFoundError('Conversation not found');
  return { conversation, side };
}

// Its two people and whether messages can still be sent
async function partiesOf(conversation) {
  const [student, advisor] = await Promise.all([findUserById(conversation.student), findUserById(conversation.advisor)]);
  return { student, advisor, active: Boolean(student && advisor) && isActive(conversation, student, advisor) };
}

// Unread messages for `userId` (sent by the other side, not deleted) per conversation → Map(id → n)
async function unreadByConversation(conversationIds, userId) {
  if (!conversationIds.length) return new Map();
  const rows = await Message.aggregate([
    { $match: { conversation: { $in: conversationIds.map(oid) }, system: { $ne: true }, sender: { $ne: oid(userId) }, readAt: null, deletedAt: null } },
    { $group: { _id: '$conversation', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

// The last message of each conversation → Map(id → message)
async function lastMessages(conversationIds) {
  if (!conversationIds.length) return new Map();
  const rows = await Message.aggregate([
    { $match: { conversation: { $in: conversationIds.map(oid) } } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: '$conversation', message: { $first: '$$ROOT' } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.message]));
}

function summary(conversation, { side, other, active, unread = 0, last = null }, userId) {
  return {
    id: conversation._id,
    with: person(other),
    myRole: side,
    temporary: Boolean(conversation.temporary),
    active,
    readOnlyReason: active ? null : readOnlyReason(side),
    unreadCount: unread,
    lastMessage: last
      ? {
          preview: last.deletedAt ? 'Message deleted' : previewOf(last.body),
          mine: !last.system && String(last.sender) === String(userId),
          system: Boolean(last.system),
          deleted: Boolean(last.deletedAt),
          at: last.createdAt,
        }
      : null,
    lastMessageAt: conversation.lastMessageAt,
    createdAt: conversation.createdAt,
  };
}

// ---------- the inbox ----------

// GET /conversations: the user's conversations, newest activity first, with unread counts
export async function listConversations(user) {
  const conversations = await Conversation.find({ $or: [{ student: user.id }, { advisor: user.id }] })
    .sort({ lastMessageAt: -1, createdAt: -1 })
    .lean();
  const ids = conversations.map((c) => c._id);
  const [unread, last] = await Promise.all([unreadByConversation(ids, user.id), lastMessages(ids)]);

  // The people on the other side: an advisor sees students (one query), a student their advisors
  const students = new Map(
    (await findStudents({ _id: { $in: [...new Set(conversations.map((c) => String(c.student)))].map(oid) } })).map((s) => [String(s._id), s])
  );
  const advisorIds = [...new Set(conversations.map((c) => String(c.advisor)))];
  const advisors = new Map((await Promise.all(advisorIds.map((id) => findUserById(id)))).filter(Boolean).map((a) => [String(a._id), a]));

  return conversations.map((conversation) => {
    const side = sideOf(conversation, user.id);
    const student = students.get(String(conversation.student));
    const advisor = advisors.get(String(conversation.advisor));
    const active = Boolean(student && advisor) && isActive(conversation, student, advisor);
    return summary(
      conversation,
      { side, other: side === 'student' ? advisor : student, active, unread: unread.get(String(conversation._id)) ?? 0, last: last.get(String(conversation._id)) },
      user.id
    );
  });
}

// GET /conversations/unread-count: how many conversations have unread messages (the inbox badge)
export async function countUnreadConversations(user) {
  const conversations = await Conversation.find({ $or: [{ student: user.id }, { advisor: user.id }] }).select('_id').lean();
  const unread = await unreadByConversation(conversations.map((c) => c._id), user.id);
  return { unreadConversations: unread.size };
}

// POST /conversations: opens (or creates) the conversation with the other person: a student with
// their current advisor ({} or { userId }), an advisor with one of their current advising students
// ({ userId } or { studentId })
export async function openConversation(user, { userId, studentId } = {}) {
  const me = await findUserById(user.id);
  let other;
  if (studentId) other = await findStudentByStudentId(studentId);
  else if (userId) other = await findUserById(userId);
  else if (me?.role === 'student') {
    if (!me.advisorId) throw new ForbiddenError('You have no advisor assigned yet');
    other = await findUserById(me.advisorId);
  } else throw new AppError(400, 'Choose the student to message (userId or studentId)');
  if (!other) throw new NotFoundError(studentId ? `No student with ID ${studentId}` : 'User not found');
  const [student, advisor] = me?.role === 'student' ? [me, other] : [other, me];
  const blocker = chatBlocker(student, advisor);
  if (blocker) throw new ForbiddenError(blocker);

  const conversation = await Conversation.findOneAndUpdate(
    { student: student._id, advisor: advisor._id },
    { $setOnInsert: { student: student._id, advisor: advisor._id } },
    { upsert: true, returnDocument: 'after' }
  ).lean();
  const side = sideOf(conversation, user.id);
  const [unread, last] = await Promise.all([unreadByConversation([conversation._id], user.id), lastMessages([conversation._id])]);
  return summary(conversation, { side, other, active: true, unread: unread.get(String(conversation._id)) ?? 0, last: last.get(String(conversation._id)) }, user.id);
}

// Whether this student can message their current advisor, checked without opening (creating) the
// conversation: the students' help assistant calls it before showing a draft to send.
// -> { advisor: { fullName } }, or throws why not (as openConversation would)
export async function checkAdvisorChat(user) {
  const me = await findUserById(user.id);
  if (!me) throw new NotFoundError('User not found');
  if (me.role !== 'student') throw new ForbiddenError('Only students and their advisor can chat');
  if (!me.advisorId) throw new ForbiddenError('You have no advisor assigned yet');
  const advisor = await findUserById(me.advisorId);
  if (!advisor) throw new NotFoundError('User not found');
  const blocker = chatBlocker(me, advisor);
  if (blocker) throw new ForbiddenError(blocker);
  return { advisor: { fullName: advisor.fullName } };
}

// ---------- one conversation ----------

// GET /conversations/:id/messages?before&limit: a page of messages, oldest first, ending just
// before `before` (a date; the newest page without it). Reading does not mark anything seen.
export async function getMessages(user, conversationId, { before, limit = DEFAULT_PAGE } = {}) {
  const { conversation, side } = await loadOwn(user.id, conversationId);
  const { student, advisor, active } = await partiesOf(conversation);
  const filter = { conversation: conversation._id, ...(before && { createdAt: { $lt: new Date(before) } }) };
  const page = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
  const unread = await unreadByConversation([conversation._id], user.id);
  return {
    conversation: summary(conversation, { side, other: side === 'student' ? advisor : student, active, unread: unread.get(String(conversation._id)) ?? 0, last: page[0] }, user.id),
    messages: page.slice(0, limit).reverse().map((m) => publicMessage(m, user.id)),
    hasMore: page.length > limit,
  };
}

// POST /conversations/:id/read: everything the other side sent is now seen (read receipts).
// Allowed in a read-only conversation too.
export async function markConversationRead(user, conversationId) {
  const { conversation } = await loadOwn(user.id, conversationId);
  const result = await Message.updateMany(
    { conversation: conversation._id, system: { $ne: true }, sender: { $ne: oid(user.id) }, readAt: null, deletedAt: null },
    { $set: { readAt: new Date() } }
  );
  return { seen: result.modifiedCount };
}

// POST /conversations/:id/messages { body }: only in an active conversation
export async function sendMessage(user, conversationId, body) {
  const { conversation, side } = await loadOwn(user.id, conversationId);
  const { active, student, advisor } = await partiesOf(conversation);
  if (!active) throw new ConflictError('This conversation is read-only: the advisor is no longer the student’s advisor');

  const message = await Message.create({ conversation: conversation._id, sender: user.id, body });
  await Conversation.updateOne({ _id: conversation._id }, { $set: { lastMessageAt: message.createdAt } });
  // The other side gets an email for every message (in the background: a failed email never fails the send)
  const [sender, recipient] = side === 'student' ? [student, advisor] : [advisor, student];
  emailNewMessage(recipient, sender, message);
  return publicMessage(message.toObject(), user.id);
}

// "You received a message from X on <when>": no message text in the email
async function emailNewMessage(recipient, sender, message) {
  try {
    if (!recipient?.gucEmail) return;
    await sendNotificationEmail({
      to: recipient.gucEmail,
      ...newMessageEmail({ recipient, sender, at: message.createdAt }),
      tags: [{ name: 'category', value: 'advisor_chat' }],
      idempotencyKey: `chat-message-${message._id}`,
    });
  } catch (err) {
    console.error(`Chat email to ${recipient?.gucEmail} failed: ${err.message}`);
  }
}

// The user's own message, checked for being changeable (only until the other side saw it)
async function loadChangeable(user, conversationId, messageId) {
  const { conversation, side } = await loadOwn(user.id, conversationId);
  const message = await Message.findOne({ _id: messageId, conversation: conversation._id }).lean();
  if (!message) throw new NotFoundError('Message not found');
  const { active } = await partiesOf(conversation);
  const blocker = changeBlocker(message, user.id, active);
  if (blocker) throw new AppError(String(message.sender) === String(user.id) ? 409 : 403, blocker);
  return { conversation, message };
}

// The change only applies if the message is still unseen and not deleted at the moment of writing
// (the other side may open the chat in between) → the updated message
async function changeUnseen(message, update) {
  const changed = await Message.findOneAndUpdate(
    { _id: message._id, readAt: null, deletedAt: null },
    { $set: update },
    { returnDocument: 'after' }
  ).lean();
  if (!changed) throw new ConflictError('The message was already seen, so it can no longer be changed');
  return changed;
}

// PATCH /conversations/:id/messages/:messageId { body }
export async function editMessage(user, conversationId, messageId, body) {
  const { message } = await loadChangeable(user, conversationId, messageId);
  const changed = await changeUnseen(message, { body, editedAt: new Date() });
  return publicMessage(changed, user.id);
}

// DELETE /conversations/:id/messages/:messageId: it stays in place as "Message deleted"
export async function deleteMessage(user, conversationId, messageId) {
  const { message } = await loadChangeable(user, conversationId, messageId);
  const changed = await changeUnseen(message, { body: '', deletedAt: new Date() });
  return publicMessage(changed, user.id);
}

// ---------- sick-leave cover (called by the advisor-leaves service) ----------

// A system line at the end of the student–advisor conversation, which is created (marked as a
// temporary advisor's chat) when `cover` is set and skipped otherwise (no chat yet: nothing to say there)
async function addSystemLine(studentId, advisorId, body, cover) {
  const pair = { student: oid(studentId), advisor: oid(advisorId) };
  const conversation = cover
    ? await Conversation.findOneAndUpdate(pair, { $setOnInsert: pair, $set: { temporary: true } }, { upsert: true, returnDocument: 'after' }).lean()
    : await Conversation.findOne(pair).lean();
  if (!conversation) return;
  const message = await Message.create({ conversation: conversation._id, system: true, body });
  await Conversation.updateOne({ _id: conversation._id }, { $set: { lastMessageAt: message.createdAt } });
}

// A cover took these students: each gets a chat with the temporary advisor, opened with a line saying
// so, and their chat with their own advisor (if any) says it is read-only until the advisor is back
export async function startCoverChats(studentIds, { coverId, advisorId, until }) {
  const [cover, advisor] = await Promise.all([findUserById(coverId), findUserById(advisorId)]);
  const lines = coverStartedLines({ cover: cover?.fullName ?? 'Your temporary advisor', advisor: advisor?.fullName ?? 'Your advisor' }, until);
  for (const studentId of studentIds) {
    await addSystemLine(studentId, coverId, lines.coverChat, true);
    await addSystemLine(studentId, advisorId, lines.advisorChat, false);
  }
}

// The leave ended and these students are back with their own advisor: both chats say so
export async function endCoverChats(studentIds, { coverId, advisorId }) {
  const [cover, advisor] = await Promise.all([findUserById(coverId), findUserById(advisorId)]);
  const lines = coverEndedLines({ cover: cover?.fullName ?? 'Your temporary advisor', advisor: advisor?.fullName ?? 'Your advisor' });
  for (const studentId of studentIds) {
    await addSystemLine(studentId, coverId, lines.coverChat, false);
    await addSystemLine(studentId, advisorId, lines.advisorChat, false);
  }
}
