// Formats every error response the same way: { message }, plus { details } when an error lists them
import { AppError } from '../errors/AppError.js';

export function notFound(req, res) {
  res.status(404).json({ message: 'Not Found' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ message: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON body' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request body too large' });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ message: `Invalid ${err.path}: ${err.value}` });
  }
  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map((e) => e.message).join(', ');
    return res.status(400).json({ message });
  }
  if (err.code === 11000) {
    const fields = Object.keys(err.keyValue || {}).join(', ');
    return res.status(409).json({ message: `Duplicate value for ${fields}` });
  }
  if (isDatabaseUnavailable(err)) {
    console.error(err);
    return res.status(503).json({
      message: 'The server cannot reach the database right now. Please wait a moment and try again.',
    });
  }
  console.error(err);
  res.status(500).json({
    message: 'Something went wrong on the server while handling this request. Please try again; if it keeps happening, contact support.',
  });
}

// The database is down or unreachable: no server found, the network dropped, or a query waited for a
// connection that never came (Mongoose buffers queries while disconnected, then times out)
const DB_UNAVAILABLE_ERRORS = new Set([
  'MongooseServerSelectionError',
  'MongoServerSelectionError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoNotConnectedError',
  'MongoTopologyClosedError',
]);

function isDatabaseUnavailable(err) {
  return DB_UNAVAILABLE_ERRORS.has(err?.name) || /buffering timed out/i.test(err?.message ?? '');
}
