// Service: all business logic; the only file that uses the models
import mongoose from 'mongoose';
import FinancialRecord from './financialRecord.model.js';
import Payment from './payment.model.js';
import DeferredCharge from './deferredCharge.model.js';
import User from '../users/user.model.js';
import { NotFoundError } from '../../core/errors/AppError.js';
import { renderTablesPdf } from '../../shared/services/pdf.service.js';
import {
  buildDateBounds,
  statusLabel,
  settlementLabel,
  formatEGP,
  toEGP,
  summarizeRecords,
} from './payments.rules.js';
import { EXTRA_HOURS_REQUEST_MODEL } from '../../core/utils/schemaHelpers.js';

// Ensure ExtraHoursRequest model is registered to prevent MissingSchemaError if Team 2 hasn't loaded yet
if (!mongoose.models[EXTRA_HOURS_REQUEST_MODEL]) {
  mongoose.model(
    EXTRA_HOURS_REQUEST_MODEL,
    new mongoose.Schema(
      {
        reference: String,
        student: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        requestedHours: Number,
        courses: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],
        status: { type: String, default: 'Pending' },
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
    const paymentRecordIds = matchedPayments.map((p) => p.financialRecord);

    // 3. Find matching financial records from DeferredCharge
    const matchedCharges = await DeferredCharge.find({
      reference: regex,
    }).select('financialRecord');
    const chargeRecordIds = matchedCharges.map((c) => c.financialRecord);

    // 4. Combine search conditions
    const orConditions = [
      { reference: regex },
      { student: { $in: studentIds } },
      { _id: { $in: [...paymentRecordIds, ...chargeRecordIds] } },
    ];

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
 * Req 101: View and select an extra-hours financial record to open its details
 */
export async function getFinancialRecordDetails(idOrRef) {
  const query = mongoose.Types.ObjectId.isValid(idOrRef)
    ? { _id: idOrRef }
    : { reference: idOrRef };

  const record = await FinancialRecord.findOne(query)
    .populate('student', 'fullName gucEmail studentId major currentSemester academicStanding')
    .populate('items.course', 'code name creditHours')
    .populate('extraHoursRequest', 'reference requestedHours status')
    .lean();

  if (!record) {
    throw new NotFoundError('Financial record not found');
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

  return {
    ...record,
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
