// Pieces every tool file shares. A tool is a plain object, tested without LangChain:
//   { name, description, schema (JSON Schema of its input), maxItems?, run({ user, profile }, input) }
// run() calls other modules' services for the signed-in student (user = req.user, profile = their
// users.service profile). No tool ever takes a student id: the student is never an input.
import { AppError } from '../../../core/errors/AppError.js';

// For tools without input
export const NO_INPUT = { type: 'object', properties: {}, additionalProperties: false };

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
