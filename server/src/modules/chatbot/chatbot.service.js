// Service: the assistant's manager. For one question it loads the student and the chat it was asked
// in, gathers what the assistant needs (facts, pages, rules, knowledge-base entries), runs the
// assistant with the student's own read-only tools, keeps only links to pages the student may open,
// and saves the turn in that chat. It never writes anything else: the tools only read through other
// modules' services.
//
// A chat is one browser tab's conversation (chatbot.model.js): the assistant only remembers the
// questions asked in the same chat, never those of another tab or device of the same student.
import Chat from './chatbot.model.js';
import { NotFoundError } from '../../core/errors/AppError.js';
import { getProfile } from '../users/users.service.js';
import {
  CONVERSATION_DAYS,
  MAX_STORED_MESSAGES,
  extractLinks,
  lastUserMessage,
  pagesFor,
  trimHistory,
} from './chatbot.rules.js';
import { SITE_PAGES, linkablePages } from './knowledge/sitePages.js';
import { retrieveKnowledge } from './knowledge/retriever.js';
import { buildSystemPrompt } from './agent/systemPrompt.js';
import { runAgent } from './agent/agent.js';
import { toolsFor, withProgress } from './tools/index.js';
import { getPlanner, getWeek, getDay } from '../planner/planner.service.js';
import { cairoCalendarDate } from '../../core/utils/cairoDate.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_ANSWER = "Sorry, I couldn't put an answer together for that. Could you ask it another way?";
const noProgress = () => {};

// Answers one question for this student without saving anything (the eval script uses it too).
// user: req.user; history: earlier messages [{ role, content }]
// onStep, when given, hears what the assistant is doing, for the widget: { step: 'searching' } (the
// knowledge base), { step: 'thinking' } (the model), { step: 'tool', activity } (a tool, see
// TOOL_ACTIVITY in chatbot.rules.js)
// Returns { reply, links, toolCalls, guardrail } (the last two for the eval scripts, never sent to the
// student: guardrail says which guard refused instead of the model, or null)
export async function answerQuestion(user, { message, pagePath }, history = [], { onStep = noProgress } = {}) {
  const profile = await getProfile(user.id);
  const pages = pagesFor(SITE_PAGES, profile.studentType);
  onStep({ step: 'searching' });
  // A short follow-up ("can I download it?") is searched together with the student's last question
  const knowledge = await retrieveKnowledge(message, profile.studentType, { previousQuestion: lastUserMessage(history) });
  const systemPrompt = buildSystemPrompt({ profile, pages, pagePath, knowledge });
  onStep({ step: 'thinking' });
  // The student is bound into the tools here; the model only ever picks a tool and its small input
  const { text, toolCalls, toolResults = [], guardrail = null } = await runAgent({
    systemPrompt,
    history,
    message,
    tools: withProgress(toolsFor(profile.studentType), onStep),
    ctx: { user, profile },
  });
  const { reply, links } = extractLinks(text, linkablePages(pages));
  const cards = toolResults.flatMap((result) => {
    if (!result || result.error) return [];
    if (result.days && result.legend) return [{ type: result.view === 'week' ? 'weekCard' : result.view === 'day' ? 'dayCard' : 'heatmapCard', data: result }];
    if (result.requiresConfirmation) return [{ type: 'deadlineConfirmation', data: result.deadline }];
    if (result.deleted || result.status === 'Completed') return [{ type: 'deadlineList', data: result }];
    return [];
  });
  // Some model providers represent tool messages differently. Build planner cards from the
  // recorded tool call as a reliable UI contract, while the model still receives the tool result
  // and writes the natural-language explanation.
  if (toolCalls.includes('get_semester_heatmap') && !cards.some((card) => card.type === 'heatmapCard')) {
    cards.push({ type: 'heatmapCard', data: await getPlanner(user, profile) });
  }
  if (toolCalls.includes('get_my_week') && !cards.some((card) => card.type === 'weekCard')) {
    cards.push({ type: 'weekCard', data: await getWeek(user, profile, cairoCalendarDate()) });
  }
  if (toolCalls.includes('get_my_day') && !cards.some((card) => card.type === 'dayCard')) {
    cards.push({ type: 'dayCard', data: await getDay(user, profile, cairoCalendarDate()) });
  }
  return { reply: reply || NO_ANSWER, links, cards, toolCalls, guardrail };
}

// One of this student's chats, or null (none given, expired, deleted, or another student's)
const findChat = (user, chatId) => Chat.findOne({ _id: chatId, student: user.id }).select('messages').lean();

// POST /chatbot/messages -> { reply, links, chatId }
// POST /chatbot/messages/stream: the same, with onStep reporting the assistant's steps on the way
// Without a chatId (the tab's first question, or after "New chat") a new chat starts. An unknown
// chatId also starts one, so a tab left open past the chat's expiry keeps working, and a chatId of
// another student's chat is never read.
export async function sendMessage(user, { message, pagePath, chatId }, { onStep } = {}) {
  const chat = chatId ? await findChat(user, chatId) : null;
  const { reply, links, cards } = await answerQuestion(user, { message, pagePath }, trimHistory(chat?.messages ?? []), { onStep });

  const now = new Date();
  const turn = [
    { role: 'user', content: message, createdAt: now },
    { role: 'assistant', content: reply, links, createdAt: now },
  ];
  const expiresAt = new Date(now.getTime() + CONVERSATION_DAYS * DAY_MS);
  if (chat) {
    await Chat.updateOne(
      { _id: chat._id, student: user.id },
      { $push: { messages: { $each: turn, $slice: -MAX_STORED_MESSAGES } }, $set: { expiresAt } }
    );
    return { reply, links, cards, chatId: String(chat._id) };
  }
  const created = await Chat.create({ student: user.id, messages: turn, expiresAt });
  return { reply, links, cards, chatId: String(created._id) };
}

// GET /chatbot/chats/:chatId -> { messages: [{ role, content, links, createdAt }] }
export async function getChat(user, chatId) {
  const chat = await findChat(user, chatId);
  if (!chat) throw new NotFoundError('Chat not found');
  return {
    messages: chat.messages.map(({ role, content, links, createdAt }) => ({
      role,
      content,
      links: links ?? [],
      createdAt,
    })),
  };
}

// DELETE /chatbot/chats/:chatId ("New chat"). A chat already gone is fine: the result is the same
export async function deleteChat(user, chatId) {
  await Chat.deleteOne({ _id: chatId, student: user.id });
}
