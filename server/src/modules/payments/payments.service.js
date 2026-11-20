// Service: all business logic; the only file that uses the models
import mongoose from 'mongoose';
import FinancialRecord from './financialRecord.model.js';
import Payment from './payment.model.js';
import DeferredCharge from './deferredCharge.model.js';
import User from '../users/user.model.js';
import Course from '../courses/courses.model.js';
import { NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';
import { renderTablesPdf } from '../../shared/services/pdf.service.js';
import { getNextReference } from '../counters/counters.service.js';
// Importing the extra-hours service also registers its model, which the populates below rely on
import {
  listRejectedForStudent,
  getSettlementContext,
  recordSettlement,
} from '../extra-hours/extra-hours.service.js';
import { debitForExtraHours, findMyWalletBalance } from '../wallet/wallet.service.js';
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
  hasInvoice,
  installmentLabel,
  settleRefusal,
  formatInvoiceDate,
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

    // 4. Find matching financial records from ExtraHoursRequest (by reference or _id)
    const ExtraHoursModel = mongoose.models[EXTRA_HOURS_REQUEST_MODEL];
    let matchedExtraHoursReqIds = [];
    if (ExtraHoursModel) {
      const extraConditions = [{ reference: regex }];
      if (mongoose.Types.ObjectId.isValid(term)) {
        extraConditions.push({ _id: new mongoose.Types.ObjectId(term) });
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

  return {
    ...record,
    items: formattedItems,
    statusLabel: statusLabel(record.status),
    settlementLabel: settlementLabel(record.settlementOption),
    totalEGP: toEGP(record.totalAmount),
    formattedTotal: formatEGP(record.totalAmount),
    payment: paidPayment || latestPayment,
    payments,
    deferredCharge: deferredCharge || null,
  };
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

// Req 90: pay now is confirmed the first time the student pays (wallet) or opens a card checkout.
// From then on the bill is Awaiting Payment and can no longer be moved to the installment.
async function confirmPayNow(record, actor, session) {
  if (record.status !== 'awaiting_payment_choice') return record;
  const updated = await moveBill(record, 'awaiting_payment', {
    settlementOption: 'pay_now',
    actor,
    note: SETTLEMENT_NOTES.pay_now,
    session,
  });
  await syncRequest(
    record.extraHoursRequest,
    { settlementOption: 'pay_now', settlementStatus: 'awaiting_payment', actor, note: 'Settlement choice: Pay now' },
    session
  );
  return updated;
}

const choiceRefusal = (status) =>
  status === 'awaiting_payment_choice'
    ? null
    : `Settlement option cannot be changed once out of Awaiting Payment Choice (current status: ${status})`;

/**
 * Req 90: Advising student chooses how to settle an approved request.
 * - pay_now: the bill becomes Awaiting Payment (paying is req 91)
 * - next_installment: the amount is added to the next installment (req 92, deferToNextInstallment)
 * The request stays Awaiting Payment Choice until one option is confirmed.
 */
export async function chooseSettlementOption(idOrRef, settlementOption, user) {
  if (settlementOption === 'next_installment') return deferToNextInstallment(idOrRef, user);

  const billId = await resolveOwnBillId(idOrRef, user);
  let extraHoursRequest = null;
  await transaction(async (session) => {
    const { record } = await loadForSettlement(billId, session, choiceRefusal);
    await confirmPayNow(record, actorOf(user), session);
    extraHoursRequest = await getSettlementContext(record.extraHoursRequest, { session });
  });

  return {
    message: 'Pay now confirmed. Pay with your wallet or by card to activate the extra hours.',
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
  let charge;
  let extraHoursRequest;

  await transaction(async (session) => {
    const { record, context } = await loadForSettlement(billId, session, (status) =>
      settleRefusal(status, 'next_installment')
    );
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
    await moveBill(record, 'deferred', { settlementOption: 'next_installment', actor, note, session });
    extraHoursRequest = await syncRequest(
      record.extraHoursRequest,
      { settlementOption: 'next_installment', settlementStatus: 'deferred', actor, note },
      session
    );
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
 * debit leaves everything as it was (including the choice: the student can still defer).
 */
export async function payWithWallet(idOrRef, user) {
  const billId = await resolveOwnBillId(idOrRef, user);
  const actor = actorOf(user);
  let wallet;
  let payment;

  await transaction(async (session) => {
    const loaded = await loadForSettlement(billId, session, (status) => settleRefusal(status, 'pay_now'));
    const record = await confirmPayNow(loaded.record, actor, session);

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
    await moveBill(record, 'paid', { settlementOption: 'pay_now', actor, note, session });
    await syncRequest(
      record.extraHoursRequest,
      { settlementOption: 'pay_now', settlementStatus: 'paid', actor, note },
      session
    );
  });

  return {
    message: `${formatEGP(payment.amount)} was paid from your wallet (${payment.reference}). Your extra hours are now active.`,
    financialRecord: await getFinancialRecordDetails(billId, user),
    wallet,
  };
}

// ---------- Card payments of a bill (called by the gateway module) ----------

// Opening a card checkout for a bill confirms pay now (req 90). The amount is the bill's total,
// never one sent by the browser. → { financialRecord, amount }
export async function prepareBillCheckout(user, idOrRef) {
  const billId = await resolveOwnBillId(idOrRef, user);
  let amount;
  await transaction(async (session) => {
    const { record } = await loadForSettlement(billId, session, (status) => settleRefusal(status, 'pay_now'));
    amount = record.totalAmount;
    await confirmPayNow(record, actorOf(user), session);
  });
  return { financialRecord: billId, amount };
}

// An approved card payment pays its bill, inside the gateway's transaction (which marks it paid)
export async function settleBillByGateway(payment, user, { session }) {
  const record = await FinancialRecord.findById(payment.financialRecord).session(session);
  if (!record) throw new NotFoundError('Financial record not found');
  if (record.status !== 'awaiting_payment') {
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
// Payment, so the student can try again (req 93).
export async function recordBillPaymentFailure(payment, user) {
  const record = await FinancialRecord.findById(payment.financialRecord).select('extraHoursRequest').lean();
  if (!record) return;
  await recordSettlement(record.extraHoursRequest, {
    settlementStatus: 'failed',
    actor: actorOf(user),
    note: `Card payment ${payment.reference} failed: ${payment.failureReason}`,
  });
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

// ---------- Invoices (Payment history, req 97) ----------

/**
 * A settled bill's invoice as a PDF. The checks run before anything is streamed, so a refused
 * invoice is an ordinary JSON error. → { filename, render(stream) }
 */
export async function buildInvoicePdf(idOrRef, user) {
  const record = await getFinancialRecordDetails(idOrRef, user);
  if (!hasInvoice(record.status)) {
    throw new ConflictError('An invoice is issued once the bill is paid or added to an installment');
  }

  const paid = record.payments.find((p) => p.status === 'paid') ?? null;
  const charge = record.deferredCharge;
  const student = record.student ?? {};
  const term = termName(record.extraHoursRequest?.term);

  const details = [
    ['Invoice no.', record.reference],
    ['Issued', formatInvoiceDate(paid?.paidAt ?? charge?.createdAt ?? record.updatedAt)],
    ['Billed to', `${student.fullName ?? '—'} (${student.studentId ?? '—'})`],
    ['Email', student.gucEmail ?? '—'],
    term && ['Term', term],
    ['Status', statusLabel(record.status)],
  ].filter(Boolean);

  const summary = [
    ['Total', formatEGP(record.totalAmount)],
    ['Settlement', settlementLabel(record.settlementOption)],
  ];
  if (paid) {
    summary.push(
      ['Paid with', paid.method === 'wallet' ? 'Wallet balance' : 'Card (sandbox gateway)'],
      ['Payment reference', paid.reference],
      ['Paid on', formatInvoiceDate(paid.paidAt)]
    );
    if (paid.gateway?.transactionRef) summary.push(['Gateway transaction', paid.gateway.transactionRef]);
    if (paid.refund) {
      summary.push([
        'Refunded',
        `${formatEGP(paid.refund.amount)} on ${formatInvoiceDate(paid.refund.at)} (${paid.refund.reference})`,
      ]);
    }
  }
  if (charge) {
    summary.push(
      ['Deferred charge', charge.reference],
      ['Added to', charge.installmentLabel],
      ['Charge status', charge.status.charAt(0).toUpperCase() + charge.status.slice(1)]
    );
    if (charge.cancelled?.reason) summary.push(['Cancelled', charge.cancelled.reason]);
  }

  const doc = {
    title: `Invoice ${record.reference}`,
    subtitle: 'Extra credit hours · German University in Cairo',
    details,
    tables: [
      {
        heading: 'Charges',
        columns: [
          { header: 'Course', key: 'code', width: 70 },
          { header: 'Name', key: 'name', width: 185 },
          { header: 'Credit hours', key: 'hours', width: 60 },
          { header: 'Price per hour', key: 'price', width: 90 },
          { header: 'Subtotal', key: 'subtotal', width: 90 },
        ],
        rows: record.items.map((item) => ({
          code: item.courseCode,
          name: item.course?.name ?? '—',
          hours: String(item.creditHours),
          price: formatEGP(item.pricePerHour),
          subtotal: formatEGP(item.subtotal),
        })),
      },
    ],
    summary,
  };

  return { filename: `invoice-${record.reference}.pdf`, render: (stream) => renderTablesPdf(stream, doc) };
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
    const amount = `${toEGP(r.totalAmount).toFixed(2)}`;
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
    { header: 'Reference', key: 'reference', width: 65 },
    { header: 'Student ID', key: 'studentId', width: 55 },
    { header: 'Student name', key: 'studentName', width: 80 },
    { header: 'Settlement', key: 'settlement', width: 70 },
    { header: 'Ref (Tx/Def)', key: 'relatedRef', width: 65 },
    { header: 'Status', key: 'status', width: 80 },
    { header: 'Amount', key: 'amount', width: 45 },
    { header: 'Date', key: 'date', width: 35 },
  ];

  const summaryPairs = [
    ['Total Records', String(summary.count)],
    ['Total Amount', summary.formattedTotal],
  ];

  renderTablesPdf(stream, {
    title: 'Extra-Hours Financial Records',
    subtitle: `Generated on ${new Date().toISOString().slice(0, 10)}`,
    details: filterDetails,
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

// One new pending attempt. A checkout the student left open for the same purpose can no longer be
// finished from the page that started it, so it is closed as cancelled first.
// financialRecord: the bill an extra-hours checkout pays (none for a top-up)
export async function createGatewayPayment({ studentId, purpose, amount, financialRecord, provider, sessionId, attemptNo = 1 }) {
  const abandoned = { student: studentId, purpose, method: 'gateway', status: 'pending' };
  if (financialRecord) abandoned.financialRecord = financialRecord;
  await Payment.updateMany(abandoned, { $set: { status: 'cancelled', failureReason: 'Checkout abandoned' } });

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
  return payment.toObject();
}

// pending -> paid, with the provider's transaction reference. Null when the payment was no longer
// pending, so two answers for one checkout can never both win.
export function markGatewayPaymentPaid(paymentId, transactionRef, { session } = {}) {
  return Payment.findOneAndUpdate(
    { _id: paymentId, status: 'pending' },
    { $set: { status: 'paid', paidAt: new Date(), 'gateway.transactionRef': transactionRef } },
    { returnDocument: 'after', session }
  ).lean();
}

// pending -> failed or cancelled, with the reason. Null when the payment was no longer pending.
export function closeGatewayPayment(paymentId, status, failureReason) {
  return Payment.findOneAndUpdate(
    { _id: paymentId, status: 'pending' },
    { $set: { status, failureReason } },
    { returnDocument: 'after' }
  ).lean();
}
