// Controller: reads the request, calls the service, sends the response
import * as gatewayService from './gateway.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const createCheckout = asyncHandler(async (req, res) => {
  const result = await gatewayService.createCheckout(req.user, req.body);
  res.status(201).json(result);
});

export const completeCheckout = asyncHandler(async (req, res) => {
  const result = await gatewayService.completeCheckout(req.user, req.params.reference, req.body.outcome);
  res.json(result);
});

export const cancelCheckout = asyncHandler(async (req, res) => {
  const result = await gatewayService.cancelCheckout(req.user, req.params.reference);
  res.json(result);
});
