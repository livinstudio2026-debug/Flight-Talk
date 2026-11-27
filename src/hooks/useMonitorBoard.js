'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiJson } from '@/lib/apiClient';
import { EVENTS, MONITOR_CHANNEL } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';

const RELOAD_DELAY_MS = 1500;

export const localDate = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function removeFirst(list, label) {
  const index = list.indexOf(label);
  return index === -1 ? list : [...list.slice(0, index), ...list.slice(index + 1)];
}

function patchChecklist(rooms, event) {
  const item = event?.item;
  if (!item) return rooms;
  return rooms.map((entry) => {
    if (entry.room.id !== event.roomId) return entry;
    const pendingLabels =
      event.kind === 'undone'
        ? entry.pendingLabels.includes(item.label)
          ? entry.pendingLabels
          : [...entry.pendingLabels, item.label]
        : removeFirst(entry.pendingLabels, item.label);
    const newer = !entry.lastUpdate || new Date(item.updatedAt ?? event.at) >= new Date(entry.lastUpdate.at);
    if (!newer) return { ...entry, pendingLabels };
    return {
      ...entry,
      pendingLabels,
      checklist: event.summary ?? entry.checklist,
      lastUpdate: {
        kind: event.kind === 'undone' ? 'reset' : 'completed',
        label: item.label,
        by: event.kind === 'undone' ? null : (event.actor ?? null),
        at: item.updatedAt ?? event.at,
      },
    };
  });
}

const fetchAll = () =>
  Promise.all([apiJson('/api/monitoring/active'), apiJson(`/api/dashboard/summary?date=${localDate()}`)]);

export function useMonitorBoard() {
  const [rooms, setRooms] = useState(null);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [settled, setSettled] = useState(-1);
  const timer = useRef(null);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then(([board, sum]) => {
        if (cancelled) return;
        setRooms(board.rooms);
        setSummary(sum.summary);
        setError('');
        setSettled(tick);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setSettled(tick);
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const load = useCallback(() => setTick((t) => t + 1), []);

  const scheduleLoad = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(load, RELOAD_DELAY_MS);
  }, [load]);

  usePusherChannel(MONITOR_CHANNEL, {
    handlers: {
      [EVENTS.CHECKLIST_UPDATED]: (event) => {
        setRooms((list) => (list ? patchChecklist(list, event) : list));
        scheduleLoad();
      },
      [EVENTS.ROOM_ARCHIVED]: (event) => {
        setRooms((list) => (list ? list.filter((r) => r.room.id !== event?.roomId) : list));
        scheduleLoad();
      },
      [EVENTS.ROOM_CREATED]: scheduleLoad,
      [EVENTS.ROOM_UPDATED]: scheduleLoad,
    },
    onSync: load,
  });

  return { rooms, summary, error, reloading: settled !== tick, reload: load };
}
