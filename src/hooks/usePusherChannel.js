'use client';

import { useEffect, useRef } from 'react';
import { useRealtime } from '@/components/realtime/RealtimeProvider';
import { acquireChannel, isAccessDenied, releaseChannel } from '@/lib/pusher/subscriptions';

/**
 * Subscribes to a private channel while the component is mounted.
 *
 *   usePusherChannel(roomChannel(id), {
 *     handlers: { 'checklist:updated': (data) => ... },   // event name -> callback
 *     onSync:   () => refetch(),    // subscribed (first time AND after every reconnect)
 *     onDenied: () => ...,          // the server refused this subscription (HTTP 403)
 *   });
 *
 * Events are not exactly-once and not strictly ordered, and anything published while the browser
 * was offline is gone: `onSync` is where you refetch the real state so nothing is missed.
 * Callbacks may change on every render; the latest ones are always used.
 */
export function usePusherChannel(channelName, { handlers, onSync, onDenied } = {}) {
  const { client } = useRealtime();
  const latest = useRef({ handlers, onSync, onDenied });

  useEffect(() => {
    latest.current = { handlers, onSync, onDenied };
  });

  useEffect(() => {
    if (!client || !channelName) return undefined;
    const channel = acquireChannel(client, channelName);

    const onEvent = (eventName, data) => {
      if (eventName.startsWith('pusher')) return; // pusher:* and pusher_internal:*
      latest.current.handlers?.[eventName]?.(data);
    };
    const onSubscribed = () => latest.current.onSync?.();
    const onError = (info) => {
      if (isAccessDenied(info)) latest.current.onDenied?.(info);
    };

    channel.bind_global(onEvent);
    channel.bind('pusher:subscription_succeeded', onSubscribed);
    channel.bind('pusher:subscription_error', onError);
    // Someone else already holds this subscription: it will not fire "succeeded" again.
    if (channel.subscribed) queueMicrotask(onSubscribed);

    return () => {
      channel.unbind_global(onEvent);
      channel.unbind('pusher:subscription_succeeded', onSubscribed);
      channel.unbind('pusher:subscription_error', onError);
      releaseChannel(client, channelName);
    };
  }, [client, channelName]);
}
