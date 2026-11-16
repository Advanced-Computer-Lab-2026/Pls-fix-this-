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
import {
  buildDateBounds,
  statusLabel,
  settlementLabel,
  formatEGP,
  toEGP,
  summarizeRecords,
} from './payments.rules.js';
import { EXTRA_HOURS_REQUEST_MODEL } from '../../core/utils/schemaHelpers.js';

// Ensure ExtraHoursRequest model is registered to prevent MissingSchemaError if Team 2 hasn't loaded yet.
// The subdocument shape matches extra-hours.model.js exactly so createFinancialRecordForApprovedRequest
// can read courseCode, creditHours, and isRepeated from each course entry.
if (!mongoose.models[EXTRA_HOURS_REQUEST_MODEL]) {
  const requestedCourseStub = new mongoose.Schema(
    {
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
      courseCode: String,
      courseName: String,
      creditHours: Number,
      isRepeated: Boolean,
    },
    { _id: false }
  );
  mongoose.model(
    EXTRA_HOURS_REQUEST_MODEL,
    new mongoose.Schema(
      {
        reference: String,
        student: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm' },
        courses: { type: [requestedCourseStub], default: [] },
        decision: { type: String, default: 'Pending' },
        decisionNote: String,
        decidedBy: { type: mongoose.Schema.Types.Mixed },
        decidedAt: Date,
        settlementOption: { type: String, default: null },
        settlementStatus: { type: String, default: null },
      },
      { timestamps: true }
    )
  );
}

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

  const financialRecord = await FinancialRecord.create({
    reference,
    extraHoursRequest: request._id,
    student: request.student?._id || request.student,
    items,
    totalAmount,
    settlementOption: null,
    status: initialStatus,
    statusHistory,
  });

  return financialRecord;
}

/**
 * Req 88: List Coordinator-approved extra-hours requests / bills for an advising student
 */
