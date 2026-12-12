// The assistant's chat for the widget. A chat belongs to one browser tab: its id is kept in
// sessionStorage, so a reload brings the chat back, while another tab (or device) has its own chat
// and the assistant never mixes their questions. The first question of a tab starts a chat (the
// server sends its id back); "New chat" forgets it. The server keeps a chat 30 days.
// A question is sent to the streamed route: while the answer is on its way, `steps` lists what the
// assistant has done so far (searching, thinking, a tool), which the widget shows (chatSteps.js).
import { useCallback, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { sameStep } from './chatSteps.js';
import { replacedOpenCards } from './ActionCard.jsx';

export const CHAT_ID_KEY = 'advisely.chatbot.chatId';

// sessionStorage can be unavailable (blocked storage, some private modes): the chat then lasts until
// the page is reloaded
function readChatId() {
  try {
    return window.sessionStorage.getItem(CHAT_ID_KEY);
  } catch {
    return null;
  }
}

function storeChatId(chatId) {
  try {
    if (chatId) window.sessionStorage.setItem(CHAT_ID_KEY, chatId);
    else window.sessionStorage.removeItem(CHAT_ID_KEY);
  } catch {
    // kept in memory only (chatId ref)
  }
}

export function useChat() {
  const location = useLocation();
  const [messages, setMessages] = useState([]);
  // idle | loading (earlier messages) | sending (waiting for an answer)
  const [status, setStatus] = useState('idle');
  // While sending: the assistant's steps so far, [{ step, activity }], the same step never twice in a row
  const [steps, setSteps] = useState([]);
  const [error, setError] = useState(null);
  const loaded = useRef(false);
  const chatId = useRef(readChatId());

  const setChatId = (id) => {
    chatId.current = id || null;
    storeChatId(chatId.current);
  };

  // Called when the widget opens; only the first time reaches the server, and only when this tab
  // already has a chat
  const load = useCallback(async () => {
    if (loaded.current) return;
    loaded.current = true;
    const id = chatId.current;
    if (!id) return;
    setStatus('loading');
    try {
      const { messages: saved } = await api.get(`/chatbot/chats/${id}`);
      // Earlier messages go first: a question sent while they were loading must not be replaced.
      // After "New chat" pressed meanwhile, they belong to a chat this tab has left
      if (chatId.current === id) setMessages((current) => [...saved, ...current]);
    } catch (err) {
      if (err.status === 404) {
        // The chat expired or was deleted: this tab starts a new one with its next question
        if (chatId.current === id) setChatId(null);
      } else {
        loaded.current = false;
        setError(err.message);
      }
    } finally {
      setStatus('idle');
    }
  }, []);

  // Shows the question at once, then the answer. Returns false when it failed, so the widget keeps
  // the text for the student to send again.
  const send = useCallback(
    async (text) => {
      const message = text.trim();
      if (!message) return false;
      setError(null);
      setMessages((list) => [...list, { role: 'user', content: message, links: [] }]);
      setStatus('sending');
      setSteps([]);
      const onEvent = ({ type, step, activity }) => {
        if (type !== 'step') return;
        setSteps((list) => (sameStep(list.at(-1), { step, activity }) ? list : [...list, { step, activity }]));
      };
      try {
        const body = { message, pagePath: location.pathname };
        if (chatId.current) body.chatId = chatId.current;
        const { reply, links, cards, chatId: answeredIn } = await api.stream('/chatbot/messages/stream', body, onEvent);
        if (answeredIn) setChatId(answeredIn);
        // fresh: drawn from data loaded just now (a card from an earlier visit offers to reload it)
        setMessages((list) => [
          ...replacedOpenCards(list, cards),
          { role: 'assistant', content: reply, links, cards: cards ?? [], fresh: true },
        ]);
        return true;
      } catch (err) {
        setMessages((list) => list.slice(0, -1));
        setError(err.message);
        return false;
      } finally {
        setStatus('idle');
        setSteps([]);
      }
    },
    [location.pathname]
  );

  // A card's action was confirmed or discarded ({ card, message } from /chatbot/actions/…): the card
  // keeps its new state in the chat (so a newer card of the same kind never marks a sent one as
  // replaced), and the outcome line the server added to the chat ("Done: …") is shown at the end
  const applyAction = useCallback(({ card, message } = {}) => {
    setMessages((list) => {
      const updated = card
        ? list.map((item) =>
            item.cards?.some((c) => c?.actionId === card.actionId)
              ? { ...item, cards: item.cards.map((c) => (c?.actionId === card.actionId ? card : c)) }
              : item
          )
        : list;
      return message ? [...updated, { role: 'assistant', links: [], cards: [], ...message }] : updated;
    });
  }, []);

  // "New chat": empties the panel and forgets this tab's chat at once; the server copy is deleted in
  // the background (if that fails, it expires after 30 days, and no tab can reach it any more)
  const newChat = useCallback(() => {
    const id = chatId.current;
    setChatId(null);
    setMessages([]);
    setError(null);
    if (id) api.del(`/chatbot/chats/${id}`).catch(() => {});
  }, []);

  return { messages, status, steps, error, load, send, newChat, applyAction };
}
