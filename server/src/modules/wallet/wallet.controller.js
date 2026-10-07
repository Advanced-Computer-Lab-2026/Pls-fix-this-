// Controller: reads the request, calls the service, sends the response
import * as walletService from './wallet.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const getMyWallet = asyncHandler(async (req, res) => {
  // Extract the student ID from the authenticated token
  const walletData = await walletService.getMyWalletHistory(req.user._id);
  res.json(walletData);
});