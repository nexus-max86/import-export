'use client';

import { ClientShell } from '@/components/client-shell';
import { NotificationCenter } from '@/components/notifications';

export default function NotificationsPage() {
  return (
    <ClientShell width="max-w-2xl">
      <h1 className="font-display text-2xl font-bold">Notifications</h1>
      <NotificationCenter />
    </ClientShell>
  );
}
