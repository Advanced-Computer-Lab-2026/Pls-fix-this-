// Controller: reads the request, calls the service, sends the response
import * as service from './calendar-sync.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const getStatus = asyncHandler(async (req, res) => {
  const calendar = await service.getStatus(req.user.id, req.query.termId);
  res.json({ calendar });
});

export const connect = asyncHandler(async (req, res) => {
  res.json(await service.startConnect(req.user.id, req.body.termId));
});

// Google sends the browser here after the consent screen; the student goes back to /schedule
export const callback = asyncHandler(async (req, res) => {
  const { redirectTo } = await service.completeConnect(req.query);
  res.redirect(redirectTo);
});

export const sync = asyncHandler(async (req, res) => {
  const result = await service.syncSchedule(req.user.id, req.body.termId);
  res.json({ sync: result });
});

export const disconnect = asyncHandler(async (req, res) => {
  res.json(await service.disconnect(req.user.id));
});
