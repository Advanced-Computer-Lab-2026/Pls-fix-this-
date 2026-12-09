// The one way the client talks to the API: adds the access token, refreshes it once on a 401,
// unwraps both response shapes and turns every failure into an ApiError.

let accessToken = null;
let onAuthFailure = () => {};
let refreshInFlight = null;

// The token lives in memory only (never localStorage); the session context keeps it in sync
export function setAccessToken(token) {
  accessToken = token;
}

// Called when a refresh fails mid-session, so the session can log out and go to /login
export function setAuthFailureHandler(handler) {
  onAuthFailure = handler;
}

export class ApiError extends Error {
  constructor(status, message, { retryAfter = null, body = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    // Seconds to wait, from the Retry-After header on a 429
    this.retryAfter = retryAfter;
    this.body = body;
    // the full list behind a short message (e.g. every slot that still has students), when the server sends one
    this.details = Array.isArray(body?.details) ? body.details : [];
  }
}

async function readBody(res) {
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

// Team 2 modules answer { success, data, pagination? }; everything else answers a plain object
function unwrap(body) {
  if (body && typeof body === 'object' && 'success' in body && 'data' in body) {
    const { data, pagination, message } = body;
    return { data, pagination, message };
  }
  return body;
}

// What each status means for the user, when the server gave no message of its own
const STATUS_MESSAGES = {
  400: 'Some of the information sent was not accepted. Check the form and try again.',
  401: 'Your session has ended. Please log in again.',
  403: 'You do not have permission to do this.',
  404: 'What you were looking for could not be found. It may have been removed.',
  408: 'The server took too long to answer. Check your connection and try again.',
  409: 'This conflicts with the current data. Refresh the page and try again.',
  413: 'What you sent is too large.',
  429: 'Too many attempts. Please wait a moment and try again.',
  500: 'Something went wrong on the server. Please try again in a moment.',
  502: 'The server is not responding right now. It may be restarting or offline; please try again in a moment.',
  503: 'The service is temporarily unavailable. Please try again in a moment.',
  504: 'The server took too long to respond. Check your connection and try again.',
};

// A server message is used only when it is a real sentence: not an HTML error page or the dev
// proxy's raw text (e.g. "Error occurred while proxying request ... ECONNREFUSED")
function serverMessage(body) {
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message || message.startsWith('<') || /ECONNREFUSED|ECONNRESET|ETIMEDOUT|proxying/i.test(message)) return '';
  return message;
}

// A 5xx with no JSON message did not come from our API: the dev proxy or a gateway answered because
// the API server is not running or not reachable (e.g. 500/502/504 from the proxy, 505 from a gateway)
function serverUnreachable(res, body) {
  return res.status >= 500 && !serverMessage(body) && !res.headers.get('Content-Type')?.includes('json');
}

function toError(res, body) {
  const retryAfter = Number(res.headers.get('Retry-After')) || null;
  let message = serverMessage(body);
  if (!message && serverUnreachable(res, body)) {
    message = 'Cannot connect to the server. It may be offline or restarting; please try again in a moment.';
  }
  if (!message) message = STATUS_MESSAGES[res.status] ?? `Something went wrong (error ${res.status}). Please try again.`;
  return new ApiError(res.status, message, { retryAfter, body });
}

// Opens the request; the caller decides how to read the body (JSON in send, a file in download)
async function open(path, { method = 'GET', body, query, headers = {} } = {}) {
  let url = `/api${path}`;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, value);
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }

  const finalHeaders = { Accept: 'application/json', ...headers };
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
  if (accessToken) finalHeaders.Authorization = `Bearer ${accessToken}`;

  try {
    return await fetch(url, {
      method,
      headers: finalHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new ApiError(
      0,
      offline
        ? 'You appear to be offline. Check your internet connection and try again.'
        : 'Cannot connect to the server. Check your connection, or try again in a moment if the server is restarting.'
    );
  }
}

async function send(path, options) {
  const res = await open(path, options);
  return { res, data: await readBody(res) };
}

// Exchanges the refresh cookie for a new session. Refresh tokens rotate, so two refreshes at once
// would look like token reuse to the server: every caller shares the one in-flight request.
export function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const { res, data } = await send('/auth/refresh', { method: 'POST' });
      if (!res.ok) throw toError(res, data);
      setAccessToken(data.accessToken);
      return data;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function request(path, options = {}) {
  let { res, data } = await send(path, options);

  // An expired access token: refresh once and retry. Auth endpoints answer 401 for wrong
  // credentials, so they are never retried.
  if (res.status === 401 && !path.startsWith('/auth/')) {
    try {
      await refreshSession();
    } catch {
      setAccessToken(null);
      onAuthFailure();
      throw toError(res, data);
    }
    ({ res, data } = await send(path, options));
  }

  if (!res.ok) throw toError(res, data);
  return unwrap(data);
}

// The file name the server gives in Content-Disposition, or null
function fileNameOf(res) {
  const match = /filename="?([^";]+)"?/i.exec(res.headers.get('Content-Disposition') ?? '');
  return match ? match[1] : null;
}

// Fetches a file (e.g. the schedule PDF) and saves it under the server's file name, else filename,
// with the same token and one-time refresh as the JSON calls. A refusal is still the server's
// JSON message, thrown as ApiError like every other call.
async function download(path, filename, query) {
  const options = { query, headers: { Accept: 'application/pdf, application/json' } };
  let res = await open(path, options);

  if (res.status === 401) {
    try {
      await refreshSession();
    } catch {
      setAccessToken(null);
      onAuthFailure();
      throw toError(res, await readBody(res));
    }
    res = await open(path, options);
  }
  if (!res.ok) throw toError(res, await readBody(res));

  const url = URL.createObjectURL(await res.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: fileNameOf(res) ?? filename });
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// Posts body to a route that answers NDJSON: one JSON object per line, written while the server works
// (e.g. the assistant's steps). Each line goes to onEvent as it arrives; the last one settles the call:
// { type: 'done', ...result } returns the result, { type: 'error', status, message } throws an
// ApiError. A refusal before the stream starts (429, 400, a 401 refreshed once like every call) is the
// usual JSON error. A stream cut before its last line throws too.
async function stream(path, body, onEvent = () => {}) {
  const options = { method: 'POST', body, headers: { Accept: 'application/x-ndjson, application/json' } };
  let res = await open(path, options);

  if (res.status === 401) {
    try {
      await refreshSession();
    } catch {
      setAccessToken(null);
      onAuthFailure();
      throw toError(res, await readBody(res));
    }
    res = await open(path, options);
  }
  if (!res.ok) throw toError(res, await readBody(res));

  const lost = () => new ApiError(0, 'The connection was lost before the answer arrived. Please try again.');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split('\n');
      pending = done ? '' : lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const { type, ...event } = JSON.parse(line);
        if (type === 'done') return event;
        if (type === 'error') {
          const status = event.status ?? 500;
          const message = serverMessage(event) || STATUS_MESSAGES[status] || `Something went wrong (error ${status}). Please try again.`;
          throw new ApiError(status, message, { body: event });
        }
        onEvent({ type, ...event });
      }
      if (done) throw lost();
    }
  } catch (err) {
    // A dropped connection or a garbled line
    throw err instanceof ApiError ? err : lost();
  } finally {
    reader.cancel().catch(() => {});
  }
}

export const api = {
  download,
  stream,
  get: (path, query) => request(path, { query }),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path, query) => request(path, { method: 'DELETE', query }),
};
