// Controller: reads the request, calls the service, sends the response
import * as service from './academicTerms.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const createTerm = asyncHandler(async (req, res) => {
  const term = await service.createTerm(req.body);
  res.status(201).json({ term });
});

export const listTerms = asyncHandler(async (req, res) => {
  const terms = await service.listTerms();
  res.json({ terms });
});

export const getTerm = asyncHandler(async (req, res) => {
  const term = await service.getTerm(req.params.id);
  res.json({ term });
});

export const updateTerm = asyncHandler(async (req, res) => {
  const term = await service.updateTerm(req.params.id, req.body);
  res.json({ term });
});
