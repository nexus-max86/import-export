'use client';

import type { OrderSummary } from '@konzia/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ClientShell } from '@/components/client-shell';
import { TableTabs } from '@/components/data-table';
import { OrderList } from '@/components/order-list';
import { buttonClass, EmptyState, Loading } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

type Tab = 'active' | 'done' | 'all';
const DONE = ['completed', 'cancelled'];

export default function MyOrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderSummary[]>();
  const [tab, setTab] = useState<Tab>('active');
  useEffect(() => {
    api<OrderSummary[]>('/orders').then(setOrders, (err: unknown) => {
      if (err instanceof ApiError && err.status === 401)
        router.replace('/connexion?suite=/commandes');
    });
  }, [router]);
  const active = orders?.filter((o) => !DONE.includes(o.status)) ?? [];
  const done = orders?.filter((o) => DONE.includes(o.status)) ?? [];
  const shown = tab === 'active' ? active : tab === 'done' ? done : (orders ?? []);
  return (
    <ClientShell width="max-w-3xl">
      <h1 className="font-display text-2xl font-bold">Mes commandes</h1>
      {!orders && <Loading />}
      {orders?.length === 0 && (
        <EmptyState
          title="Aucune commande pour l’instant"
          action={
            <Link href="/demande" className={buttonClass('primary')}>
              Demander un devis
            </Link>
          }
        >
          Une commande est créée quand vous acceptez un devis.
        </EmptyState>
      )}
      {orders && orders.length > 0 && (
        <>
          <TableTabs
            label="Filtrer mes commandes"
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'active', label: 'En cours', count: active.length },
              { key: 'done', label: 'Terminées ou annulées', count: done.length },
              { key: 'all', label: 'Toutes', count: orders.length },
            ]}
          />
          {shown.length === 0 ? (
            <p className="text-sm text-muted">Aucune commande dans cet onglet.</p>
          ) : (
            <OrderList orders={shown} href={(o) => `/commandes/${o.id}`} />
          )}
        </>
      )}
    </ClientShell>
  );
}
