// Service: the assistant's manager. For one question it loads the student and their conversation,
// gathers what the assistant needs (facts, pages, rules, knowledge-base entries), runs the assistant
// with the student's own read-only tools, keeps only links to pages the student may open, and saves
// the turn. It never writes anything else: the tools only read through other modules' services.
import Conversation from './chatbot.model.js';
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
import { toolsFor } from './tools/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_ANSWER = "Sorry, I couldn't put an answer together for that. Could you ask it another way?";

// Answers one question for this student without saving anything (the eval script uses it too).
// user: req.user; history: earlier messages [{ role, content }]
// Returns { reply, links, toolCalls, guardrail } (the last two for the eval scripts, never sent to the
// student: guardrail says which guard refused instead of the model, or null)
export async function answerQuestion(user, { message, pagePath }, history = []) {
  const profile = await getProfile(user.id);
  const pages = pagesFor(SITE_PAGES, profile.studentType);
  // A short follow-up ("can I download it?") is searched together with the student's last question
  const knowledge = await retrieveKnowledge(message, profile.studentType, { previousQuestion: lastUserMessage(history) });
  const systemPrompt = buildSystemPrompt({ profile, pages, pagePath, knowledge });
  // The student is bound into the tools here; the model only ever picks a tool and its small input
  const { text, toolCalls, guardrail = null } = await runAgent({
    systemPrompt,
    history,
    message,
    tools: toolsFor(profile.studentType),
    ctx: { user, profile },
  });
  const { reply, links } = extractLinks(text, linkablePages(pages));
  return { reply: reply || NO_ANSWER, links, toolCalls, guardrail };
}

// POST /chatbot/messages -> { reply, links }
export async function sendMessage(user, { message, pagePath }) {
  const conversation = await Conversation.findOne({ student: user.id }).select('messages').lean();
  const { reply, links } = await answerQuestion(user, { message, pagePath }, trimHistory(conversation?.messages ?? []));

  const now = new Date();
  await Conversation.updateOne(
    { student: user.id },
    {
      $push: {
        messages: {
          $each: [
            { role: 'user', content: message, createdAt: now },
            { role: 'assistant', content: reply, links, createdAt: now },
          ],
          $slice: -MAX_STORED_MESSAGES,
        },
      },
      $set: { expiresAt: new Date(now.getTime() + CONVERSATION_DAYS * DAY_MS) },
    },
    { upsert: true }
  );
  return { reply, links };
}

// GET /chatbot/conversation -> { messages: [{ role, content, links, createdAt }] }
export async function getConversation(user) {
  const conversation = await Conversation.findOne({ student: user.id }).select('messages').lean();
  return {
    messages: (conversation?.messages ?? []).map(({ role, content, links, createdAt }) => ({
      role,
      content,
      links: links ?? [],
      createdAt,
    })),
  };
}

// DELETE /chatbot/conversation
export async function resetConversation(user) {
  await Conversation.deleteOne({ student: user.id });
}
