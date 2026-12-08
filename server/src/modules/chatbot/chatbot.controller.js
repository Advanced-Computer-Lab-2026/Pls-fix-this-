// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as service from './chatbot.service.js';

export const sendMessage = asyncHandler(async (req, res) => {
  res.json(await service.sendMessage(req.user, req.body));
});

export const getConversation = asyncHandler(async (req, res) => {
  res.json(await service.getConversation(req.user));
});

export const resetConversation = asyncHandler(async (req, res) => {
  await service.resetConversation(req.user);
  res.status(204).end();
});
