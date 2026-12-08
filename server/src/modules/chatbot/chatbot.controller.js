// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as service from './chatbot.service.js';

export const sendMessage = asyncHandler(async (req, res) => {
  res.json(await service.sendMessage(req.user, req.body));
});

export const getChat = asyncHandler(async (req, res) => {
  res.json(await service.getChat(req.user, req.params.chatId));
});

export const deleteChat = asyncHandler(async (req, res) => {
  await service.deleteChat(req.user, req.params.chatId);
  res.status(204).end();
});
