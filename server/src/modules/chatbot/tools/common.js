// Pieces every tool file shares. A tool is a plain object, tested without LangChain:
//   { name, description, schema (JSON Schema of its input), maxItems?, run({ user, profile }, input) }
// run() calls other modules' services for the signed-in student (user = req.user, profile = their
// users.service profile). No tool ever takes a student id: the student is never an input.
import { AppError } from '../../../core/errors/AppError.js';

// For tools without input
export const NO_INPUT = { type: 'object', properties: {}, additionalProperties: false };

// A card: data the widget draws under the answer exactly as the service returned it (for example
// the Living plan, with its options to click). A tool attaches one to its result with withCard; the
// model never sees it (a symbol key is left out of JSON), and tools/index.js withCards collects it.
export const CARD = Symbol('chatbot card');
export const withCard = (result, card) => Object.assign({ ...result }, { [CARD]: card });

// A tool's input checked again with the owning module's own Joi schema (the model may send anything)
// -> { value } or { error } (the messages, for the model to correct its call)
export function checked(schema, input) {
  const { value, error } = schema.validate(input, { abortEarly: false, stripUnknown: true });
  return error ? { error: error.details.map((detail) => detail.message).join(', ') } : { value };
}

// One part of a tool's answer that may fail on its own (for example, a normal student with no
// processed schedule has no swap groups but may still have requests): the value, or { error }. An
// unexpected failure is logged and hidden, so the other parts still reach the assistant.
export async function settle(promise, part = 'part of a tool') {
  try {
    return await promise;
  } catch (err) {
    if (err instanceof AppError) return { error: err.message };
    console.error(`[chatbot] Loading ${part} failed:`, err);
    return { error: 'This information could not be loaded right now.' };
  }
}
