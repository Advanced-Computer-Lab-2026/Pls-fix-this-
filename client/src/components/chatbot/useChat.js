// The assistant's conversation for the widget: loads the earlier messages once, sends a question
// with the page it was asked from, and starts over. The server keeps the conversation (30 days).
import { useCallback, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../lib/api.js';

export function useChat() {
  const location = useLocation();
  const [messages, setMessages] = useState([]);
  // idle | loading (earlier messages) | sending (waiting for an answer)
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const loaded = useRef(false);

  // Called when the widget opens; only the first time reaches the server
  const load = useCallback(async () => {
    if (loaded.current) return;
    loaded.current = true;
    setStatus('loading');
    try {
      const { messages: saved } = await api.get('/chatbot/conversation');
      // Earlier messages go first: a question sent while they were loading must not be replaced
      setMessages((current) => [...saved, ...current]);
    } catch (err) {
      loaded.current = false;
      setError(err.message);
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
      try {
        const { reply, links } = await api.post('/chatbot/messages', { message, pagePath: location.pathname });
        setMessages((list) => [...list, { role: 'assistant', content: reply, links }]);
        return true;
      } catch (err) {
        setMessages((list) => list.slice(0, -1));
        setError(err.message);
        return false;
      } finally {
        setStatus('idle');
      }
    },
    [location.pathname]
  );

  const reset = useCallback(async () => {
    setError(null);
    try {
      await api.del('/chatbot/conversation');
      setMessages([]);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  return { messages, status, error, load, send, reset };
}
