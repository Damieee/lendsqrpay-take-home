'use client';

import { Bell } from 'lucide-react';
import { useState } from 'react';
import { useMarkNotificationsRead, useNotifications } from '@/hooks/use-notifications';
import { formatDateTime } from '@/lib/format';

export function NotificationBell() {
  const { data } = useNotifications();
  const markRead = useMarkNotificationsRead();
  const [open, setOpen] = useState(false);

  if (!data) {
    return null; // also when the feature is off
  }
  const { unread } = data.meta;

  const toggle = () => {
    if (!open && unread > 0) {
      markRead.mutate();
    }
    setOpen(!open);
  };

  return (
    <div className="relative" onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Bell className="size-4" />
        {unread > 0 ? <span className="absolute top-1 right-1 size-2 rounded-full bg-destructive" /> : null}
      </button>
      {open ? (
        <section
          aria-label="Notifications"
          className="absolute top-full right-0 z-20 mt-2 max-h-96 w-80 overflow-y-auto rounded-2xl border bg-popover p-2 shadow-lg lg:right-auto lg:left-0"
        >
          {data.data.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">No notifications yet</p>
          ) : (
            <ul className="divide-y">
              {data.data.map((item) => (
                <li key={item.id} className="space-y-1 px-3 py-3">
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="text-[13px] text-muted-foreground">{item.body}</p>
                  <time dateTime={item.createdAt} className="text-xs text-muted-foreground">
                    {formatDateTime(item.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
