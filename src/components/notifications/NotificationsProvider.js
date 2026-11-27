'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { mergeNotification } from '@/lib/notifications';
import { EVENTS, userChannel } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';

const LIMIT = 20;
const NotificationsContext = createContext({
  items: [],
  unread: 0,
  loaded: false,
  markRead: async () => {},
  markAllRead: async () => {},
});

export default function NotificationsProvider({ children }) {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiJson(`/api/notifications?limit=${LIMIT}`)
      .then((data) => {
        if (cancelled) return;
        setItems(data.notifications);
        setUnread(data.unread);
        setLoaded(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [syncTick]);

  const sync = useCallback(() => setSyncTick((t) => t + 1), []);

  usePusherChannel(userChannel(user.id), {
    handlers: {
      [EVENTS.NOTIFICATION_NEW]: (event) => {
        const incoming = event?.notification;
        if (!incoming) return;
        setItems((list) => mergeNotification(list, incoming, LIMIT));
        sync();
      },
    },
    onSync: sync,
  });

  const markRead = useCallback(async (ids) => {
    setItems((list) => list.map((n) => (ids.includes(n.id) && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n)));
    try {
      const data = await apiJson('/api/notifications/read', { method: 'POST', json: { ids } });
      setUnread(data.unread);
    } catch {
      setSyncTick((t) => t + 1);
    }
  }, []);

  const markAllRead = useCallback(async () => {
    setItems((list) => list.map((n) => (n.readAt ? n : { ...n, readAt: new Date().toISOString() })));
    setUnread(0);
    try {
      const data = await apiJson('/api/notifications/read', { method: 'POST', json: {} });
      setUnread(data.unread);
    } catch {
      setSyncTick((t) => t + 1);
    }
  }, []);

  const value = useMemo(
    () => ({ items, unread, loaded, markRead, markAllRead }),
    [items, unread, loaded, markRead, markAllRead],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  return useContext(NotificationsContext);
}
