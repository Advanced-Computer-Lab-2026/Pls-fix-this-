// Service: the assistant's manager. For one question it loads the student and the chat it was asked
// in, gathers what the assistant needs (facts, pages, rules, knowledge-base entries), runs the
// assistant with the student's own tools, keeps only links to pages the student may open, and saves
// the turn in that chat. The tools read through other modules' services; two of them prepare an
// action (a study-room booking, a message to the advisor) that only the student's click carries out:
// confirmAction, through actions/ and the module that owns it.
//
// A chat is one browser tab's conversation (chatbot.model.js): the assistant only remembers the
// questions asked in the same chat, never those of another tab or device of the same student.
import mongoose from 'mongoose';
import Chat from './chatbot.model.js';
import { NotFoundError } from '../../core/errors/AppError.js';
import { getProfile } from '../users/users.service.js';
import {
  CONVERSATION_DAYS,
  MAX_STORED_MESSAGES,
  actionCard,
  actionIdsOf,
  actionOutcomeText,
  dedupeCards,
  withoutDuplicateCharts,
  extractLinks,
  lastUserMessage,
  pagesFor,
  trimHistory,
  withLiveAction,
  withToolPages,
} from './chatbot.rules.js';
import { SITE_PAGES, linkablePages } from './knowledge/sitePages.js';
import { retrieveKnowledge } from './knowledge/retriever.js';
import { buildSystemPrompt } from './agent/systemPrompt.js';
import { runAgent } from './agent/agent.js';
import { toolsFor, withCards, withProgress } from './tools/index.js';
import * as actions from './actions/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_ANSWER = "Sorry, I couldn't put an answer together for that. Could you ask it another way?";
const noProgress = () => {};

// Answers one question for this student without saving anything (the eval script uses it too).
// user: req.user; history: earlier messages [{ role, content }]
// onStep, when given, hears what the assistant is doing, for the widget: { step: 'searching' } (the
// knowledge base), { step: 'thinking' } (the model), { step: 'tool', activity } (a tool, see
// TOOL_ACTIVITY in chatbot.rules.js)
// chatId: the chat the answer will be saved in, so an action the tools prepare knows where to add
// its outcome (none for the eval script)
// Returns { reply, links, cards, toolCalls, guardrail }. cards: what the tools attached for the widget
// to draw under the answer (e.g. the Living plan, a proposed booking); none when a guard answered
// instead of the model. The last two are for the eval scripts, never sent to the student: guardrail
// says which guard refused instead of the model, or null
export async function answerQuestion(user, { message, pagePath }, history = [], { onStep = noProgress, chatId = null } = {}) {
  const profile = await getProfile(user.id);
  const pages = pagesFor(SITE_PAGES, profile.studentType);
  onStep({ step: 'searching' });
  // A short follow-up ("can I download it?") is searched together with the student's last question
  const knowledge = await retrieveKnowledge(message, profile.studentType, { previousQuestion: lastUserMessage(history) });
  const systemPrompt = buildSystemPrompt({ profile, pages, pagePath, knowledge });
  onStep({ step: 'thinking' });
  // The student is bound into the tools here; the model only ever picks a tool and its small input
  const cards = [];
  const { text, toolCalls, guardrail = null } = await runAgent({
    systemPrompt,
    history,
    message,
    tools: withCards(withProgress(toolsFor(profile.studentType), onStep), cards),
    ctx: { user, profile, chatId },
  });
  const linkable = linkablePages(pages);
  const { reply, links: written } = extractLinks(text, linkable);
  // An answer from a tool about one page (the Living plan) always ends with a link to that page
  const links = guardrail ? written : withToolPages(written, toolCalls, linkable);
  const shown = guardrail ? [] : dedupeCards(cards);
  return { reply: withoutDuplicateCharts(reply, shown) || NO_ANSWER, links, cards: shown, toolCalls, guardrail };
}

// One of this student's chats, or null (none given, expired, deleted, or another student's)
const findChat = (user, chatId) => Chat.findOne({ _id: chatId, student: user.id }).select('messages').lean();

