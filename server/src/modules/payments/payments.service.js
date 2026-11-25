// Service: all business logic; the only file that uses the models
import mongoose from 'mongoose';
import FinancialRecord from './financialRecord.model.js';
import Payment from './payment.model.js';
import DeferredCharge from './deferredCharge.model.js';
import User from '../users/user.model.js';
import Course from '../courses/courses.model.js';
import { NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';
import { notifyStudent } from '../notifications/notifications.service.js';
import { removeMandatoryCourse } from '../advisingSchedules/advisingSchedules.service.js';
import { renderTablesPdf, renderReceiptDocumentPdf } from '../../shared/services/pdf.service.js';
import { getNextReference } from '../counters/counters.service.js';
// Importing the extra-hours service also registers its model, which the populates below rely on
import {
  listRejectedForStudent,
  getSettlementContext,
  recordSettlement,
  cancelApprovedRequest,
} from '../extra-hours/extra-hours.service.js';
import {
  debitForExtraHours,
  findMyWalletBalance,
  creditRefund,
  findPaymentLedgerReference,
} from '../wallet/wallet.service.js';
import {
  buildDateBounds,
  statusLabel,
  settlementLabel,
  formatEGP,
  toEGP,
  summarizeRecords,
  UNSETTLED_STATUSES,
  SETTLED_STATUSES,
  SETTLEMENT_NOTES,
  canPayNow,
  canDefer,
  installmentLabel,
  settleRefusal,
  formatInvoiceDate,
  documentKind,
  DOCUMENT_TITLES,
  paymentMethodLabel,
  refundRefusal,
  cancelDeferralRefusal,
  reversalNotification,
  REVERSAL_NOTIFICATION_TYPES,
  settlementNotification,
} from './payments.rules.js';
import { EXTRA_HOURS_REQUEST_MODEL } from '../../core/utils/schemaHelpers.js';

// The extra-hours request a bill is for, with its term (shown on the bill, the invoice and the
// deferred charge)
const REQUEST_POPULATE = {
  path: 'extraHoursRequest',
  select: 'decision decisionNote decidedAt term',
  populate: { path: 'term', select: 'season academicYear' },
};

const termName = (term) => (term?.season ? `${term.season} ${term.academicYear}` : null);

/**
 * Builds the MongoDB filter object for list and export
 */
async function buildFilter({ search, status, settlementOption, startDate, endDate, dateFrom, dateTo }) {
  const filter = {};

  // Status filter (Req 100)
  if (status) {
    filter.status = status;
  }

  // Settlement option filter (Req 100)
  if (settlementOption) {
    filter.settlementOption = settlementOption;
  }

  // Date range filter (Req 100)
  const from = startDate || dateFrom;
  const to = endDate || dateTo;
  const dateBounds = buildDateBounds(from, to);
  if (dateBounds) {
    filter.createdAt = dateBounds;
  }

  // Search filter (Req 99)
  if (search && search.trim()) {
    const term = search.trim();
    const regex = new RegExp(term, 'i');

    // 1. Find matching student IDs from users
    const matchedUsers = await User.find({
      role: 'student',
      $or: [
        { studentId: regex },
        { fullName: regex },
        { gucEmail: regex },
      ],
    }).select('_id');
    const studentIds = matchedUsers.map((u) => u._id);

    // 2. Find matching financial records from Payment transactions
    const matchedPayments = await Payment.find({
      $or: [
        { reference: regex },
        { 'gateway.transactionRef': regex },
        { 'refund.reference': regex },
      ],
    }).select('financialRecord');
    // A wallet top-up is a payment with no bill
    const paymentRecordIds = matchedPayments.map((p) => p.financialRecord).filter(Boolean);

    // 3. Find matching financial records from DeferredCharge
    const matchedCharges = await DeferredCharge.find({
      reference: regex,
    }).select('financialRecord');
    const chargeRecordIds = matchedCharges.map((c) => c.financialRecord);

    // 4. Find matching financial records from ExtraHoursRequest (by _id or reference)
    const ExtraHoursModel = mongoose.models[EXTRA_HOURS_REQUEST_MODEL];
    let matchedExtraHoursReqIds = [];
    if (ExtraHoursModel) {
      const extraConditions = [{ reference: regex }];
      if (mongoose.Types.ObjectId.isValid(term)) {
        extraConditions.push({ _id: new mongoose.Types.ObjectId(term) });
      }
      // If the term is a hex string (e.g. partial request ID like last 6 hex characters), match using $where or string conversion
      if (/^[0-9a-fA-F]{3,24}$/.test(term)) {
        extraConditions.push({
          $expr: {
            $regexMatch: {
              input: { $toString: '$_id' },
              regex: term,
              options: 'i',
            },
          },
        });
      }
      const matchedExtraReqs = await ExtraHoursModel.find({
        $or: extraConditions,
      }).select('_id');
      matchedExtraHoursReqIds = matchedExtraReqs.map((r) => r._id);
    }

    // 5. Combine search conditions
    const orConditions = [
      { reference: regex },
      { student: { $in: studentIds } },
      { _id: { $in: [...paymentRecordIds, ...chargeRecordIds] } },
    ];

    if (matchedExtraHoursReqIds.length) {
      orConditions.push({ extraHoursRequest: { $in: matchedExtraHoursReqIds } });
    }

    if (mongoose.Types.ObjectId.isValid(term)) {
      orConditions.push({ extraHoursRequest: new mongoose.Types.ObjectId(term) });
      orConditions.push({ _id: new mongoose.Types.ObjectId(term) });
    }

    filter.$or = orConditions;
  }

  return filter;
}

/**
 * Attaches associated Payment and DeferredCharge reference info to financial records
 */
async function attachRelatedReferences(records) {
  if (!records.length) return [];
  const recordIds = records.map((r) => r._id);

  const [payments, charges] = await Promise.all([
    Payment.find({ financialRecord: { $in: recordIds } })
      .sort({ createdAt: -1 })
      .lean(),
    DeferredCharge.find({ financialRecord: { $in: recordIds } })
      .lean(),
  ]);

  const paymentByRecord = new Map();
  for (const p of payments) {
    // Keep first (newest) or paid payment
    if (!paymentByRecord.has(String(p.financialRecord)) || p.status === 'paid') {
      paymentByRecord.set(String(p.financialRecord), p);
    }
  }

  const chargeByRecord = new Map();
  for (const c of charges) {
    chargeByRecord.set(String(c.financialRecord), c);
  }

  return records.map((record) => {
    const p = paymentByRecord.get(String(record._id));
    const c = chargeByRecord.get(String(record._id));

    let transactionReference = null;
    let deferredChargeReference = null;
    let relevantDate = record.createdAt;

    if (p) {
      transactionReference = p.gateway?.transactionRef || p.reference;
      if (p.paidAt) relevantDate = p.paidAt;
    }
    if (c) {
      deferredChargeReference = c.reference;
    }

    return {
      ...record,
      transactionReference,
      deferredChargeReference,
      paymentMethod: p?.method ?? null,
      paymentStatus: p?.status ?? null,
      deferredStatus: c?.status ?? null,
      relevantDate,
    };
  });
}

/**
 * Req 98, 99, 100: List and filter extra-hours financial records
 */
export async function listFinancialRecords(queryParams = {}) {
  const { page = 1, limit = 20 } = queryParams;
  const filter = await buildFilter(queryParams);

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [rawRecords, total] = await Promise.all([
    FinancialRecord.find(filter)
      .populate('student', 'fullName gucEmail studentId major currentSemester academicStanding')
      .populate('items.course', 'code name creditHours')
      .populate('extraHoursRequest', 'reference requestedHours status')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    FinancialRecord.countDocuments(filter),
  ]);

  const financialRecords = await attachRelatedReferences(rawRecords);

  return {
    financialRecords,
    total,
    page: pageNum,
    limit: limitNum,
    totalPages: Math.ceil(total / limitNum) || 1,
  };
}

/**
 * Helper: Creates a financial record (the bill) for an approved extra-hours request
 */
export async function createFinancialRecordForApprovedRequest(extraHoursRequestOrId, actor = null) {
  let request = extraHoursRequestOrId;
  if (typeof request === 'string' || request instanceof mongoose.Types.ObjectId) {
    const ExtraHoursModel = mongoose.models[EXTRA_HOURS_REQUEST_MODEL];
    if (ExtraHoursModel) {
      request = await ExtraHoursModel.findById(request).populate('courses.course').lean();
    }
  }

  if (!request) {
    throw new NotFoundError('Extra-hours request not found');
  }

  const existing = await FinancialRecord.findOne({ extraHoursRequest: request._id });
  if (existing) {
    return existing;
  }

  const reference = await getNextReference('FIN');

  // Build items in piasters (1 EGP = 100 piasters)
  const items = (request.courses || []).map((c) => {
    const isRepeated = Boolean(c.isRepeated);
    const priceEGP = isRepeated ? 1000 : 800;
    const pricePerHour = priceEGP * 100;
    const creditHours = c.creditHours || 1;
    const subtotal = creditHours * pricePerHour;
    return {
      course: c.course?._id || c.course,
      courseCode: c.courseCode || c.course?.code || '—',
      creditHours,
      pricePerHour,
      subtotal,
    };
  });

  const totalAmount = items.reduce((sum, it) => sum + it.subtotal, 0);

  const initialStatus = 'awaiting_payment_choice';
  const statusHistory = [
    {
      from: null,
      to: initialStatus,
      at: new Date(),
      actor: actor || (request.decidedBy ? {
        userId: request.decidedBy.userId,
        name: request.decidedBy.name,
        email: request.decidedBy.email,
        role: request.decidedBy.role,
      } : undefined),
      note: request.decisionNote || 'Created upon Coordinator approval',
    },
  ];

  try {
    return await FinancialRecord.create({
      reference,
      extraHoursRequest: request._id,
      student: request.student?._id || request.student,
      items,
      totalAmount,
      settlementOption: null,
      status: initialStatus,
      statusHistory,
    });
  } catch (err) {
    // Two pages opened at once both found no bill: the unique index kept one, so use that one
    if (err.code === 11000) return FinancialRecord.findOne({ extraHoursRequest: request._id });
    throw err;
  }
}

// Bills are created on first read for requests approved before bills were created at approval:
// any approved request of this student without a bill gets one here
async function syncApprovedBills(studentId) {
  const ExtraHoursModel = mongoose.models[EXTRA_HOURS_REQUEST_MODEL];
  const approvedRequests = await ExtraHoursModel.find({ student: studentId, decision: 'Approved' }).lean();
  const billed = await FinancialRecord.find({ extraHoursRequest: { $in: approvedRequests.map((r) => r._id) } })
    .select('extraHoursRequest')
    .lean();
  const hasBill = new Set(billed.map((r) => String(r.extraHoursRequest)));

  for (const request of approvedRequests) {
    if (hasBill.has(String(request._id))) continue;
    try {
      await createFinancialRecordForApprovedRequest(request);
    } catch (err) {
      console.error(`Failed to create financial record for request ${request._id}:`, err);
    }
  }
}

/**
 * Req 88: List Coordinator-approved extra-hours requests / bills for an advising student
 */
export async function getMyApprovedRecords(currentUser) {
  if (!currentUser || currentUser.role !== 'student') {
    throw new ForbiddenError('Only students can view their approved extra-hours requests');
  }

  const userId = currentUser._id || currentUser.id;

  await syncApprovedBills(userId);

  const rawRecords = await FinancialRecord.find({ student: userId })
    .populate('student', 'fullName gucEmail studentId major currentSemester academicStanding')
    .populate('items.course', 'code name creditHours')
    .populate('extraHoursRequest', 'reference requestedHours status decision decisionNote')
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  const records = await attachRelatedReferences(rawRecords);

  return records.map((record) => ({
    ...record,
    statusLabel: statusLabel(record.status),
    settlementLabel: settlementLabel(record.settlementOption),
    totalEGP: toEGP(record.totalAmount),
    formattedTotal: formatEGP(record.totalAmount),
    items: (record.items || []).map((item) => ({
      ...item,
      pricePerHourEGP: toEGP(item.pricePerHour),
      subtotalEGP: toEGP(item.subtotal),
      formattedPricePerHour: formatEGP(item.pricePerHour),
      formattedSubtotal: formatEGP(item.subtotal),
    })),
  }));
}

/**
 * Req 101 & Req 88: View extra-hours financial record details
 * - Staff (Coordinator/Administrator) can view any record (Req 101)
 * - Advising Student can view their own record (Req 88)
 */
export async function getFinancialRecordDetails(idOrRef, currentUser = null) {
  const isObjectId = mongoose.Types.ObjectId.isValid(idOrRef);
  const query = isObjectId ? { _id: idOrRef } : { reference: idOrRef };

  const findRecord = (filter) =>
    FinancialRecord.findOne(filter)
      .populate('student', 'fullName gucEmail studentId major currentSemester academicStanding')
      .populate('items.course', 'code name creditHours')
      .populate(REQUEST_POPULATE)
      .lean();

  let record = await findRecord(query);

  if (!record && isObjectId) {
    // idOrRef may be the extra-hours request's id
    record = await findRecord({ extraHoursRequest: idOrRef });

    // An approved request without a bill yet gets one, but only for its own student or staff
    if (!record) {
      const context = await getSettlementContext(idOrRef);
      const isStaff = ['coordinator', 'administrator'].includes(currentUser?.role);
      const isOwner = context && String(context.student) === String(currentUser?._id || currentUser?.id);
      if (context?.decision === 'Approved' && (!currentUser || isStaff || isOwner)) {
        const created = await createFinancialRecordForApprovedRequest(idOrRef);
        return getFinancialRecordDetails(created._id, currentUser);
      }
    }
  }

  if (!record) {
    throw new NotFoundError('Financial record not found');
  }

  // Access control check (Req 88 & Req 101)
  if (currentUser) {
    const isStaff = ['coordinator', 'administrator'].includes(currentUser.role);
    if (!isStaff) {
      if (currentUser.role === 'student') {
        const studentRecordId = String(record.student?._id || record.student);
        const currentUserId = String(currentUser._id || currentUser.id);
        if (studentRecordId !== currentUserId) {
          throw new ForbiddenError('You can only view your own extra-hours requests');
        }
      } else {
        throw new ForbiddenError('Access denied');
      }
    }
  }

  // Load related payments and deferred charges
  const [payments, deferredCharge] = await Promise.all([
    Payment.find({ financialRecord: record._id })
      .sort({ createdAt: -1 })
      .lean(),
    DeferredCharge.findOne({ financialRecord: record._id })
      .lean(),
  ]);

  const latestPayment = payments[0] || null;
  const paidPayment = payments.find((p) => p.status === 'paid') || null;

  const formattedItems = (record.items || []).map((item) => ({
    ...item,
    pricePerHourEGP: toEGP(item.pricePerHour),
    subtotalEGP: toEGP(item.subtotal),
    formattedPricePerHour: formatEGP(item.pricePerHour),
    formattedSubtotal: formatEGP(item.subtotal),
  }));

  // Req 94: a card payment's transaction is the gateway's; a wallet payment's is its wallet entry (WTX-)
  let transactionReference = null;
  if (paidPayment) {
    transactionReference =
      paidPayment.method === 'wallet'
        ? await findPaymentLedgerReference(paidPayment._id)
        : paidPayment.gateway?.transactionRef ?? null;
  }
  const kind = documentKind(record.status);

  return {
    ...record,
    items: formattedItems,
    statusLabel: statusLabel(record.status),
    settlementLabel: settlementLabel(record.settlementOption),
    totalEGP: toEGP(record.totalAmount),
    formattedTotal: formatEGP(record.totalAmount),
    payment: paidPayment || latestPayment,
    paidPayment,
    payments,
    deferredCharge: deferredCharge || null,
    transactionReference,
    // Req 94: 'receipt' (paid), 'deferral' (deferred-payment confirmation) or null (not settled)
    document: kind ? { kind, title: DOCUMENT_TITLES[kind] } : null,
  };
}

// The student hears about their bill (req 117). notifyStudent only logs a failure, so the payment,
// deferral or reversal already saved stands.
const courseCodesOf = (record) => record.items.map((item) => item.courseCode).join(', ');

function notifySettlement(record, kind, details) {
  const { type, ...notification } = settlementNotification(kind, { courses: courseCodesOf(record), ...details });
  return notifyStudent(record.student, type, notification);
}

// ---------- Settling a bill: reqs 88, 90, 91 (wallet; the card is in the gateway module), 92 ----------
// Every step moves the bill and its extra-hours request together, inside one transaction, and only
// from the status the bill was read in: two clicks (or two tabs) can never both settle it.

const NOT_APPROVED = 'This extra-hours request is no longer approved, so it cannot be settled';

const actorOf = (user) => ({ userId: user.id, name: user.name, email: user.email, role: user.role });

const transaction = (work) => mongoose.connection.transaction(work);

// The id of the student's own bill, found by its id, its FIN- reference or its request's id. An
// approved request that has no bill yet gets one (only for its own student).
async function resolveOwnBillId(idOrRef, user) {
  const isId = mongoose.Types.ObjectId.isValid(idOrRef);
  const query = isId ? { $or: [{ _id: idOrRef }, { extraHoursRequest: idOrRef }] } : { reference: idOrRef };
  let record = await FinancialRecord.findOne(query).select('student').lean();

  if (!record && isId) {
    const context = await getSettlementContext(idOrRef);
    if (context?.decision === 'Approved' && String(context.student) === String(user.id)) {
      record = await createFinancialRecordForApprovedRequest(idOrRef);
    }
  }
  if (!record) throw new NotFoundError('Financial record not found');
  if (String(record.student) !== String(user.id)) {
    throw new ForbiddenError('You can only settle your own extra-hours requests');
  }
  return record._id;
}

// The bill inside the transaction, refused when `refusal(status)` gives a reason or when its request
// is no longer approved. Returns the bill (a document) and its request's context (term).
async function loadForSettlement(billId, session, refusal) {
  const record = await FinancialRecord.findById(billId).session(session);
  if (!record) throw new NotFoundError('Financial record not found');
  const reason = refusal(record.status);
  if (reason) throw new ConflictError(reason);
  const context = await getSettlementContext(record.extraHoursRequest, { session });
  if (context?.decision !== 'Approved') throw new ConflictError(NOT_APPROVED);
  return { record, context };
}

// One status change of the bill, recorded in its statusHistory. Only applies if the bill is still in
// the status it was read in.
async function moveBill(record, to, { settlementOption, actor, note, session }) {
  const updated = await FinancialRecord.findOneAndUpdate(
    { _id: record._id, status: record.status },
    {
      $set: { status: to, settlementOption },
      $push: { statusHistory: { from: record.status, to, at: new Date(), actor, note } },
    },
    { returnDocument: 'after', session }
  );
  if (!updated) throw new ConflictError('This bill changed in the meantime. Reload the page and try again.');
  return updated;
}

// The same step on the extra-hours request (Team 2's statusHistory, req 95)
async function syncRequest(requestId, step, session) {
  const request = await recordSettlement(requestId, step, { session });
  if (!request) throw new ConflictError(NOT_APPROVED);
  return request;
}

// A bill that is paid or deferred closes its open card checkouts, so none of them can pay it later
function cancelOpenCheckouts(record, reason, session) {
  return Payment.updateMany(
    { financialRecord: record._id, method: 'gateway', status: 'pending' },
    { $set: { status: 'cancelled', failureReason: reason } },
    { session }
  );
}

/**
 * Req 90: Advising student chooses how to settle an approved request.
 * - pay_now: nothing changes yet. The bill stays Awaiting Payment Choice until it is paid (req 91),
 *   and the student may still choose the next installment until then.
 * - next_installment: the amount is added to the next installment (req 92, deferToNextInstallment)
 */
export async function chooseSettlementOption(idOrRef, settlementOption, user) {
  if (settlementOption === 'next_installment') return deferToNextInstallment(idOrRef, user);

  const billId = await resolveOwnBillId(idOrRef, user);
  const { record } = await loadForSettlement(billId, null, (status) => settleRefusal(status, 'pay_now'));
  const extraHoursRequest = await getSettlementContext(record.extraHoursRequest);

  return {
    message: 'Pay with your wallet or by card to activate the extra hours. Until it is paid, you can still add it to your next installment.',
    financialRecord: await getFinancialRecordDetails(billId, user),
    extraHoursRequest,
  };
}

/**
 * Req 92: the student confirms the amount goes on their next university installment. This creates an
 * outstanding deferred charge (DEF-) and activates the hours at once (the request becomes Deferred,
 * which counts as active). Nothing is charged to the wallet or the gateway.
 */
export async function deferToNextInstallment(idOrRef, user) {
  const billId = await resolveOwnBillId(idOrRef, user);
  const actor = actorOf(user);
  let bill;
  let charge;
  let extraHoursRequest;

  await transaction(async (session) => {
    const { record, context } = await loadForSettlement(billId, session, (status) =>
      settleRefusal(status, 'next_installment')
    );
    bill = record;
    const reference = await getNextReference('DEF', { session });
    [charge] = await DeferredCharge.create(
      [
        {
          reference,
          financialRecord: record._id,
          student: record.student,
          amount: record.totalAmount,
          installmentLabel: installmentLabel(context.term?.name),
          status: 'pending',
        },
      ],
      { session }
    );
    const note = `${SETTLEMENT_NOTES.next_installment} (${reference})`;
    await cancelOpenCheckouts(record, `Added to the next installment (${reference})`, session);
    await moveBill(record, 'deferred', { settlementOption: 'next_installment', actor, note, session });
    extraHoursRequest = await syncRequest(
      record.extraHoursRequest,
      { settlementOption: 'next_installment', settlementStatus: 'deferred', actor, note },
      session
    );
  });

  await notifySettlement(bill, 'deferred', {
    amount: charge.amount,
    reference: charge.reference,
    installment: charge.installmentLabel,
  });

  return {
    message: `${formatEGP(charge.amount)} was added as ${charge.reference} to: ${charge.installmentLabel}. Your extra hours are now active.`,
    financialRecord: await getFinancialRecordDetails(billId, user),
    extraHoursRequest,
  };
}

/**
 * Req 91 (wallet): pays the whole bill from the wallet. The wallet must be active and hold at least the
 * amount (no split payments). Debit, payment, bill and request move in one transaction, so a failed
 * debit leaves the bill Awaiting Payment Choice (the student can still defer).
 */
export async function payWithWallet(idOrRef, user) {
  const billId = await resolveOwnBillId(idOrRef, user);
  const actor = actorOf(user);
  let bill;
  let wallet;
  let payment;

  await transaction(async (session) => {
    const { record } = await loadForSettlement(billId, session, (status) => settleRefusal(status, 'pay_now'));
    bill = record;

    const reference = await getNextReference('PAY', { session });
    [payment] = await Payment.create(
      [
        {
          reference,
          purpose: 'extra_hours',
          financialRecord: record._id,
          student: record.student,
          method: 'wallet',
          amount: record.totalAmount,
          status: 'paid',
          paidAt: new Date(),
        },
      ],
      { session }
    );
    wallet = await debitForExtraHours(
      record.student,
      {
        paymentId: payment._id,
        paymentReference: reference,
        financialRecordId: record._id,
        extraHoursRequestId: record.extraHoursRequest,
        amount: record.totalAmount,
        description: `Extra hours ${record.reference}`,
      },
      { session }
    );
    const note = `Paid from wallet (${reference})`;
    await cancelOpenCheckouts(record, `Paid from wallet (${reference})`, session);
    await moveBill(record, 'paid', { settlementOption: 'pay_now', actor, note, session });
    await syncRequest(
      record.extraHoursRequest,
      { settlementOption: 'pay_now', settlementStatus: 'paid', actor, note },
      session
    );
  });

  await notifySettlement(bill, 'paid', { amount: payment.amount, reference: payment.reference, method: 'wallet' });

  return {
    message: `${formatEGP(payment.amount)} was paid from your wallet (${payment.reference}). Your extra hours are now active.`,
    financialRecord: await getFinancialRecordDetails(billId, user),
    wallet,
  };
}

// ---------- Card payments of a bill (called by the gateway module) ----------

// A card checkout can be opened while the bill is Awaiting Payment Choice. Opening it confirms
// nothing (req 90): only a successful payment does. The amount is the bill's total, never one sent by
// the browser. → { financialRecord, amount }
export async function prepareBillCheckout(user, idOrRef) {
  const billId = await resolveOwnBillId(idOrRef, user);
  const { record } = await loadForSettlement(billId, null, (status) => settleRefusal(status, 'pay_now'));
  return { financialRecord: billId, amount: record.totalAmount };
}

// An approved card payment pays its bill, inside the gateway's transaction (which marks it paid)
export async function settleBillByGateway(payment, user, { session }) {
  const record = await FinancialRecord.findById(payment.financialRecord).session(session);
  if (!record) throw new NotFoundError('Financial record not found');
  if (!canPayNow(record.status)) {
    throw new ConflictError(`This bill is already ${statusLabel(record.status).toLowerCase()}`);
  }
  const actor = actorOf(user);
  const note = `Paid by card (${payment.reference})`;
  await moveBill(record, 'paid', { settlementOption: 'pay_now', actor, note, session });
  await syncRequest(
    record.extraHoursRequest,
    { settlementOption: 'pay_now', settlementStatus: 'paid', actor, note },
    session
  );
}

// A declined card payment shows as Failed in the request's history (req 95). The bill stays Awaiting
// Payment Choice, so the student can try again (req 93) or choose the next installment.
export async function recordBillPaymentFailure(payment, user) {
  const record = await FinancialRecord.findById(payment.financialRecord).select('extraHoursRequest student items').lean();
  if (!record) return;
  await recordSettlement(record.extraHoursRequest, {
    settlementStatus: 'failed',
    actor: actorOf(user),
    note: `Card payment ${payment.reference} failed: ${payment.failureReason}`,
  });
  await notifySettlement(record, 'failed', { amount: payment.amount, reference: payment.reference, reason: payment.failureReason });
}

// Req 117: an approved card payment of a bill, told to its student once the gateway's transaction
// has committed (settleBillByGateway runs inside it, so it cannot notify itself)
export async function notifyBillPaidByGateway(payment) {
  const record = await FinancialRecord.findById(payment.financialRecord).select('student items').lean();
  if (!record) return;
  await notifySettlement(record, 'paid', { amount: payment.amount, reference: payment.reference, method: 'gateway' });
}

// ---------- Req 88: the student's payment requests ----------

function toPaymentRequest(record, failure) {
  const request = record.extraHoursRequest;
  const term = termName(request?.term);
  return {
    id: record._id,
    reference: record.reference,
    status: record.status,
    statusLabel: statusLabel(record.status),
    settlementOption: record.settlementOption,
    term: term ? { id: request.term._id, name: term } : null,
    items: record.items.map((item) => ({
      courseCode: item.courseCode,
      courseName: item.course?.name ?? null,
      creditHours: item.creditHours,
      pricePerHour: item.pricePerHour,
      subtotal: item.subtotal,
    })),
    creditHours: record.items.reduce((sum, item) => sum + item.creditHours, 0),
    totalAmount: record.totalAmount,
    currency: 'EGP',
    approvedAt: request?.decidedAt ?? record.createdAt,
    decisionNote: request?.decisionNote ?? null,
    installmentLabel: installmentLabel(term),
    canPayNow: canPayNow(record.status),
    canDefer: canDefer(record.status),
    lastFailure: failure
      ? { reference: failure.reference, reason: failure.failureReason ?? null, at: failure.updatedAt }
      : null,
  };
}

/**
 * Req 88: what the student still has to settle (approved requests waiting for a choice or a payment,
 * each with its courses, credit hours, price per hour, subtotals and total), the requests the
 * Coordinator rejected (read-only), and the wallet balance the Pay now dialog offers.
 * Amounts are in piasters.
 */
export async function getMyPaymentRequests(user) {
  await syncApprovedBills(user.id);

  const [records, rejected, wallet] = await Promise.all([
    FinancialRecord.find({ student: user.id, status: { $in: UNSETTLED_STATUSES } })
      .populate('items.course', 'code name')
      .populate(REQUEST_POPULATE)
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
    listRejectedForStudent(user.id),
    findMyWalletBalance(user.id),
  ]);

  // A request cancelled after approval waits for staff (req 102), not for the student
  const open = records.filter((record) => record.extraHoursRequest?.decision === 'Approved');
  const failures = await Payment.find({ financialRecord: { $in: open.map((r) => r._id) }, status: 'failed' })
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  const lastFailure = new Map();
  for (const payment of failures) {
    const key = String(payment.financialRecord);
    if (!lastFailure.has(key)) lastFailure.set(key, payment);
  }

  return {
    // Most recently approved first
    bills: open
      .map((record) => toPaymentRequest(record, lastFailure.get(String(record._id))))
      .sort((a, b) => new Date(b.approvedAt) - new Date(a.approvedAt)),
    rejected: rejected.map(({ cost, ...request }) => ({
      ...request,
      // The extra-hours module prices in pounds; everything here is in piasters
      totalAmount: Math.round(cost.total * 100),
      currency: cost.currency,
    })),
    wallet,
  };
}

// ---------- Req 94: payment receipt or deferred-payment confirmation ----------

const CHARGE_STATUS_LABELS = { pending: 'Outstanding', billed: 'Billed to the installment', cancelled: 'Cancelled' };

/**
 * A settled bill's document as a PDF: a payment receipt for a paid bill (payment method and transaction
 * reference), or a deferred-payment confirmation for a deferred one (installment, amount due and
 * confirmation date), never labelled as a paid receipt. The checks run before anything is streamed,
 * so a refused document is an ordinary JSON error. → { filename, render(stream) }
 */
export async function buildReceiptPdf(idOrRef, user) {
  const record = await getFinancialRecordDetails(idOrRef, user);
  const kind = documentKind(record.status);
  if (!kind) {
    throw new ConflictError('A receipt or confirmation is issued once the bill is paid or added to an installment');
  }

  const student = record.student ?? {};
  const term = termName(record.extraHoursRequest?.term);
  const courses = {
    heading: 'Extra credit hours',
    columns: [
      { header: 'Course', key: 'code', width: 75 },
      { header: 'Course Name', key: 'name', width: 195 },
      { header: 'Credit Hours', key: 'hours', width: 70, align: 'center' },
      { header: 'Price / Hour', key: 'price', width: 85, align: 'right' },
      { header: 'Subtotal', key: 'subtotal', width: 90, align: 'right' },
    ],
    rows: record.items.map((item) => ({
      code: item.courseCode,
      name: item.course?.name ?? '—',
      hours: String(item.creditHours),
      price: formatEGP(item.pricePerHour),
      subtotal: formatEGP(item.subtotal),
    })),
  };

  const studentGroup = {
    title: 'Student Details',
    items: [
      ['Student Name', student.fullName ?? '—'],
      ['Student ID', student.studentId ?? '—'],
      ['GUC Email', student.gucEmail ?? '—'],
      term && ['Academic Term', term],
      ['Financial Ref', record.reference],
    ].filter(Boolean),
  };

  let documentGroup;
  let summary = [];
  let callout = null;
  let badgeText = 'CONFIRMED';
  let badgeTone = 'success';
  let footerNote = null;

  if (kind === 'receipt') {
    const paid = record.paidPayment;
    const isRefunded = Boolean(paid?.refund) || record.status === 'refunded';

    badgeText = isRefunded ? 'REFUNDED' : 'PAID';
    badgeTone = isRefunded ? 'warning' : 'success';

    documentGroup = {
      title: 'Payment Details',
      items: [
        ['Receipt No.', paid?.reference ?? record.reference],
        ['Payment Date', formatInvoiceDate(paid?.paidAt)],
        ['Payment Method', paid ? paymentMethodLabel(paid.method) : '—'],
        ['Transaction Ref', record.transactionReference ?? '—'],
      ],
    };

    summary = [
      ['Amount Paid', formatEGP(paid?.amount ?? record.totalAmount), true],
    ];

    if (paid?.refund) {
      summary.push(
        ['Refunded Amount', `${formatEGP(paid.refund.amount)} to wallet`, true],
        ['Refund Reference', paid.refund.reference],
      );

      callout = {
        tone: 'warning',
        title: `Payment Refunded on ${formatInvoiceDate(paid.refund.at)}`,
        lines: [
          `${formatEGP(paid.refund.amount)} was refunded to the student's wallet (Ref: ${paid.refund.reference}) and the extra-hours request was cancelled.`,
          `Reason for cancellation: ${paid.refund.reason ?? '—'}`,
        ],
      };
    }
  } else {
    const charge = record.deferredCharge;
    const isCancelled = charge?.status === 'cancelled' || record.status === 'deferred_cancelled';
    const amount = formatEGP(charge?.amount ?? record.totalAmount);

    badgeText = isCancelled ? 'CANCELLED' : (CHARGE_STATUS_LABELS[charge?.status] || 'DEFERRED');
    badgeTone = isCancelled ? 'danger' : 'warning';

    documentGroup = {
      title: 'Deferred Charge Details',
      items: [
        ['Confirmation No.', charge?.reference ?? record.reference],
        ['Confirmed On', formatInvoiceDate(charge?.createdAt ?? record.updatedAt)],
        ['Installment', charge?.installmentLabel ?? '—'],
        ['Charge Status', CHARGE_STATUS_LABELS[charge?.status] ?? '—'],
      ],
    };

    if (isCancelled) {
      summary = [
        ['Amount Due', 'None (0.00 EGP)', true],
        ['Cancelled Amount', `${amount} cancelled`, true],
        ['Cancellation Date', formatInvoiceDate(charge?.cancelled?.at)],
      ];

      callout = {
        tone: 'danger',
        title: `Charge Cancelled on ${formatInvoiceDate(charge?.cancelled?.at)}`,
        lines: [
          `This amount (${amount}) is no longer due and was removed from the installment (${charge?.installmentLabel ?? '—'}).`,
          `Reason for cancellation: ${charge?.cancelled?.reason ?? '—'}`,
        ],
      };

      footerNote = 'Notice: Nothing was paid. This extra-hours charge was removed from the designated tuition installment.';
    } else {
      summary = [
        ['Amount Due', amount, true],
        ['Installment', charge?.installmentLabel ?? 'Next Installment'],
      ];

      callout = {
        tone: 'warning',
        title: 'Deferred Payment Notice',
        lines: [
          `This is not a payment receipt: nothing has been paid yet.`,
          `The amount due (${amount}) will be added to tuition installment: ${charge?.installmentLabel ?? '—'}.`,
        ],
      };

      footerNote = 'Notice: This confirmation certifies that extra credit hours have been added to your next tuition installment.';
    }
  }

  const title = DOCUMENT_TITLES[kind];
  const file = kind === 'receipt' ? 'receipt' : 'deferred-payment-confirmation';

  return {
    filename: `${file}-${record.reference}.pdf`,
    render: (stream) =>
      renderReceiptDocumentPdf(stream, {
        title,
        subtitle: 'Advisely Academic Advising System · German University in Cairo',
        badgeText,
        badgeTone,
        metadataGroups: [studentGroup, documentGroup],
        callout,
        table: courses,
        summary,
        footerNote,
      }),
  };
}

// ---------- Req 102: refunding a paid bill or cancelling an unpaid deferred charge ----------
// A Coordinator or an Administrator reverses a settled bill: the money goes back (a refund to the
// wallet, or the deferred charge comes off the next installment), the extra-hours request is
// cancelled (its hours stop counting at once) and its courses are taken out of the student's
// unprocessed schedule (Team 4). Every step is kept in the bill's and the request's history.

const NOT_APPROVED_TO_CANCEL = 'This extra-hours request is no longer approved, so it cannot be cancelled';

// Any bill, by its id, its FIN- reference or its request's id (staff may open every bill)
async function resolveBillId(idOrRef) {
  const isId = mongoose.Types.ObjectId.isValid(idOrRef);
  const query = isId ? { $or: [{ _id: idOrRef }, { extraHoursRequest: idOrRef }] } : { reference: idOrRef };
  const record = await FinancialRecord.findOne(query).select('_id').lean();
  if (!record) throw new NotFoundError('Financial record not found');
  return record._id;
}

// The request's courses taken out of the student's unprocessed schedule (Team 4). A failure here does
// not undo the reversal, which is already saved; it is reported so staff can remove them by hand.
async function revokeScheduleAdditions(request, staff) {
  const removed = [];
  const failed = [];
  for (const course of request?.courses ?? []) {
    try {
      const result = await removeMandatoryCourse(request.student, course.courseCode, staff.id);
      if (result.removed) removed.push(course.courseCode);
    } catch (err) {
      console.error(`Could not remove ${course.courseCode} from the schedule of student ${request.student}: ${err.message}`);
      failed.push(course.courseCode);
    }
  }
  return { removed, failed };
}

// The student hears about it (req 117); a failed notification does not undo the reversal
const notifyReversal = (studentId, kind, details) =>
  notifyStudent(studentId, REVERSAL_NOTIFICATION_TYPES[kind], reversalNotification(kind, details));

/**
 * Req 102: refunds a paid bill to the student's wallet (it is created if they have none, e.g. they paid
 * by card). The refund is recorded on the payment and as a wallet credit, so it can never happen twice.
 * staff: the logged-in Coordinator or Administrator; reason: why (kept in every history)
 */
export async function refundPayment(idOrRef, reason, staff) {
  const billId = await resolveBillId(idOrRef);
  const actor = actorOf(staff);
  let record;
  let refund;
  let wallet;
  let request;

  await transaction(async (session) => {
    record = await FinancialRecord.findById(billId).session(session);
    const payment = await Payment.findOne({ financialRecord: billId, status: 'paid' }).session(session);
    const refusal = refundRefusal(record.status, payment);
    if (refusal) throw new ConflictError(refusal);

    const reference = await getNextReference('RFD', { session });
    wallet = await creditRefund(
      record.student,
      {
        paymentId: payment._id,
        paymentReference: payment.reference,
        refundReference: reference,
        financialRecordId: record._id,
        extraHoursRequestId: record.extraHoursRequest,
        amount: payment.amount,
        actor,
      },
      { session }
    );
    refund = { reference, amount: payment.amount, reason, processedBy: actor, ledgerReference: wallet.ledgerReference, at: new Date() };
    const updated = await Payment.findOneAndUpdate({ _id: payment._id, refund: null }, { $set: { refund } }, { session });
    if (!updated) throw new ConflictError('This payment was already refunded');

    const note = `Refunded ${formatEGP(payment.amount)} to the wallet (${reference}): ${reason}`;
    await moveBill(record, 'refunded', { settlementOption: record.settlementOption, actor, note, session });
    request = await cancelApprovedRequest(record.extraHoursRequest, { settlementStatus: 'refunded', actor, note }, { session });
    if (!request) throw new ConflictError(NOT_APPROVED_TO_CANCEL);
  });

  const schedule = await revokeScheduleAdditions(request, staff);
  await notifyReversal(record.student, 'refund', { amount: refund.amount, courses: courseCodesOf(record), reference: refund.reference, reason });

  return {
    message: `${formatEGP(refund.amount)} was refunded to the student's wallet (${refund.reference}) and the extra-hours request was cancelled.`,
    financialRecord: await getFinancialRecordDetails(billId, staff),
    wallet: { balance: wallet.balance, currency: wallet.currency, ledgerReference: wallet.ledgerReference },
    schedule,
  };
}

/**
 * Req 102: cancels an unpaid deferred charge: it comes off the next installment and nothing is credited
 * to the wallet (nothing was paid). A charge already billed to the installment cannot be cancelled.
 */
export async function cancelDeferredCharge(idOrRef, reason, staff) {
  const billId = await resolveBillId(idOrRef);
  const actor = actorOf(staff);
  let record;
  let charge;
  let request;

  await transaction(async (session) => {
    record = await FinancialRecord.findById(billId).session(session);
    const current = await DeferredCharge.findOne({ financialRecord: billId }).session(session);
    const refusal = cancelDeferralRefusal(record.status, current);
    if (refusal) throw new ConflictError(refusal);

    charge = await DeferredCharge.findOneAndUpdate(
      { _id: current._id, status: 'pending' },
      { $set: { status: 'cancelled', cancelled: { at: new Date(), by: actor, reason } } },
      { returnDocument: 'after', session }
    );
    if (!charge) throw new ConflictError('This deferred charge was already billed or cancelled');

    const note = `Deferred charge ${charge.reference} removed from the next installment: ${reason}`;
    await moveBill(record, 'deferred_cancelled', { settlementOption: record.settlementOption, actor, note, session });
    request = await cancelApprovedRequest(record.extraHoursRequest, { settlementStatus: 'deferred_cancelled', actor, note }, { session });
    if (!request) throw new ConflictError(NOT_APPROVED_TO_CANCEL);
  });

  const schedule = await revokeScheduleAdditions(request, staff);
  await notifyReversal(record.student, 'cancel_deferral', { amount: charge.amount, courses: courseCodesOf(record), reference: charge.reference, reason });

  return {
    message: `Deferred charge ${charge.reference} (${formatEGP(charge.amount)}) was removed from the next installment and the extra-hours request was cancelled.`,
    financialRecord: await getFinancialRecordDetails(billId, staff),
    schedule,
  };
}

/**
 * Req 97: Advising student views combined extra-hours payment and deferred-charge history
 * Each record shows settlement option and status.
 */
export async function getStudentPaymentHistory(currentUser) {
  if (!currentUser || currentUser.role !== 'student') {
    throw new ForbiddenError('Only advising students can view their payment history');
  }

  const userId = currentUser._id || currentUser.id;

  // 1. Fetch all financial records for this student
  // Bills still waiting on the student are on the Payment requests page (req 88), not in the history
  const rawRecords = await FinancialRecord.find({ student: userId, status: { $in: SETTLED_STATUSES } })
    .populate('student', 'fullName gucEmail studentId major currentSemester academicStanding')
    .populate('items.course', 'code name creditHours')
    .populate(REQUEST_POPULATE)
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  // 2. Fetch all deferred charges for this student (including ones not linked to financial records)
  const allDeferredCharges = await DeferredCharge.find({ student: userId })
    .populate('financialRecord')
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  // 3. Fetch all payments for this student
  const allPayments = await Payment.find({ student: userId })
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  // Build lookup maps
  const paymentsByRecord = new Map();
  for (const p of allPayments) {
    const key = String(p.financialRecord);
    if (!paymentsByRecord.has(key)) paymentsByRecord.set(key, []);
    paymentsByRecord.get(key).push(p);
  }
  const deferredByRecord = new Map();
  for (const d of allDeferredCharges) {
    deferredByRecord.set(String(d.financialRecord?._id ?? d.financialRecord), d);
  }

  // 4. Build unified history rows
  const history = rawRecords.map((record) => {
    const recordId = String(record._id);
    const payments = paymentsByRecord.get(recordId) || [];
    const latestPayment = payments[0] || null;
    const paidPayment = payments.find((p) => p.status === 'paid') || null;
    const deferredCharge = deferredByRecord.get(recordId) || null;

    return {
      id: record._id,
      type: record.settlementOption === 'next_installment' ? 'deferred-charge' : 'extra-hours-payment',
      reference: record.reference,
      extraHoursRequest: record.extraHoursRequest,
      items: (record.items || []).map((item) => ({
        courseCode: item.courseCode,
        courseName: item.course?.name ?? null,
        creditHours: item.creditHours,
        pricePerHourEGP: toEGP(item.pricePerHour),
        subtotalEGP: toEGP(item.subtotal),
        formattedPricePerHour: formatEGP(item.pricePerHour),
        formattedSubtotal: formatEGP(item.subtotal),
      })),
      totalAmount: record.totalAmount,
      totalEGP: toEGP(record.totalAmount),
      formattedTotal: formatEGP(record.totalAmount),
      settlementOption: record.settlementOption,
      settlementLabel: settlementLabel(record.settlementOption),
      status: record.status,
      statusLabel: statusLabel(record.status),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      // Payment details (if pay_now)
      payment: paidPayment || latestPayment
        ? {
            reference: (paidPayment || latestPayment).reference,
            method: (paidPayment || latestPayment).method,
            status: (paidPayment || latestPayment).status,
            paidAt: (paidPayment || latestPayment).paidAt ?? null,
            transactionRef: (paidPayment || latestPayment).gateway?.transactionRef ?? null,
          }
        : null,
      // Deferred charge details (if next_installment)
      deferredCharge: deferredCharge
        ? {
            reference: deferredCharge.reference,
            installmentLabel: deferredCharge.installmentLabel,
            status: deferredCharge.status,
            amount: deferredCharge.amount,
            formattedAmount: formatEGP(deferredCharge.amount),
            cancelledReason: deferredCharge.cancelled?.reason ?? null,
          }
        : null,
      // Status history timeline
      statusHistory: (record.statusHistory || []).map((entry) => ({
        from: entry.from,
        to: entry.to,
        fromLabel: entry.from ? statusLabel(entry.from) : null,
        toLabel: statusLabel(entry.to),
        at: entry.at,
        note: entry.note ?? null,
      })),
    };
  });

  return { history };
}

/**
 * Req 127: Export filtered extra-hours financial records as PDF
 */
export async function exportFinancialRecords(queryParams, stream) {
  const filter = await buildFilter(queryParams);

  const rawRecords = await FinancialRecord.find(filter)
    .populate('student', 'fullName gucEmail studentId major currentSemester')
    .populate('items.course', 'code name')
    .populate('extraHoursRequest', 'reference requestedHours status')
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  const records = await attachRelatedReferences(rawRecords);
  const summary = summarizeRecords(records);

  // Build descriptive details header showing which filters were applied
  const filterDetails = [];
  if (queryParams.status) {
    filterDetails.push(['Status filter', statusLabel(queryParams.status)]);
  }
  if (queryParams.settlementOption) {
    filterDetails.push(['Settlement filter', settlementLabel(queryParams.settlementOption)]);
  }
  if (queryParams.startDate || queryParams.dateFrom) {
    filterDetails.push(['Date from', queryParams.startDate || queryParams.dateFrom]);
  }
  if (queryParams.endDate || queryParams.dateTo) {
    filterDetails.push(['Date to', queryParams.endDate || queryParams.dateTo]);
  }
  if (queryParams.search) {
    filterDetails.push(['Search term', queryParams.search]);
  }
  if (!filterDetails.length) {
    filterDetails.push(['Filters', 'All records (unfiltered)']);
  }

  // Format table rows
  const tableRows = records.map((r) => {
    const studentId = r.student?.studentId || '—';
    const studentName = r.student?.fullName || '—';
    const settlement = settlementLabel(r.settlementOption);
    const relatedRef = r.transactionReference || r.deferredChargeReference || '—';
    const status = statusLabel(r.status);
    const amount = `${toEGP(r.totalAmount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`;
    const date = r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '—';

    return {
      reference: r.reference,
      studentId,
      studentName,
      settlement,
      relatedRef,
      status,
      amount,
      date,
    };
  });

  const columns = [
    { header: 'Reference', key: 'reference', width: 85 },
    { header: 'Student ID', key: 'studentId', width: 75 },
    { header: 'Student name', key: 'studentName', width: 140 },
    { header: 'Settlement', key: 'settlement', width: 110 },
    { header: 'Transaction / Def ref', key: 'relatedRef', width: 120 },
    { header: 'Status', key: 'status', width: 110 },
    { header: 'Amount', key: 'amount', width: 95, align: 'right' },
    { header: 'Date', key: 'date', width: 75 },
  ];

  const summaryPairs = [
    ['Total Records', String(summary.count)],
    ['Total Amount', summary.formattedTotal],
  ];

  renderTablesPdf(stream, {
    title: 'Extra-Hours Financial Records Report',
    subtitle: 'Official summary of extra-hours charges, settlements, and payment transactions',
    details: filterDetails,
    landscape: true,
    tables: [
      {
        heading: `Matching Financial Records (${records.length})`,
        columns,
        rows: tableRows,
        footer: records.length === 0 ? 'No records matched the filter criteria.' : undefined,
      },
    ],
    summary: summaryPairs,
  });
}

// ---------- Card gateway payments (used by the gateway module) ----------

// The student's own gateway payment with this PAY- reference
export async function findGatewayPayment(reference, studentId) {
  const payment = await Payment.findOne({ reference, student: studentId, method: 'gateway' }).lean();
  if (!payment) throw new NotFoundError('Checkout not found');
  return payment;
}

// The gateway payment whose provider session (Stripe: the PaymentIntent id) is this one, or null
export function findGatewayPaymentBySession(sessionId) {
  return Payment.findOne({ method: 'gateway', 'gateway.sessionId': sessionId }).lean();
}

// One new pending attempt. A checkout the student left open for the same purpose can no longer be
// finished from the page that started it, so it is closed as cancelled first.
// financialRecord: the bill an extra-hours checkout pays (none for a top-up)
// → { payment, abandonedSessionIds }: the provider sessions of the checkouts it cancelled, so the
// caller can close them at the provider too
export async function createGatewayPayment({ studentId, purpose, amount, financialRecord, provider, sessionId, attemptNo = 1 }) {
  const abandoned = { student: studentId, purpose, method: 'gateway', status: 'pending' };
  if (financialRecord) abandoned.financialRecord = financialRecord;
  const open = await Payment.find(abandoned).select('_id gateway.sessionId').lean();
  let abandonedSessionIds = [];
  if (open.length) {
    await Payment.updateMany(
      { _id: { $in: open.map((p) => p._id) }, status: 'pending' },
      { $set: { status: 'cancelled', failureReason: 'Checkout abandoned' } }
    );
    abandonedSessionIds = open.map((p) => p.gateway?.sessionId).filter(Boolean);
  }

  const reference = await getNextReference('PAY');
  const payment = await Payment.create({
    reference,
    purpose,
    financialRecord,
    student: studentId,
    method: 'gateway',
    amount,
    attemptNo,
    gateway: { provider, sessionId },
  });
  return { payment: payment.toObject(), abandonedSessionIds };
}

// Saves the provider session (Stripe: the PaymentIntent id) a pending attempt is paid through
export function attachGatewaySession(paymentId, sessionId) {
  return Payment.findOneAndUpdate(
    { _id: paymentId, method: 'gateway' },
    { $set: { 'gateway.sessionId': sessionId } },
    { returnDocument: 'after' }
  ).lean();
}

// A payment whose provider money was given back is closed for good (see the gateway's REFUNDED_PREFIX)
const REFUNDED = /^Refunded: /;

// -> paid, with the provider's transaction reference, only from one of fromStatuses (and never once
// refunded). Null when it was not in one of them, so two answers for one checkout can never both win.
// The provider is the judge: a success that arrives after a decline or a closed page is real money.
export function markGatewayPaymentPaid(paymentId, transactionRef, { session, fromStatuses = ['pending'] } = {}) {
  return Payment.findOneAndUpdate(
    { _id: paymentId, status: { $in: fromStatuses }, failureReason: { $not: REFUNDED } },
    {
      $set: { status: 'paid', paidAt: new Date(), 'gateway.transactionRef': transactionRef },
      $unset: { failureReason: 1 },
    },
    { returnDocument: 'after', session }
  ).lean();
}

// -> failed or cancelled, with the reason, only from one of fromStatuses. Null when it was not in one.
export function closeGatewayPayment(paymentId, status, failureReason, fromStatuses = ['pending']) {
  return Payment.findOneAndUpdate(
    { _id: paymentId, status: { $in: fromStatuses } },
    { $set: { status, failureReason } },
    { returnDocument: 'after' }
  ).lean();
}
