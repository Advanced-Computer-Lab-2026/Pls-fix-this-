// Controller: reads the request, calls the service, sends the response
import * as service from './academicTerms.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const createTerm = asyncHandler(async (req, res) => {
  const term = await service.createTerm(req.body);
  res.status(201).json({ term });
});
