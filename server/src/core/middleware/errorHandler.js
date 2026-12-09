// Formats every error response the same way: { message }, plus { details } when an error lists them
import { AppError } from '../errors/AppError.js';

export function notFound(req, res) {
  res.status(404).json({ message: 'Not Found' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const { status, body } = errorResponse(err);
  res.status(status).json(body);
}

// The status and body an error is answered with. Also used by a streamed response (core/utils/ndjson.js)
// that fails after its first line, when the status can no longer be set: its last line carries them.
export function errorResponse(err) {
  if (err instanceof AppError) {
    return { status: err.status, body: { message: err.message, ...(err.details ? { details: err.details } : {}) } };
  }
  if (err.type === 'entity.parse.failed') {
    return { status: 400, body: { message: 'Invalid JSON body' } };
  }
  if (err.type === 'entity.too.large') {
    return { status: 413, body: { message: 'Request body too large' } };
  }
  if (err.name === 'CastError') {
    return { status: 400, body: { message: `Invalid ${err.path}: ${err.value}` } };
  }
  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map((e) => e.message).join(', ');
    return { status: 400, body: { message } };
  }
  if (err.code === 11000) {
    const fields = Object.keys(err.keyValue || {}).join(', ');
    return { status: 409, body: { message: `Duplicate value for ${fields}` } };
  }
  if (isDatabaseUnavailable(err)) {
    console.error(err);
    return {
      status: 503,
      body: { message: 'The server cannot reach the database right now. Please wait a moment and try again.' },
    };
  }
  console.error(err);
  return {
    status: 500,
    body: {
      message: 'Something went wrong on the server while handling this request. Please try again; if it keeps happening, contact support.',
    },
  };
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
