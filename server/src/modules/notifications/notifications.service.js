import { Notification } from './notifications.model.js';
import { NotFoundError } from '../../core/errors/AppError.js'; 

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
// Creates one in-app notification for a user. Other modules call this from their services
// (e.g. extra-hours decisions, req 87); Team 1's notify() can replace it when the event types are agreed.
export async function notifyUser(userId, { title, message }) {
  return Notification.create({ user: userId, title, message });
}