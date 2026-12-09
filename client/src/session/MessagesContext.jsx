// Advisor chat: how many conversations have unread messages, for the Messages item in the menu.
// Only advisors and advising students chat. The count is checked every 5 seconds while the tab is
// in view (and at once when it comes back); when it goes up, the notifications are reloaded too,
// since every new conversation with unread messages also has a notification.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useSession } from './SessionContext.jsx';
import { useNotifications } from './NotificationsContext.jsx';

export const MESSAGES_POLL_MS = 5000;

const MessagesContext = createContext(null);

// Runs `tick` now and every `ms` while the tab is in view; also when it comes back into view
export function useVisiblePolling(tick, ms, enabled = true) {
  const tickRef = useRef(tick);
  tickRef.current = tick;
  useEffect(() => {
    if (!enabled) return undefined;
    const run = () => {
      if (document.visibilityState === 'visible') tickRef.current();
    };
    run();
    const timer = setInterval(run, ms);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [ms, enabled]);
}

export function MessagesProvider({ children }) {
  const { user, isAdvisingStudent } = useSession();
  const { reload: reloadNotifications } = useNotifications();
  const canChat = user?.role === 'advisor' || (user?.role === 'student' && isAdvisingStudent);
  const [unreadConversations, setUnread] = useState(0);
  const last = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const { unreadConversations: count } = await api.get('/conversations/unread-count');
      if (count > last.current) reloadNotifications();
      last.current = count;
      setUnread(count);
    } catch {
      // A missed check is retried on the next one
    }
  }, [reloadNotifications]);

  useVisiblePolling(refresh, MESSAGES_POLL_MS, canChat);

  const value = useMemo(() => ({ canChat, unreadConversations, refresh }), [canChat, unreadConversations, refresh]);
  return <MessagesContext.Provider value={value}>{children}</MessagesContext.Provider>;
}

// null outside the provider (e.g. on the login screen)
export function useMessages() {
  return useContext(MessagesContext);
}
