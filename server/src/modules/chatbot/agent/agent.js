// Runs the assistant for one question: LangChain's createAgent with the chat model
// (config/chatbot.js), this student's tools and the guardrails (guardrails.js: off-topic questions
// refused, emails hidden, code answers replaced). The agent calls tools until the model has an
// answer, within a step limit and a time limit. Every failure becomes an AppError with a message a
// student can read. Tests replace the whole run with setAgentForTests (no model, no LangChain).
import { AppError } from '../../../core/errors/AppError.js';
import { getChatModel, loadPackage } from '../../../config/chatbot.js';
import { toLangChainTools } from '../tools/index.js';
import { messageText, messageType } from '../chatbot.rules.js';
import { GUARD_NAMES, buildGuardrails } from './guardrails.js';

// At most this many rounds of tool calls before the answer
export const MAX_TOOL_ROUNDS = 5;
// LangGraph counts every node it runs toward recursionLimit, middleware hooks included: each tool
// round is the model, the tools, and the email guard before and after the model (4 steps); the
// answer adds the topic guard, the last model call with its two email-guard steps and the answer
// guard (6). Measured with fake models; tests/chatbot.guardrails.test.js checks that 5 rounds fit and
// a 6th doesn't. (Before the guardrails this was 12: 2 per round + 2.)
const RECURSION_LIMIT = 6 + 4 * MAX_TOOL_ROUNDS;
const TIMEOUT_MS = 45 * 1000;

// A refusal message's name -> which guard answered ('topic' | 'answer')
const GUARD_BY_NAME = Object.fromEntries(Object.entries(GUARD_NAMES).map(([kind, name]) => [name, kind]));

let testAgent = null;

// fn({ systemPrompt, history, message, tools, ctx }) -> { text, toolCalls }. The fake gets the plain
// tool definitions and can run them itself (definition.run(ctx, input)).
export function setAgentForTests(fn) {
  testAgent = fn;
}

function toAppError(err) {
  if (err instanceof AppError) return err;
  const name = err?.name ?? '';
  if (name === 'TimeoutError' || name === 'AbortError' || /abort/i.test(err?.message ?? '')) {
    return new AppError(504, 'The assistant took too long to answer. Please try again.');
  }
  if (name === 'GraphRecursionError') {
    return new AppError(502, 'The assistant could not finish this answer. Try asking a shorter or simpler question.');
  }
  if (name === 'OpenRouterRateLimitError' || err?.status === 429) {
    return new AppError(429, 'The assistant is busy right now. Please try again in a minute.');
  }
  if (name === 'OpenRouterAuthError' || err?.status === 401 || err?.status === 402) {
    console.error('[chatbot] OpenRouter refused the request (key or credits):', err.message);
    return new AppError(503, 'The assistant is not available right now.');
  }
  console.error('[chatbot] The model call failed:', err);
  return new AppError(502, 'The assistant could not answer right now. Please try again.');
}

// history: [{ role: 'user'|'assistant', content }]; tools: the student's tool definitions
// (tools/index.js toolsFor); ctx: { user, profile }, the student the tools are bound to.
// Returns { text, toolCalls, guardrail }: the answer, the names of the tools it used, and which
// guard answered instead of the model ('topic' | 'answer', else null), the last two for the eval scripts
export async function runAgent({ systemPrompt, history, message, tools, ctx }) {
  if (testAgent) return testAgent({ systemPrompt, history, message, tools, ctx });

  let state;
  try {
    const [{ createAgent }, model, boundTools, middleware] = await Promise.all([
      loadPackage('langchain'),
      getChatModel(),
      toLangChainTools(tools, ctx),
      buildGuardrails({ profile: ctx.profile }),
    ]);
    const agent = createAgent({ model, tools: boundTools, systemPrompt, middleware });
    state = await agent.invoke(
      { messages: [...history, { role: 'user', content: message }] },
      { recursionLimit: RECURSION_LIMIT, signal: AbortSignal.timeout(TIMEOUT_MS) }
    );
  } catch (err) {
    throw toAppError(err);
  }

  const messages = state?.messages ?? [];
  const answer = [...messages].reverse().find((candidate) => messageType(candidate) === 'ai');
  const toolCalls = messages.flatMap((candidate) => candidate.tool_calls ?? []).map((call) => call.name);
  const toolResults = messages.filter((candidate) => candidate.type === 'tool' || candidate.role === 'tool').flatMap((candidate) => {
    try {
      const content = typeof candidate.content === 'string' ? candidate.content : JSON.stringify(candidate.content);
      return [JSON.parse(content)];
    } catch { return []; }
  });
  return { text: messageText(answer?.content).trim(), toolCalls, toolResults, guardrail: GUARD_BY_NAME[answer?.name] ?? null };
}
