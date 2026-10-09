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

function toError(res, body) {
  const retryAfter = Number(res.headers.get('Retry-After')) || null;
  const message = body?.message || `Request failed (${res.status})`;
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
    throw new ApiError(0, 'Could not reach the server. Check your connection and try again.');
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

export const api = {
  download,
  get: (path, query) => request(path, { query }),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path, query) => request(path, { method: 'DELETE', query }),
};
