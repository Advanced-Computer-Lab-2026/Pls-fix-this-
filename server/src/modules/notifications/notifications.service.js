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