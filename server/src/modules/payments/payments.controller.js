// Controller: reads the request, calls the service, sends the response
import * as paymentsService from './payments.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export async function listFinancialRecords(req, res) {
  const result = await paymentsService.listFinancialRecords(req.query);
  res.json({
    success: true,
    data: result.financialRecords,
    financialRecords: result.financialRecords,
    pagination: {
      page: result.page,
      limit: result.limit,
      total: result.total,
      totalPages: result.totalPages,
    },
  });
}

export async function getFinancialRecordDetails(req, res) {
  const record = await paymentsService.getFinancialRecordDetails(req.params.id, req.user);
  res.json({
    success: true,
    data: record,
    financialRecord: record,
  });
}

export async function getMyApprovedRecords(req, res) {
  const records = await paymentsService.getMyApprovedRecords(req.user);
  res.json({
    success: true,
    data: records,
    records,
  });
}

export async function chooseSettlementOption(req, res) {
  const result = await paymentsService.chooseSettlementOption(
    req.params.id,
    req.body.settlementOption,
    req.user
  );
  res.json({
    success: true,
    message: result.message,
    data: result.financialRecord,
    financialRecord: result.financialRecord,
    extraHoursRequest: result.extraHoursRequest,
  });
}

// Req 97: Advising student views combined extra-hours payment and deferred-charge history
export async function getStudentPaymentHistory(req, res) {
  const result = await paymentsService.getStudentPaymentHistory(req.user);
  res.json({
    success: true,
    data: result.history,
    history: result.history,
  });
}

export async function exportFinancialRecords(req, res) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="financial-records.pdf"');
  await paymentsService.exportFinancialRecords(req.query, res);
}

// Req 88: the student's payment requests (bills to settle, rejected requests, wallet balance)
export const getMyPaymentRequests = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await paymentsService.getMyPaymentRequests(req.user) });
});

// Req 91: pay a bill from the wallet
export const payWithWallet = asyncHandler(async (req, res) => {
  const result = await paymentsService.payWithWallet(req.params.id, req.user);
  res.json({ success: true, message: result.message, data: result.financialRecord, wallet: result.wallet });
});

// Req 97: a settled bill's invoice as a PDF
export const downloadInvoice = asyncHandler(async (req, res) => {
  const invoice = await paymentsService.buildInvoicePdf(req.params.id, req.user);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${invoice.filename}"`);
  invoice.render(res);
});
