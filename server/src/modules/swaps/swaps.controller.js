// Controller: reads the request, calls the service, sends the response
import * as service from './swaps.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// Req 35
export const submitSwapRequest = asyncHandler(async (req, res) => {
  const request = await service.submitSwapRequest(req.user, req.body);
  res.status(201).json({ request });
});
