// A response sent as NDJSON: one JSON object per line, each written as soon as it is ready, so the
// client can show progress (e.g. the assistant's steps) before the result arrives. The headers go out
// with the first line, so an error thrown before it is still an ordinary error response (errorHandler).
// After the first line the status can no longer change: the error becomes the stream's last line.
import { errorResponse } from '../middleware/errorHandler.js';

export const NDJSON_TYPE = 'application/x-ndjson; charset=utf-8';

// The client may have gone (tab closed): nothing more is written, and nothing fails because of it
const closed = (res) => res.writableEnded || res.destroyed;

function writeLine(res, event) {
  if (!res.headersSent) {
    res.status(200).set({
      'Content-Type': NDJSON_TYPE,
      'Cache-Control': 'no-cache',
      // Proxies (nginx and the like) must pass each line on at once, not hold the response
      'X-Accel-Buffering': 'no',
    });
  }
  res.write(`${JSON.stringify(event)}\n`);
}

// send(event) writes one line; end(event) writes the last one and finishes the response
export function openNdjson(res) {
  return {
    send(event) {
      if (!closed(res)) writeLine(res, event);
    },
    end(event) {
      if (closed(res)) return;
      writeLine(res, event);
      res.end();
    },
  };
}

// Like asyncHandler, for a controller that answers with openNdjson. An error before the first line
// reaches the central error handler; after it, the last line is { type: 'error', status, message }.
export const streamHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((err) => {
    if (!res.headersSent) return next(err);
    if (closed(res)) return;
    const { status, body } = errorResponse(err);
    res.end(`${JSON.stringify({ type: 'error', status, ...body })}\n`);
  });
