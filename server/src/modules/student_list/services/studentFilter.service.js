// Req 8: validates the filter query params and splits them into
//  - dbFilter: fields stored on the user (run inside MongoDB)
//  - derivedFilter: workflow status / blocking step (calculated, so filtered in code)

import { NORMAL_STATUS, ADVISING_STATUS, BLOCKING_STEP } from '../constants/workflowStatus.js';
import { escapeRegex } from './StudentSearch.service.js';

export const STUDENT_TYPE_VALUES = ['normal', 'advising'];
export const STANDING_VALUES = ['good_standing', 'probation'];
export const ACCOUNT_STATUS_VALUES = ['active', 'inactive'];
export const WORKFLOW_STATUS_VALUES = [
  ...Object.values(NORMAL_STATUS),
  ...Object.values(ADVISING_STATUS),
];
export const BLOCKING_STEP_VALUES = [...new Set(Object.values(BLOCKING_STEP))];

class FilterError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

// Returns a trimmed string, or undefined when the param is missing/empty.
// Arrays and objects (e.g. ?major[$ne]=x) are rejected.
function readString(value, name) {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') throw new FilterError(`${name} must be a single text value`);
  const trimmed = value.trim();
  return trimmed || undefined;
}

function readOneOf(value, name, allowed) {
  const text = readString(value, name);
  if (text === undefined) return undefined;
  if (!allowed.includes(text)) {
    throw new FilterError(`Invalid ${name}. Allowed values: ${allowed.join(', ')}`);
  }
  return text;
}

export function parseStudentFilters(query) {
  const dbFilter = {};
  const derivedFilter = {};

  const studentType = readOneOf(query.studentType, 'studentType', STUDENT_TYPE_VALUES);
  if (studentType) dbFilter.studentType = studentType;

  const advisor = readString(query.advisor, 'advisor');
  if (advisor) {
    if (!/^[0-9a-fA-F]{24}$/.test(advisor)) throw new FilterError('advisor must be a valid advisor id');
    dbFilter.assignedAdvisor = advisor;
  }

  const major = readString(query.major, 'major');
  if (major) dbFilter.major = new RegExp(`^${escapeRegex(major)}$`, 'i'); // exact, ignores case

  const semester = readString(query.currentSemester, 'currentSemester');
  if (semester) {
    if (!/^\d+$/.test(semester) || Number(semester) < 1) {
      throw new FilterError('currentSemester must be a whole number of 1 or more');
    }
    dbFilter.currentSemester = Number(semester);
  }

  const standing = readOneOf(query.academicStanding, 'academicStanding', STANDING_VALUES);
  if (standing) dbFilter.academicStanding = standing;

  const accountStatus = readOneOf(query.accountStatus, 'accountStatus', ACCOUNT_STATUS_VALUES);
  if (accountStatus) dbFilter.isActive = accountStatus === 'active';

  const workflowStatus = readOneOf(query.workflowStatus, 'workflowStatus', WORKFLOW_STATUS_VALUES);
  if (workflowStatus) derivedFilter.workflowStatus = workflowStatus;

  const blockingStep = readOneOf(query.blockingStep, 'blockingStep', BLOCKING_STEP_VALUES);
  if (blockingStep) derivedFilter.blockingStep = blockingStep;

  return { dbFilter, derivedFilter };
}