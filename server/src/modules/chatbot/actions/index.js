// The actions manager: the only code that saves, confirms and discards what the assistant prepared
// for the student (chatbotAction.model.js). Each kind's definition talks to the module that owns it:
//   { kind, prepare(user, input, now) -> { input, details }, withEdits(action, edits) -> { input, details },
//     execute(user, input, now) -> { result } }
// prepare and execute throw that module's AppError when it can't be done.
import Action from '../chatbotAction.model.js';
import { AppError, ConflictError, NotFoundError } from '../../../core/errors/AppError.js';
import { CONVERSATION_DAYS, isConfirmable, notConfirmableReason } from '../chatbot.rules.js';
import { roomBookingAction } from './roomBooking.action.js';
import { advisorMessageAction } from './advisorMessage.action.js';
import { calendarEventAction } from './calendarEvent.action.js';
import { examEventsAction } from './examEvents.action.js';
import { examClashChoiceAction } from './examClashChoice.action.js';
import { examClashWithdrawAction } from './examClashWithdraw.action.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const OBJECT_ID = /^[a-f0-9]{24}$/i;

export const ACTIONS = Object.freeze({
  [roomBookingAction.kind]: roomBookingAction,
  [advisorMessageAction.kind]: advisorMessageAction,
  [calendarEventAction.kind]: calendarEventAction,
  [examEventsAction.kind]: examEventsAction,
  [examClashChoiceAction.kind]: examClashChoiceAction,
  [examClashWithdrawAction.kind]: examClashWithdrawAction,
});

// Checks a proposal with its module and saves it for the student to confirm (nothing is booked or
// sent here). It replaces the chat's open proposal of the same kind, if any ("make it shorter",
// "another room then"), so two versions can never both be confirmed.
// ctx: the tools' { user, chatId } -> the saved action (plain object)
export async function proposeAction({ user, chatId }, kind, input, now = new Date()) {
  const { input: checked, details } = await ACTIONS[kind].prepare(user, input, now);
  if (chatId) {
    await Action.updateMany({ student: user.id, chat: chatId, kind, status: 'proposed' }, { $set: { status: 'replaced' } });
  }
  const action = await Action.create({
    student: user.id,
    chat: chatId ?? null,
    kind,
    input: checked,
    details,
    expiresAt: new Date(now.getTime() + CONVERSATION_DAYS * DAY_MS),
  });
  return action.toObject();
}

// One of this student's actions (404 for anyone else's: it is private)
async function loadOwn(user, actionId) {
  const action = await Action.findOne({ _id: actionId, student: user.id }).lean();
  if (!action) throw new NotFoundError('This was not found. Ask the assistant again');
  return action;
}

// Moves a proposed action on in one step (a double click, or two tabs, can't both do it), or says
// why it can't be done any more
async function claim(user, action, update, now) {
  const claimed = await Action.findOneAndUpdate(
    { _id: action._id, student: user.id, status: 'proposed' },
    { $set: update },
    { returnDocument: 'after' }
  ).lean();
  if (!claimed) throw new ConflictError(notConfirmableReason(await Action.findById(action._id).lean(), now));
  return claimed;
}

const settle = (id, update) => Action.findByIdAndUpdate(id, { $set: update }, { returnDocument: 'after' }).lean();

// The student pressed the card's button and confirmed: carries the proposal out, once.
// edits: { body } for a message changed on the card. -> the action afterwards: done (with the
// module's result) or failed (with the module's message, e.g. the room was just taken). An
// unexpected error puts it back to proposed, so the student can press the button again, and is thrown.
export async function confirmAction(user, actionId, edits = {}, now = new Date()) {
  const action = await loadOwn(user, actionId);
  if (!isConfirmable(action, now)) throw new ConflictError(notConfirmableReason(action, now));
  const definition = ACTIONS[action.kind];
  const { input, details } = definition.withEdits(action, edits);
  await claim(user, action, { status: 'running', input, details, confirmedAt: now }, now);
  try {
    const { result } = await definition.execute(user, input, now);
    return settle(action._id, { status: 'done', result });
  } catch (err) {
    if (!(err instanceof AppError)) {
      await Action.updateOne({ _id: action._id, status: 'running' }, { $set: { status: 'proposed', confirmedAt: null } });
      throw err;
    }
    return settle(action._id, { status: 'failed', error: err.message, ...(err.details ? { errorDetails: err.details } : {}) });
  }
}

// The student discarded the proposal ("Not now", "Discard"): it can't be confirmed any more
export async function dismissAction(user, actionId, now = new Date()) {
  const action = await loadOwn(user, actionId);
  if (!isConfirmable(action, now)) throw new ConflictError(notConfirmableReason(action, now));
  return claim(user, action, { status: 'dismissed' }, now);
}

// This student's actions with these ids -> Map(id -> action); for a chat's cards
export async function findActions(user, ids = []) {
  const valid = [...new Set(ids.map(String))].filter((id) => OBJECT_ID.test(id));
  if (!valid.length) return new Map();
  const actions = await Action.find({ _id: { $in: valid }, student: user.id }).lean();
  return new Map(actions.map((action) => [String(action._id), action]));
}