// POST /chatbot/messages -> { reply, links, cards, chatId }
// POST /chatbot/messages/stream: the same, with onStep reporting the assistant's steps on the way
// Without a chatId (the tab's first question, or after "New chat") a new chat starts. An unknown
// chatId also starts one, so a tab left open past the chat's expiry keeps working, and a chatId of
// another student's chat is never read.
export async function sendMessage(user, { message, pagePath, chatId }, { onStep } = {}) {
  const chat = chatId ? await findChat(user, chatId) : null;
  // A new chat's id is chosen now, so an action prepared during this answer belongs to it
  const id = chat?._id ?? new mongoose.Types.ObjectId();
  const history = trimHistory(await withLiveCards(user, chat?.messages ?? []));
  const { reply, links, cards } = await answerQuestion(user, { message, pagePath }, history, {
    onStep,
    chatId: id,
  });

  const now = new Date();
  const turn = [
    { role: 'user', content: message, createdAt: now },
    { role: 'assistant', content: reply, links, ...(cards.length ? { cards } : {}), createdAt: now },
  ];
  const expiresAt = new Date(now.getTime() + CONVERSATION_DAYS * DAY_MS);
  if (chat) {
    await Chat.updateOne(
      { _id: chat._id, student: user.id },
      { $push: { messages: { $each: turn, $slice: -MAX_STORED_MESSAGES } }, $set: { expiresAt } }
    );
    return { reply, links, cards, chatId: String(chat._id) };
  }
  const created = await Chat.create({ _id: id, student: user.id, messages: turn, expiresAt });
  return { reply, links, cards, chatId: String(created._id) };
}

// A chat's messages with each action card in its live state (booked, sent, discarded, replaced,
// failed or expired since the answer was saved): for the widget, and for the model's history
async function withLiveCards(user, messages) {
  const ids = actionIdsOf(messages);
  if (!ids.length) return messages;
  const live = await actions.findActions(user, ids);
  const now = new Date();
  return messages.map((message) =>
    message.cards?.length ? { ...message, cards: message.cards.map((card) => withLiveAction(card, live, now)) } : message
  );
}

// GET /chatbot/chats/:chatId -> { messages: [{ role, content, links, cards, createdAt }] }
export async function getChat(user, chatId) {
  const chat = await findChat(user, chatId);
  if (!chat) throw new NotFoundError('Chat not found');
  const messages = await withLiveCards(user, chat.messages);
  return {
    messages: messages.map(({ role, content, links, cards, createdAt }) => ({
      role,
      content,
      links: links ?? [],
      cards: cards ?? [],
      createdAt,
    })),
  };
}

// The outcome of a confirmed action as the assistant's next message in the chat that proposed it, in
// fixed words, so the chat (and the model, next question) knows the room was booked or the message
// sent. -> the message, as getChat gives it
async function addOutcome(user, action) {
  const now = new Date();
  const message = { role: 'assistant', content: actionOutcomeText(action), links: [], cards: [], createdAt: now };
  if (action.chat) {
    await Chat.updateOne(
      { _id: action.chat, student: user.id },
      {
        $push: { messages: { $each: [{ role: 'assistant', content: message.content, createdAt: now }], $slice: -MAX_STORED_MESSAGES } },
        $set: { expiresAt: new Date(now.getTime() + CONVERSATION_DAYS * DAY_MS) },
      }
    );
  }
  return message;
}

// POST /chatbot/actions/:actionId/confirm { body? }: the student pressed the card's button and
// confirmed. The booking or message is carried out once, by the module that owns it.
// -> { card, message }: the card's new state (done, or failed with the reason) and the outcome line
// added to the chat. 404 for another student's action, 409 when it was already done, discarded or expired
export async function confirmAction(user, actionId, { body } = {}) {
  const action = await actions.confirmAction(user, actionId, { body });
  return { card: actionCard(action), message: await addOutcome(user, action) };
}

// POST /chatbot/actions/:actionId/dismiss: "Not now" / "Discard" -> { card }
export async function dismissAction(user, actionId) {
  return { card: actionCard(await actions.dismissAction(user, actionId)) };
}

// DELETE /chatbot/chats/:chatId ("New chat"). A chat already gone is fine: the result is the same
export async function deleteChat(user, chatId) {
  await Chat.deleteOne({ _id: chatId, student: user.id });
}
