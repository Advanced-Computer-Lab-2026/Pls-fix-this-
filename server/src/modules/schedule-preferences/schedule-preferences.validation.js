// Validation: checks the shape of request params, query and body
import mongoose from 'mongoose';
import { AppError } from '../../core/errors/AppError.js';
import {
  DAYS,
  SLOTS,
  SECTIONS,
  SECTION_KEYS,
  MAX_PREFERENCES,
  MAX_NOTE_LENGTH,
  normalizeSections,
} from './schedule-preferences.rules.js';

const isSlot = (n) => Number.isInteger(n) && SLOTS.includes(n);
const STUDENT_ID = /^\d{2}-\d{4,5}$/; // e.g. 58-1001 or 64-12345

export function validateStudentId(req, res, next) {
  if (!STUDENT_ID.test(req.params.studentId)) {
    throw new AppError(400, 'Student ID must use the XX-XXXX format, for example 58-1001');
  }
  next();
}

export function validateTermId(req, res, next) {
  if (!mongoose.isValidObjectId(req.params.termId)) {
    throw new AppError(400, 'termId must be a valid academic term id');
  }
  next();
}

// Errors for one item of a section, prefixed with its place, e.g. "avoidedDays[1].day ..."
function itemErrors(kind, item, at) {
  if (item == null || typeof item !== 'object' || Array.isArray(item)) return [`${at} must be an object`];

  const errors = [];
  if (!Number.isInteger(item.priority) || item.priority < 1) {
    errors.push(`${at}.priority must be a whole number from 1`);
  }
  const dayError = `${at}.day must be one of ${DAYS.join(', ')}`;
  if (kind === 'day') {
    if (!DAYS.includes(item.day)) errors.push(dayError);
  } else if (kind === 'slots') {
    if (item.day != null && !DAYS.includes(item.day)) errors.push(`${dayError}, or left out for every day`);
    if (!isSlot(item.fromSlot)) errors.push(`${at}.fromSlot must be a slot number from 1 to 5`);
    if (!isSlot(item.toSlot)) errors.push(`${at}.toSlot must be a slot number from 1 to 5`);
    if (isSlot(item.fromSlot) && isSlot(item.toSlot) && item.fromSlot > item.toSlot) {
      errors.push(`${at}.fromSlot must not be after toSlot`);
    }
  } else if (!Number.isInteger(item.group) || item.group < 1) {
    errors.push(`${at}.group must be a positive whole number`);
  }
  return errors;
}

// Body: { preferredDays?, avoidedDays?, daysOff?, preferredTimes?, avoidedTimes?, preferredGroups?, note? }
// Each section is a list of items with their own priority (1, 2, 3... inside the section)
export function validatePreferencesBody(req, res, next) {
  const body = req.body ?? {};
  const errors = [];

  if ('preferences' in body) {
    errors.push(`Send preferences as sections (${SECTION_KEYS.join(', ')}), each item with its own priority`);
  }

  let total = 0;
  for (const key of SECTION_KEYS) {
    const items = body[key];
    if (items == null) continue;
    if (!Array.isArray(items)) {
      errors.push(`${key} must be a list`);
      continue;
    }
    total += items.length;
    items.forEach((item, i) => errors.push(...itemErrors(SECTIONS[key].kind, item, `${key}[${i}]`)));
  }
  if (total > MAX_PREFERENCES) errors.push(`At most ${MAX_PREFERENCES} preferences are allowed in total`);

  const { note } = body;
  if (note != null && typeof note !== 'string') errors.push('note must be text');
  else if (note != null && note.trim().length > MAX_NOTE_LENGTH) {
    errors.push(`note must be at most ${MAX_NOTE_LENGTH} characters`);
  }

  if (errors.length) throw new AppError(400, errors.join('; '));

  // Pass on only the known fields, each section sorted by priority
  req.body = { sections: normalizeSections(body), note: (note ?? '').trim() };
  next();
}
