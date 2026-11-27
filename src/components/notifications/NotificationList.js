'use client';

import Link from 'next/link';
import { describeNotification, notificationHref } from '@/lib/notifications';
import { fullTimeOf, timeOf, dayLabel } from '@/lib/format';

export default function NotificationList({ items, onOpen, emptyText = 'No notifications yet.' }) {
  if (items.length === 0) {
    return <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
        <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-slate-900 text-amber-300">🔔</span>
        <p className="text-sm text-slate-500">{emptyText}</p>
      </div>;
  }
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((n) => {
        const href = notificationHref(n);
        const unread = !n.readAt;
        const body = (
          <>
            <span className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${unread ? 'bg-amber-500' : 'bg-transparent'}`}
              />
              <span className="min-w-0">
                <span className={`block text-sm ${unread ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
                  {describeNotification(n)}
                </span>
                <time dateTime={n.createdAt} title={fullTimeOf(n.createdAt)} className="block text-xs text-slate-500">
                  {dayLabel(n.createdAt)} · {timeOf(n.createdAt)}
                </time>
              </span>
            </span>
          </>
        );
        return (
          <li key={n.id} data-testid={`notification-${n.id}`}>
            {href ? (
              <Link href={href} onClick={() => onOpen?.(n)} className="block px-4 py-3 transition hover:bg-amber-50">
                {body}
              </Link>
            ) : (
              <button type="button" onClick={() => onOpen?.(n)} className="block w-full px-4 py-3 text-left transition hover:bg-amber-50">
                {body}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
