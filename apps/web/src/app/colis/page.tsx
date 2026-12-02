'use client';

import type { CustomerParcelTracking } from '@konzia/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ClientShell } from '@/components/client-shell';
import { TableTabs } from '@/components/data-table';
import { ParcelTracking } from '@/components/tracking';
import { buttonClass, EmptyState, Loading } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

type Tab = 'active' | 'done';

/** Mes colis : tous mes articles en colis, toutes commandes confondues. */
export default function MyParcelsPage() {
  const router = useRouter();
  const [parcels, setParcels] = useState<CustomerParcelTracking[]>();
  const [tab, setTab] = useState<Tab>('active');
  useEffect(() => {
    api<CustomerParcelTracking[]>('/parcels/mine').then(setParcels, (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) router.replace('/connexion?suite=/colis');
      else setParcels([]);
    });
  }, [router]);
  const done = parcels?.filter((p) => p.status === 'delivered' || p.status === 'lost') ?? [];
  const active = parcels?.filter((p) => p.status !== 'delivered' && p.status !== 'lost') ?? [];
  const shown = tab === 'active' ? active : done;

  return (
    <ClientShell width="max-w-3xl">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">Mes colis</h1>
        <p className="text-sm text-muted">
          Vos articles mis en colis par vos commissionnaires, et chaque étape de leur trajet.
        </p>
      </div>
      {!parcels && <Loading />}
      {parcels?.length === 0 && (
        <EmptyState
          title="Aucun colis pour l’instant"
          action={
            <Link href="/commandes" className={buttonClass('secondary')}>
              Voir mes commandes
            </Link>
          }
        >
          Vos articles apparaissent ici dès que le commissionnaire les met en colis.
        </EmptyState>
      )}
      {parcels && parcels.length > 0 && (
        <>
          <TableTabs
            label="Filtrer mes colis"
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'active', label: 'En cours', count: active.length },
              { key: 'done', label: 'Livrés ou perdus', count: done.length },
            ]}
          />
          {shown.length === 0 ? (
            <p className="text-sm text-muted">Aucun colis dans cet onglet.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {shown.map((p) => (
                <li key={p.parcelCode} className="rounded-2xl border border-line bg-surface p-5">
                  <ParcelTracking p={p} withOrders />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </ClientShell>
  );
}