export async function getMyApprovedRecords(currentUser) {
  if (!currentUser || currentUser.role !== 'student') {
    throw new ForbiddenError('Only students can view their approved extra-hours requests');
  }

  const userId = currentUser._id || currentUser.id;

  // Auto-sync: if any ExtraHoursRequest is approved for this student but lacks a FinancialRecord, create it
  const ExtraHoursModel = mongoose.models[EXTRA_HOURS_REQUEST_MODEL];
  if (ExtraHoursModel) {
    const approvedRequests = await ExtraHoursModel.find({
      student: userId,
      decision: 'Approved',
    }).lean();

    for (const req of approvedRequests) {
      const existing = await FinancialRecord.findOne({ extraHoursRequest: req._id });
      if (!existing) {
        try {
          await createFinancialRecordForApprovedRequest(req);
        } catch (err) {
          console.error(`Failed to create financial record for request ${req._id}:`, err);
        }
      }
    }
  }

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

  let record = await FinancialRecord.findOne(query)
    .populate('student', 'fullName gucEmail studentId major currentSemester academicStanding')
    .populate('items.course', 'code name creditHours')
    .populate('extraHoursRequest', 'reference requestedHours status decision decisionNote')
    .lean();

  if (!record && isObjectId) {
    // Check if idOrRef is the extraHoursRequest ObjectId
    record = await FinancialRecord.findOne({ extraHoursRequest: idOrRef })
      .populate('student', 'fullName gucEmail studentId major currentSemester academicStanding')
      .populate('items.course', 'code name creditHours')
      .populate('extraHoursRequest', 'reference requestedHours status decision decisionNote')
      .lean();

    // If still not found, check if an approved ExtraHoursRequest exists with this ID
    if (!record) {
      const ExtraHoursModel = mongoose.models[EXTRA_HOURS_REQUEST_MODEL];
      if (ExtraHoursModel) {
        const approvedReq = await ExtraHoursModel.findById(idOrRef).lean();
        if (approvedReq && (approvedReq.decision === 'Approved' || approvedReq.status === 'Approved')) {
          const created = await createFinancialRecordForApprovedRequest(approvedReq);
          return getFinancialRecordDetails(created._id, currentUser);
        }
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

/**
 * Req 90: Advising student chooses settlement option
 * - Option can be 'pay_now' or 'next_installment'
 * - Request / FinancialRecord must currently be in 'awaiting_payment_choice'
 * - Sets settlementOption on FinancialRecord & ExtraHoursRequest
 * - Transitions FinancialRecord status:
 *   - 'pay_now' -> 'awaiting_payment'
 *   - 'next_installment' -> handled / set to 'deferred' (or remains 'awaiting_payment_choice' until confirmed per Req 92)
 *   Per Req 90 specifications:
 *   "Sets the settlement option on the request; Team 2's request status moves out of Awaiting Payment Choice."
 *   For 'pay_now': status becomes 'awaiting_payment'.
 *   For 'next_installment': status moves out of Awaiting Payment Choice (e.g. 'deferred' or advances).
 */
export async function chooseSettlementOption(recordIdOrExtraHoursId, settlementOption, currentUser) {
  if (!['pay_now', 'next_installment'].includes(settlementOption)) {
    throw new ConflictError('Invalid settlement option. Must be pay_now or next_installment');
  }

  const isObjectId = mongoose.Types.ObjectId.isValid(recordIdOrExtraHoursId);
  const query = isObjectId
    ? {
        $or: [
          { _id: recordIdOrExtraHoursId },
          { extraHoursRequest: recordIdOrExtraHoursId },
        ],
      }
    : { reference: recordIdOrExtraHoursId };

  let financialRecord = await FinancialRecord.findOne(query);

  // If not found yet and isObjectId, check if an approved ExtraHoursRequest exists and generate the bill first
  if (!financialRecord && isObjectId) {
    const ExtraHoursModel = mongoose.models[EXTRA_HOURS_REQUEST_MODEL];
    if (ExtraHoursModel) {
      const extraReq = await ExtraHoursModel.findById(recordIdOrExtraHoursId).lean();
      if (extraReq && (extraReq.decision === 'Approved' || extraReq.status === 'Approved')) {
        financialRecord = await createFinancialRecordForApprovedRequest(extraReq);
      }
    }
  }

  if (!financialRecord) {
    throw new NotFoundError('Financial record not found');
  }

  // Access check: advising student can only choose settlement for their own record
  const studentId = String(financialRecord.student);
  const currentUserId = String(currentUser?._id || currentUser?.id);
  if (currentUser?.role === 'student' && studentId !== currentUserId) {
    throw new ForbiddenError('You can only choose payment settlement for your own extra-hours request');
  }

  // Check current status
  if (financialRecord.status !== 'awaiting_payment_choice') {
    throw new ConflictError(
      `Settlement option cannot be changed once out of Awaiting Payment Choice (current status: ${financialRecord.status})`
    );
  }

  const actorSnapshot = currentUser
    ? {
        userId: currentUser._id || currentUser.id,
        name: currentUser.fullName || currentUser.name,
        email: currentUser.gucEmail || currentUser.email,
        role: currentUser.role,
      }
    : undefined;

  const newStatus = settlementOption === 'pay_now' ? 'awaiting_payment' : 'deferred';
  const now = new Date();

  // 1. Update FinancialRecord
  financialRecord.settlementOption = settlementOption;
  financialRecord.status = newStatus;
  financialRecord.statusHistory.push({
    from: 'awaiting_payment_choice',
    to: newStatus,
    at: now,
    actor: actorSnapshot,
    note:
      settlementOption === 'pay_now'
        ? 'Student selected pay now settlement option'
        : 'Student selected add to next installment settlement option',
  });
  await financialRecord.save();

  // 2. Update ExtraHoursRequest model (Team 2 sync)
  const ExtraHoursModel = mongoose.models[EXTRA_HOURS_REQUEST_MODEL];
  let extraHoursRequest = null;
  if (ExtraHoursModel && financialRecord.extraHoursRequest) {
    extraHoursRequest = await ExtraHoursModel.findByIdAndUpdate(
      financialRecord.extraHoursRequest,
      {
        $set: {
          settlementOption,
          settlementStatus: newStatus,
        },
        $push: {
          statusHistory: {
            status: newStatus,
            at: now,
            actor: actorSnapshot,
            note:
              settlementOption === 'pay_now'
                ? 'Settlement choice: Pay Now'
                : 'Settlement choice: Next Installment',
          },
        },
      },
      { new: true }
    ).lean();
  }

  return {
    message: `Successfully selected ${settlementOption === 'pay_now' ? 'Pay Now' : 'Next Installment'} settlement option`,
    financialRecord: await getFinancialRecordDetails(financialRecord._id, currentUser),
    extraHoursRequest,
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
  const rawRecords = await FinancialRecord.find({ student: userId })
    .populate('student', 'fullName gucEmail studentId major currentSemester academicStanding')
    .populate('items.course', 'code name creditHours')
    .populate('extraHoursRequest', 'reference requestedHours status decision decisionNote')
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
export async function createGatewayPayment({ studentId, purpose, amount, provider, sessionId, attemptNo = 1 }) {
  await Payment.updateMany(
    { student: studentId, purpose, method: 'gateway', status: 'pending' },
    { $set: { status: 'cancelled', failureReason: 'Checkout abandoned' } }
  );

  const reference = await getNextReference('PAY');
  const payment = await Payment.create({
    reference,
    purpose,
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
