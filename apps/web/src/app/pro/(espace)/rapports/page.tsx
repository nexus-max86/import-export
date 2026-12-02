'use client';

import type { MoneyByCurrency, OrgReport } from '@konzia/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { TableTabs } from '@/components/data-table';
import { ProNav } from '@/components/pro-nav';
import { CsvExportButton } from '@/components/tracking';
import { Loading, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtAmount } from '@/lib/format';
import { useActiveOrg } from '@/lib/use-org';

type Days = '30' | '90' | '365';
const PERIODS: { key: Days; label: string }[] = [
  { key: '30', label: '30 derniers jours' },
  { key: '90', label: '3 derniers mois' },
  { key: '365', label: '12 derniers mois' },
];

const sum = (m: MoneyByCurrency[]) =>
  m.length === 0 ? '0' : m.map((x) => fmtAmount(x.amount, x.currency)).join(' · ');

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-2xl border border-line bg-surface px-5 py-4">
      <span className="text-[13px] font-semibold text-muted">{label}</span>
      <span className="font-display text-2xl leading-tight font-extrabold tabular-nums">
        {value}
      </span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

/** Rapports : chiffres calculés sur la période choisie, et exports Excel. */
export default function ProReportsPage() {
  const router = useRouter();
  const org = useActiveOrg();
  const [days, setDays] = useState<Days>('30');
  const [r, setR] = useState<OrgReport>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!org) return;
    setError(undefined);
    setR(undefined);
    try {
      setR(await api<OrgReport>(`/org/overview/reports?days=${days}`, { org }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace('/connexion?suite=/pro/rapports');
      else if (err instanceof ApiError && err.status === 403)
        setError('Rapports réservés au propriétaire et à la comptabilité.');
      else setError(err instanceof ApiError ? err.message : 'Chargement impossible.');
    }
  }, [org, days, router]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!org) return null;
  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-4 py-8 lg:px-8">
      <ProNav />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">Rapports</h1>
        <p className="text-sm text-muted">
          Chiffres calculés à partir de vos commandes, devis et paiements ; rien n’est estimé.
        </p>
      </div>
      <TableTabs label="Période" value={days} onChange={setDays} tabs={PERIODS} />
      {error && <Notice tone="error">{error}</Notice>}
      {!r && !error && <Loading lines={3} />}
      {r && (
        <>
          <section aria-labelledby="r-orders" className="flex flex-col gap-3">
            <h2 id="r-orders" className="font-display text-lg font-bold">
              Commandes
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
              <Stat label="Créées" value={r.orders.created} />
              <Stat label="Terminées" value={r.orders.completed} />
              <Stat label="Annulées" value={r.orders.cancelled} />
              <Stat label="En cours aujourd’hui" value={r.orders.active} />
            </div>
          </section>

          <section aria-labelledby="r-delay" className="flex flex-col gap-3">
            <h2 id="r-delay" className="font-display text-lg font-bold">
              Délais et devis
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
              <Stat
                label="Durée moyenne d’une commande"
                value={
                  r.delivery.averageDays === null
                    ? '—'
                    : `${r.delivery.averageDays.toLocaleString('fr-FR')} j`
                }
                hint={`De l’acceptation du devis à la remise · ${r.delivery.completed} commande(s) terminée(s)`}
              />
              <Stat
                label="Livrées dans le délai annoncé"
                value={r.delivery.onTimePercent === null ? '—' : `${r.delivery.onTimePercent} %`}
                hint="Délai maximal indiqué dans le devis"
              />
              <Stat
                label="Devis acceptés"
                value={
                  r.quotes.acceptancePercent === null ? '—' : `${r.quotes.acceptancePercent} %`
                }
                hint={`${r.quotes.accepted} sur ${r.quotes.sent} devis envoyé(s) sur la période`}
              />
            </div>
          </section>

          <section aria-labelledby="r-money" className="flex flex-col gap-3">
            <h2 id="r-money" className="font-display text-lg font-bold">
              Montants
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
              <Stat
                label="Commandes créées"
                value={sum(r.money.ordered)}
                hint="Montant total, annulations exclues"
              />
              <Stat
                label="Encaissé et confirmé"
                value={sum(r.money.collected)}
                hint="Paiements confirmés, remboursements déduits"
              />
              <Stat label="Reste dû aujourd’hui" value={sum(r.money.owed)} />
            </div>
          </section>

          <section
            aria-labelledby="r-top"
            className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5"
          >
            <h2 id="r-top" className="font-display text-lg font-bold">
              Clients les plus actifs
            </h2>
            {r.topCustomers.length === 0 ? (
              <p className="text-sm text-muted">Aucune commande sur la période.</p>
            ) : (
              <ol className="flex flex-col divide-y divide-line text-sm">
                {r.topCustomers.map((c) => (
                  <li key={c.name} className="flex justify-between gap-3 py-2">
                    <span>{c.name}</span>
                    <span className="tabular-nums text-muted">{c.orders} commande(s)</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section
            aria-labelledby="r-export"
            className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5"
          >
            <h2 id="r-export" className="font-display text-lg font-bold">
              Exports Excel (CSV)
            </h2>
            <p className="text-sm text-muted">
              Historique complet, quelle que soit la période choisie ci-dessus.
            </p>
            <div className="flex flex-wrap gap-2">
              <CsvExportButton org={org} kind="orders" label="Commandes" />
              <CsvExportButton org={org} kind="payments" label="Paiements" />
              <CsvExportButton org={org} kind="parcels" label="Colis" />
            </div>
          </section>
        </>
      )}
    </main>
  );
}
