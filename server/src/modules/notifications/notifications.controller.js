import * as service from './notifications.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const getNotifications = asyncHandler(async (req, res) => {
  const notifications = await service.getNotifications(req.user._id);
  res.json({ notifications });
});

export const markAsRead = asyncHandler(async (req, res) => {
  const notification = await service.markAsRead(req.user._id, req.params.id);
  res.json({ notification });
});