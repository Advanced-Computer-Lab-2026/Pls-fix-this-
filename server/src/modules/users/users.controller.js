import * as service from './users.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const updateAccountStatus = asyncHandler(async (req, res) => {
  const user = await service.updateAccountStatus(req.params.id, req.body.isActive);
  res.json({ user });
});