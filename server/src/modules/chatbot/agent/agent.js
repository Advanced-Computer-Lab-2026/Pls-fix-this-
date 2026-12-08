// Runs the assistant for one question: LangChain's createAgent with the chat model
// (config/chatbot.js) and this student's tools. The agent calls tools until the model has an
// answer, within a step limit and a time limit. Every failure becomes an AppError with a message a
// student can read. Tests replace the whole run with setAgentForTests (no model, no LangChain).
import { AppError } from '../../../core/errors/AppError.js';
import { getChatModel, loadPackage } from '../../../config/chatbot.js';
import { toLangChainTools } from '../tools/index.js';

// Model and tool steps together: about five rounds of tool calls before the answer
const RECURSION_LIMIT = 12;
const TIMEOUT_MS = 45 * 1000;

let testAgent = null;

// fn({ systemPrompt, history, message, tools, ctx }) -> { text, toolCalls }. The fake gets the plain
// tool definitions and can run them itself (definition.run(ctx, input)).
export function setAgentForTests(fn) {
  testAgent = fn;
}

// A message's type in LangChain 1.x ("ai", "human", "tool"…), with the older accessors as fallback
const typeOf = (message) => message?.type ?? message?.getType?.() ?? message?._getType?.();

// A model's content is a string, or a list of blocks of which only the text ones are the answer
function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => (typeof block === 'string' ? block : block?.type === 'text' ? block.text : ''))
    .join('');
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
// Returns { text, toolCalls }: the answer and the names of the tools it used (for the eval script)
export async function runAgent({ systemPrompt, history, message, tools, ctx }) {
  if (testAgent) return testAgent({ systemPrompt, history, message, tools, ctx });

  let state;
  try {
    const [{ createAgent }, model, boundTools] = await Promise.all([
      loadPackage('langchain'),
      getChatModel(),
      toLangChainTools(tools, ctx),
    ]);
    const agent = createAgent({ model, tools: boundTools, systemPrompt });
    state = await agent.invoke(
      { messages: [...history, { role: 'user', content: message }] },
      { recursionLimit: RECURSION_LIMIT, signal: AbortSignal.timeout(TIMEOUT_MS) }
    );
  } catch (err) {
    throw toAppError(err);
  }

  const messages = state?.messages ?? [];
  const answer = [...messages].reverse().find((candidate) => typeOf(candidate) === 'ai');
  const toolCalls = messages.flatMap((candidate) => candidate.tool_calls ?? []).map((call) => call.name);
  return { text: textOf(answer?.content).trim(), toolCalls };
}
