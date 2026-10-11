// The logged-in user's notifications, shared by the bell in the top bar and the Notifications page,
// so marking one read lowers the bell count at once (req 5)
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api.js';

const NotificationsContext = createContext(null);

export function NotificationsProvider({ children }) {
  const [notifications, setNotifications] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    setError('');
    try {
      const data = await api.get('/notifications');
      if (id !== requestId.current) return;
      setNotifications(data.notifications ?? []);
      setStatus('ready');
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err.message);
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // Shown as read straight away; put back if the server refuses
  const markRead = useCallback(async (notificationId) => {
    setNotifications((list) => list.map((n) => (n.id === notificationId ? { ...n, read: true } : n)));
    try {
      const { notification } = await api.patch(`/notifications/${notificationId}/read`);
      setNotifications((list) => list.map((n) => (n.id === notificationId ? notification : n)));
    } catch (err) {
      setNotifications((list) => list.map((n) => (n.id === notificationId ? { ...n, read: false } : n)));
      throw err;
    }
  }, []);

  const value = useMemo(
    () => ({
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
      status,
      error,
      reload,
      markRead,
    }),
    [notifications, status, error, reload, markRead]
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error('useNotifications must be used inside NotificationsProvider');
  return value;
}
