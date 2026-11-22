// Service: generates unique human-readable references
import Counter from './counter.model.js';

export async function getNextReference(prefix, { session } = {}) {
  const counter = await Counter.findByIdAndUpdate(
    prefix,
    { $inc: { seq: 1 } },
    { new: true, upsert: true, session }
  );
  return `${prefix}-${String(counter.seq).padStart(6, '0')}`;
}
