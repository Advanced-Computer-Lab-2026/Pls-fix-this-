import * as service from './users.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const getMyProfile = asyncHandler(async (req, res) => {
  const profile = await service.getProfile(req.user.id);
  res.json({ profile });
});

export const listAccounts = asyncHandler(async (req, res) => {
  res.json(await service.listAccounts(req.query));
});

export const updateAccountStatus = asyncHandler(async (req, res) => {
  const user = await service.updateAccountStatus(req.params.id, req.body.isActive);
  res.json({ user });
});