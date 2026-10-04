// Validation: checks the shape of request params, query and body
import mongoose from 'mongoose';
import { ADVISING_REASONS } from '../users/users.service.js';
import { SCHEDULE_STATUSES, PENDING_REQUEST_TYPES } from './advising.constants.js';

const MAX_SEARCH_LENGTH = 100;

function oneOf(name, value, allowed) {
  return allowed.includes(value) ? null : `${name} must be one of: ${allowed.join(', ')}`;
}

// Reqs 51-52
export function listStudentsQuery({ query }) {
  for (const [key, value] of Object.entries(query)) {
    if (typeof value !== 'string') return `${key} must be a single value`;
  }

  const { search, advisor, reason, status, pendingType } = query;
  if (search !== undefined && search.length > MAX_SEARCH_LENGTH) {
    return `search must be at most ${MAX_SEARCH_LENGTH} characters`;
  }
  if (advisor !== undefined && !mongoose.isValidObjectId(advisor)) return 'advisor must be a valid id';

  const error =
    (reason !== undefined && oneOf('reason', reason, ADVISING_REASONS)) ||
    (status !== undefined && oneOf('status', status, SCHEDULE_STATUSES)) ||
    (pendingType !== undefined && oneOf('pendingType', pendingType, PENDING_REQUEST_TYPES));
  return error || null;
}

// Req 53
export function studentIdParam({ params }) {
  return mongoose.isValidObjectId(params.id) ? null : 'id must be a valid id';
}
