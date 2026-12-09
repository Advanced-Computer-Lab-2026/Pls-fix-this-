// Controller: advisor chat. Reads the request, calls the service, sends the response.
import * as service from './conversations.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  res.json({ conversations: await service.listConversations(req.user) });
});

export const unreadCount = asyncHandler(async (req, res) => {
  res.json(await service.countUnreadConversations(req.user));
});

export const open = asyncHandler(async (req, res) => {
  res.json({ conversation: await service.openConversation(req.user, req.body) });
});

export const messages = asyncHandler(async (req, res) => {
  res.json(await service.getMessages(req.user, req.params.id, req.query));
});

export const markRead = asyncHandler(async (req, res) => {
  res.json(await service.markConversationRead(req.user, req.params.id));
});

export const send = asyncHandler(async (req, res) => {
  res.status(201).json({ message: await service.sendMessage(req.user, req.params.id, req.body.body) });
});

export const edit = asyncHandler(async (req, res) => {
  res.json({ message: await service.editMessage(req.user, req.params.id, req.params.messageId, req.body.body) });
});

export const remove = asyncHandler(async (req, res) => {
  res.json({ message: await service.deleteMessage(req.user, req.params.id, req.params.messageId) });
});
