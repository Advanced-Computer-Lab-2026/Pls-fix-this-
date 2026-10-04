// Validation: checks the shape of request params, query and body
import mongoose from 'mongoose';
import { AppError } from '../../core/errors/AppError.js';
import {
  DAYS,
  SLOTS,
  DAY_TYPES,
  SLOT_TYPES,
  PREFERENCE_TYPES,
  MAX_PREFERENCES,
  MAX_NOTE_LENGTH,
  normalizePreferences,
} from './schedule-preferences.rules.js';

const isSlot = (n) => Number.isInteger(n) && SLOTS.includes(n);

export function validateTermId(req, res, next) {
  if (!mongoose.isValidObjectId(req.params.termId)) {
    throw new AppError(400, 'termId must be a valid academic term id');
  }
  next();
}

// Errors for one preference item, prefixed with its position
function itemErrors(item, i) {
  const at = `preferences[${i}]`;
  if (item == null || typeof item !== 'object' || Array.isArray(item)) return [`${at} must be an object`];
  if (!PREFERENCE_TYPES.includes(item.type)) return [`${at}.type must be one of ${PREFERENCE_TYPES.join(', ')}`];

  const errors = [];
  const dayError = `${at}.day must be one of ${DAYS.join(', ')}`;
  if (DAY_TYPES.includes(item.type)) {
    if (!DAYS.includes(item.day)) errors.push(dayError);
  } else if (SLOT_TYPES.includes(item.type)) {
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

// Body: { preferences: [...] in priority order, note?: string }
export function validatePreferencesBody(req, res, next) {
  const { preferences, note } = req.body ?? {};
  const errors = [];

  if (!Array.isArray(preferences)) {
    errors.push('preferences must be a list (it may be empty)');
  } else {
    if (preferences.length > MAX_PREFERENCES) errors.push(`At most ${MAX_PREFERENCES} preferences are allowed`);
    preferences.forEach((item, i) => errors.push(...itemErrors(item, i)));
  }
  if (note != null && typeof note !== 'string') errors.push('note must be text');
  else if (note != null && note.trim().length > MAX_NOTE_LENGTH) {
    errors.push(`note must be at most ${MAX_NOTE_LENGTH} characters`);
  }

  if (errors.length) throw new AppError(400, errors.join('; '));

  // Pass on only the known fields
  req.body = { preferences: normalizePreferences(preferences), note: (note ?? '').trim() };
  next();
}
