'use client';

import { useEffect, useRef, useState } from 'react';
import NotificationList from './NotificationList';
import { useNotifications } from './NotificationsProvider';

export default function NotificationBell() {
  const { items, unread, markRead, markAllRead } = useNotifications();
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (box.current && !box.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function openItem(notification) {
    if (!notification.readAt) markRead([notification.id]);
    setOpen(false);
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        data-testid="notification-bell"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="ft-navbtn relative"
      >
        <svg viewBox="0 0 24 24" className={`h-5 w-5 ${unread > 0 ? 'ft-bell-ring' : ''}`} key={unread} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread > 0 && (
          <span
            data-testid="notification-badge"
            className="ft-count absolute -right-1.5 -top-1.5 !h-5 !min-w-5 !bg-red-500 !px-1 !text-xs !text-white"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="ft-drop fixed inset-x-3 top-[4.5rem] z-40 overflow-hidden rounded-2xl bg-[#fbf8f1] text-[#101a2c] shadow-2xl ring-1 ring-black/10 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="ft-cp-hero flex items-center justify-between !px-4 !py-3">
            <h2 className="text-2xl font-semibold leading-none" style={{ fontFamily: 'var(--font-ft-display)' }}>Notifications</h2>
            <button
              type="button"
              data-testid="notifications-mark-all"
              onClick={markAllRead}
              disabled={unread === 0}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-amber-300 transition hover:bg-white/10 disabled:text-slate-500 disabled:hover:bg-transparent"
            >
              Mark all read
            </button>
          </div>
          <div className="max-h-[min(24rem,70dvh)] overflow-y-auto bg-white">
            <NotificationList items={items} onOpen={openItem} />
          </div>
        </div>
      )}
    </div>
  );
}
