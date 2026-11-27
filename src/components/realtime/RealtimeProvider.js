'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/apiClient';
import { resetSubscriptions } from '@/lib/pusher/subscriptions';

const KEY = process.env.NEXT_PUBLIC_PUSHER_KEY;
const CLUSTER = process.env.NEXT_PUBLIC_PUSHER_CLUSTER;
const CONFIGURED = Boolean(KEY && CLUSTER);

const RealtimeContext = createContext({ client: null, status: 'disabled' });

// pusher-js states -> what we show: connected | connecting | reconnecting | offline | disabled
const STATUS = {
  connected: 'connected',
  initialized: 'connecting',
  connecting: 'connecting',
  unavailable: 'reconnecting',
  disconnected: 'reconnecting',
  failed: 'offline',
};

/**
 * Posts to one of our own endpoints with apiFetch, so an expired 15-minute access token is
 * refreshed silently (pusher-js' built-in authorizer would just fail with a 401 on reconnect).
 * Errors carry the HTTP status in the message, e.g. "... (HTTP 403)".
 */
function authHandler(endpoint) {
  return async (params, callback) => {
    try {
      const res = await apiFetch(endpoint, {
        method: 'POST',
        json: { socket_id: params.socketId, ...(params.channelName ? { channel_name: params.channelName } : {}) },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.auth) {
        callback(new Error(`${endpoint} refused the request (HTTP ${res.status})`), null);
        return;
      }
      callback(null, data);
    } catch (error) {
      callback(error instanceof Error ? error : new Error('Network error'), null);
    }
  };
}

/**
 * ONE Pusher connection per browser tab, shared by every page (a free Sandbox app allows 100
 * concurrent connections, so we never open one per component).
 */
export default function RealtimeProvider({ children }) {
  const [live, setLive] = useState({ client: null, status: CONFIGURED ? 'connecting' : 'disabled' });

  useEffect(() => {
    if (!CONFIGURED) return undefined;
    let cancelled = false;
    let pusher = null;
    let retryTimer = null;

    // Loaded on demand so the library never runs during server rendering.
    import('pusher-js').then(({ default: Pusher }) => {
      if (cancelled) return;
      pusher = new Pusher(KEY, {
        cluster: CLUSTER,
        forceTLS: true,
        channelAuthorization: { customHandler: authHandler('/api/pusher/auth') },
        userAuthentication: { customHandler: authHandler('/api/pusher/user-auth') },
      });

      pusher.connection.bind('state_change', ({ current }) => {
        if (cancelled) return;
        setLive((prev) => ({ ...prev, status: STATUS[current] ?? 'connecting' }));
        // The server can end a connection on purpose (member removed, account changed). pusher-js
        // may treat that as final, so ask it to connect again; channel auth then decides access.
        clearTimeout(retryTimer);
        if (current === 'disconnected' || current === 'failed') {
          retryTimer = setTimeout(() => !cancelled && pusher.connect(), 3000);
        }
      });

      // Lets the server close THIS user's connections later (removal, deactivation).
      pusher.signin();
      setLive({ client: pusher, status: STATUS[pusher.connection.state] ?? 'connecting' });
    });

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      resetSubscriptions();
      pusher?.disconnect();
    };
  }, []);

  return <RealtimeContext.Provider value={live}>{children}</RealtimeContext.Provider>;
}

/** { client, status } where status is connected | connecting | reconnecting | offline | disabled. */
export function useRealtime() {
  return useContext(RealtimeContext);
}
