import { Notification } from './notifications.model.js';
import { NotFoundError } from '../../core/errors/AppError.js';
import { findStudents } from '../users/users.service.js';
import {
  GENERAL_NOTIFICATION_TYPE,
  isRelevantForStudent,
  isStudentNotificationType,
} from './notifications.rules.js';

export async function getNotifications(userId) {
  // Return notifications sorted by newest first
  return await Notification.find({ user: userId }).sort({ createdAt: -1 });
}

export async function markAsRead(userId, notificationId) {
  const notification = await Notification.findOne({ _id: notificationId, user: userId });

  if (!notification) {
    throw new NotFoundError('Notification not found or access denied');
  }

  notification.read = true;
  await notification.save();

  return notification;
}

// Creates one in-app notification for any user. Staff events (e.g. a new extra-hours request for the
// Coordinator) use this; student events go through notifyStudent below.
export async function notifyUser(userId, { title, message, type = GENERAL_NOTIFICATION_TYPE }) {
  return Notification.create({ user: userId, type, title, message });
}

/**
 * Req 117: tells students about an event of theirs. type is one of STUDENT_NOTIFICATION_TYPES; a
 * student whose type the event is not for (e.g. an advising student and a swap) gets nothing.
 * Every caller has already saved its action, so a failure here is logged and never thrown: the
 * action must not fail because its notification did. An unknown type is a programming error and
 * does throw. → the notifications created
 */
export async function notifyStudents(studentIds, type, { title, message }) {
  if (!isStudentNotificationType(type)) throw new Error(`Unknown student notification type: ${type}`);
  const ids = [...new Set(studentIds.filter(Boolean).map(String))];
  if (!ids.length) return [];

  try {
    const students = await findStudents({ _id: { $in: ids } });
    const recipients = students.filter((student) => isRelevantForStudent(type, student));
    if (!recipients.length) return [];
    return await Notification.insertMany(
      recipients.map((student) => ({ user: student._id, type, title, message }))
    );
  } catch (err) {
    console.error(`Notification "${type}" for ${ids.length} student(s) failed: ${err.message}`);
    return [];
  }
}

// The same for one student → the notification, or null when none was sent
export async function notifyStudent(studentId, type, content) {
  const [notification] = await notifyStudents([studentId], type, content);
  return notification ?? null;
}

// Advisor chat: one notification per conversation. Replaces the user's previous one for it while
// that is still unread (so new messages don't pile up and it moves to the top); a read one stays
// as history. → the new notification
export async function replaceNotification(previousId, userId, { title, message, type = GENERAL_NOTIFICATION_TYPE }) {
  if (previousId) await Notification.deleteOne({ _id: previousId, user: userId, read: false });
  return Notification.create({ user: userId, type, title, message });
}

// Marks one of the user's notifications read, if it exists (nothing to report otherwise)
export async function markReadIfExists(userId, notificationId) {
  if (!notificationId) return;
  await Notification.updateOne({ _id: notificationId, user: userId }, { $set: { read: true } });
}

// Removes one of the user's notifications while it is unread (what it announced no longer exists)
export async function removeUnreadNotification(userId, notificationId) {
  if (!notificationId) return;
  await Notification.deleteOne({ _id: notificationId, user: userId, read: false });
}
