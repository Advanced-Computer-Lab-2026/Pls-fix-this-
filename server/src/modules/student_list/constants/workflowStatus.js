// Fixed lists of allowed values. These are enums in code, NOT a database collection.

export const STUDENT_TYPES = {
  NORMAL: 'normal',
  ADVISING: 'advising',
};

export const NORMAL_STATUS = {
  NOT_ASSIGNED: 'Schedule Not Assigned', // fallback: normal student with no schedule yet
  SCHEDULE_ASSIGNED: 'Schedule Assigned',
  SWAP_OPEN: 'Swap Request Open',
  SWAP_COMPLETED: 'Swap Completed',
  SWAP_WITHDRAWN: 'Swap Withdrawn',
  SWAP_EXPIRED: 'Swap Expired',
};

export const ADVISING_STATUS = {
  NOT_STARTED: 'Not Started',
  DRAFT: 'Draft',
  READY_FOR_REVIEW: 'Ready for Student Review',
  CHANGE_REQUEST_PENDING: 'Change Request Pending',
  PENDING_APPROVAL: 'Pending Approval',
  AWAITING_PAYMENT_CHOICE: 'Awaiting Payment Choice',
  DEFERRED: 'Deferred to Next Installment',
  READY_TO_PROCESS: 'Ready to Process',
  PROCESSED: 'Processed',
  REOPENED: 'Reopened',
};

// What is blocking the student from moving forward, per status.
export const BLOCKING_STEP = {
  [NORMAL_STATUS.NOT_ASSIGNED]: 'Coordinator must assign the student to a standard schedule group',
  [NORMAL_STATUS.SCHEDULE_ASSIGNED]: 'None',
  [NORMAL_STATUS.SWAP_OPEN]: 'Waiting for another student to complete the swap',
  [NORMAL_STATUS.SWAP_COMPLETED]: 'None',
  [NORMAL_STATUS.SWAP_WITHDRAWN]: 'None',
  [NORMAL_STATUS.SWAP_EXPIRED]: 'None',

  [ADVISING_STATUS.NOT_STARTED]: 'Advisor must create a draft schedule',
  [ADVISING_STATUS.DRAFT]: 'Advisor must complete the schedule and mark it Ready for Student Review',
  [ADVISING_STATUS.READY_FOR_REVIEW]: 'Student review of the schedule',
  [ADVISING_STATUS.CHANGE_REQUEST_PENDING]: 'Advisor or Coordinator must respond to the slot-change request',
  [ADVISING_STATUS.PENDING_APPROVAL]: 'Coordinator must approve or reject the extra-hours request',
  [ADVISING_STATUS.AWAITING_PAYMENT_CHOICE]: 'Student must choose how to pay the extra-hours amount',
  [ADVISING_STATUS.DEFERRED]: 'Charge added to next installment; schedule can be processed',
  [ADVISING_STATUS.READY_TO_PROCESS]: 'Advisor or Coordinator must process the schedule',
  [ADVISING_STATUS.PROCESSED]: 'None',
  [ADVISING_STATUS.REOPENED]: 'Advisor must update the schedule and mark it Ready for Student Review again',
};
