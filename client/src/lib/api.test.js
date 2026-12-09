// @vitest-environment node
// api.stream: reading an NDJSON answer (the assistant's streamed route) with fetch replaced by a fake
// server whose body arrives in the chunks given, split anywhere, even inside a line.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from './api.js';

const encoder = new TextEncoder();

function respond(chunks, { status = 200, type = 'application/x-ndjson; charset=utf-8' } = {}) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': type } })));
}

const line = (event) => `${JSON.stringify(event)}\n`;

afterEach(() => vi.unstubAllGlobals());

describe('api.stream', () => {
  it('hands each step to onEvent as it arrives and returns the last line, even split across chunks', async () => {
    const text = line({ type: 'step', step: 'searching' }) + line({ type: 'step', step: 'tool', activity: 'schedule' });
    respond([text.slice(0, 10), text.slice(10, 50), text.slice(50), line({ type: 'done', reply: 'Hi', links: [], chatId: 'c1' })]);
    const events = [];

    const result = await api.stream('/chatbot/messages/stream', { message: 'Hi' }, (event) => events.push(event));

    expect(result).toEqual({ reply: 'Hi', links: [], chatId: 'c1' });
    expect(events).toEqual([
      { type: 'step', step: 'searching' },
      { type: 'step', step: 'tool', activity: 'schedule' },
    ]);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/api/chatbot/messages/stream');
    expect(options.method).toBe('POST');
    expect(options.headers.Accept).toMatch(/application\/x-ndjson/);
  });

  it("throws the server's error line as an ApiError with its status", async () => {
    respond([line({ type: 'step', step: 'thinking' }), line({ type: 'error', status: 504, message: 'The assistant took too long.' })]);
    const error = await api.stream('/chatbot/messages/stream', { message: 'Hi' }).catch((err) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(504);
    expect(error.message).toBe('The assistant took too long.');
  });

  it('throws when the stream ends before its last line', async () => {
    respond([line({ type: 'step', step: 'thinking' })]);
    const error = await api.stream('/chatbot/messages/stream', { message: 'Hi' }).catch((err) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toMatch(/connection was lost/);
  });

  it('throws a refusal before the stream as the usual JSON error', async () => {
    respond([JSON.stringify({ message: 'You are sending messages too quickly.' })], { status: 429, type: 'application/json' });
    const error = await api.stream('/chatbot/messages/stream', { message: 'Hi' }).catch((err) => err);
    expect(error.status).toBe(429);
    expect(error.message).toBe('You are sending messages too quickly.');
  });
});
