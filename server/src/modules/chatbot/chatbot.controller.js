// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import { openNdjson, streamHandler } from '../../core/utils/ndjson.js';
import * as service from './chatbot.service.js';

export const sendMessage = asyncHandler(async (req, res) => {
  res.json(await service.sendMessage(req.user, req.body));
});

// The widget's way to ask: one line per step the assistant takes, then the answer (see the service)
export const streamMessage = streamHandler(async (req, res) => {
  const stream = openNdjson(res);
  const result = await service.sendMessage(req.user, req.body, {
    onStep: (step) => stream.send({ type: 'step', ...step }),
  });
  stream.end({ type: 'done', ...result });
});

export const getChat = asyncHandler(async (req, res) => {
  res.json(await service.getChat(req.user, req.params.chatId));
});

export const deleteChat = asyncHandler(async (req, res) => {
  await service.deleteChat(req.user, req.params.chatId);
  res.status(204).end();
});

export const confirmAction = asyncHandler(async (req, res) => {
  res.json(await service.confirmAction(req.user, req.params.actionId, req.body));
});

export const dismissAction = asyncHandler(async (req, res) => {
  res.json(await service.dismissAction(req.user, req.params.actionId));
});
