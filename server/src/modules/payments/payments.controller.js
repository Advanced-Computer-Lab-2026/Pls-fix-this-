// Controller: reads the request, calls the service, sends the response
import * as paymentsService from './payments.service.js';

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
