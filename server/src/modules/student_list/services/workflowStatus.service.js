// The ONE server-side function that derives workflow status + blocking step.
// Never stored in the database. Other teams feed it by saving their own data;
// to support a new status, add a rule to the ordered lists below.

import {
  STUDENT_TYPES, NORMAL_STATUS, ADVISING_STATUS, BLOCKING_STEP,
} from '../constants/workflowStatus.js';

// Rules are checked top to bottom; the first one that matches wins.
// ctx = { schedule, swapRequest, pendingSlotChange, extraHours } (any can be null)

const normalRules = [
  { status: NORMAL_STATUS.SWAP_OPEN,         when: (c) => c.swapRequest?.status === 'Open' },
  { status: NORMAL_STATUS.SWAP_COMPLETED,    when: (c) => c.swapRequest?.status === 'Completed' },
  { status: NORMAL_STATUS.SWAP_WITHDRAWN,    when: (c) => c.swapRequest?.status === 'Withdrawn' },
  { status: NORMAL_STATUS.SWAP_EXPIRED,      when: (c) => c.swapRequest?.status === 'Expired' },
  { status: NORMAL_STATUS.SCHEDULE_ASSIGNED, when: (c) => !!c.schedule },
];

const advisingRules = [
  // Reopening (req 82) puts the schedule back to Draft with a reason; until it is marked ready again it
  // is Reopened, not a plain Draft
  {
    status: ADVISING_STATUS.REOPENED,
    when: (c) => c.schedule?.status === 'Reopened' || (c.schedule?.status === 'Draft' && Boolean(c.schedule?.reopenedAt)),
  },
  { status: ADVISING_STATUS.PROCESSED, when: (c) => c.schedule?.status === 'Processed' },

  // Extra-hours flow (Sprint 2 data; skipped automatically while no data exists)
  { status: ADVISING_STATUS.PENDING_APPROVAL, when: (c) => c.extraHours?.decision === 'Pending' },
  {
    status: ADVISING_STATUS.DEFERRED,
    when: (c) => c.extraHours?.decision === 'Approved' && c.extraHours?.settlementOption === 'next_installment',
  },
  {
    status: ADVISING_STATUS.READY_TO_PROCESS,
    when: (c) => c.extraHours?.decision === 'Approved' && c.extraHours?.settlementStatus === 'paid',
  },
  {
    status: ADVISING_STATUS.AWAITING_PAYMENT_CHOICE,
    when: (c) => c.extraHours?.decision === 'Approved' && !c.extraHours?.settlementOption,
  },

  { status: ADVISING_STATUS.CHANGE_REQUEST_PENDING, when: (c) => !!c.pendingSlotChange },
  { status: ADVISING_STATUS.READY_FOR_REVIEW, when: (c) => c.schedule?.status === 'Ready for Student Review' },
  { status: ADVISING_STATUS.DRAFT,            when: (c) => c.schedule?.status === 'Draft' },
];

export function calculateWorkflowStatus(student, ctx = {}) {
  const context = {
    schedule: ctx.schedule || null,
    swapRequest: ctx.swapRequest || null,
    pendingSlotChange: ctx.pendingSlotChange || null,
    extraHours: ctx.extraHours || null,
  };

  const isAdvising = student.studentType === STUDENT_TYPES.ADVISING;
  const rules = isAdvising ? advisingRules : normalRules;
  const fallback = isAdvising ? ADVISING_STATUS.NOT_STARTED : NORMAL_STATUS.NOT_ASSIGNED;

  const match = rules.find((rule) => rule.when(context));
  const status = match ? match.status : fallback;

  return { status, blockingStep: BLOCKING_STEP[status] };
}

// Newest timestamp among the student record and the records the status came from.
export function calculateLastUpdate(student, ctx = {}) {
  const dates = [
    student.updatedAt,
    ctx.schedule?.updatedAt,
    ctx.swapRequest?.updatedAt,
    ctx.pendingSlotChange?.updatedAt,
    ctx.extraHours?.updatedAt,
  ].filter(Boolean).map((d) => new Date(d).getTime());

  return dates.length ? new Date(Math.max(...dates)) : null;
}
