'use client';

import {
  MARKETPLACES,
  SUPPLIER_STATUS_LABELS,
  type PurchasableItem,
  type SupplierOrderInfo,
  type SupplierOrderStatus,
} from '@konzia/shared';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataTable, TableTabs, type Column, type Sort } from '@/components/data-table';
import { Drawer, DrawerSection } from '@/components/drawer';
import { ProNav } from '@/components/pro-nav';
import { NewPurchaseForm, ReceiveForm } from '@/components/purchases';
import { StatusPill } from '@/components/status-pill';
import { Button, Card, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtAmount, fmtDate } from '@/lib/format';
import { useActiveOrg } from '@/lib/use-org';

type Tab = 'buy' | 'progress' | 'received' | 'closed' | 'all';
const TAB_STATUSES: Record<Exclude<Tab, 'buy' | 'all'>, SupplierOrderStatus[]> = {
  progress: ['placed', 'shipped_by_seller', 'partially_received'],
  received: ['received'],
  closed: ['refunded', 'cancelled'],
};
const LIST_LIMIT = 200; // plafond de GET /org/supplier-orders (les plus récents)

function tone(s: SupplierOrderStatus) {
  if (s === 'received') return 'ok' as const;
  if (s === 'partially_received') return 'warn' as const;
  if (s === 'shipped_by_seller') return 'info' as const;
  return 'neutral' as const;
}

const qty = (so: SupplierOrderInfo) => ({
  bought: so.items.reduce((n, i) => n + i.qtyPurchased, 0),
  received: so.items.reduce((n, i) => n + i.qtyReceived, 0),
});
const orderNumbers = (so: SupplierOrderInfo) => [...new Set(so.items.map((i) => i.orderNumber))];

export default function ProPurchasesPage() {
  const router = useRouter();
  const org = useActiveOrg();
  const [items, setItems] = useState<PurchasableItem[]>();
  const [list, setList] = useState<SupplierOrderInfo[]>();
  const [error, setError] = useState<string>();
  const [msg, setMsg] = useState<string>();
  const [tab, setTab] = useState<Tab>();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>({ key: 'date', dir: 'desc' });
  const [openId, setOpenId] = useState<string>();
  const [receiving, setReceiving] = useState(false);

  const load = useCallback(async () => {
    if (!org) return;
    setError(undefined);
    try {
      const [i, l] = await Promise.all([
        api<PurchasableItem[]>('/org/purchasable-items', { org }),
        api<SupplierOrderInfo[]>('/org/supplier-orders', { org }),
      ]);
      setItems(i);
      setList(l);
      // Premier affichage : le panier s'il reste des articles à acheter, sinon les achats en cours.
      setTab((t) => t ?? (i.some((x) => x.quantity > x.qtyPurchased) ? 'buy' : 'progress'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace('/connexion?suite=/pro/achats');
      else setError(err instanceof ApiError ? err.message : 'Chargement impossible.');
    }
  }, [org, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const closeDrawer = useCallback(() => {
    setOpenId(undefined);
    setReceiving(false);
  }, []);

  const toBuy = useMemo(() => items?.filter((i) => i.quantity > i.qtyPurchased) ?? [], [items]);
  const counts = useMemo(() => {
    const by = (sts: SupplierOrderStatus[]) =>
      list?.filter((so) => sts.includes(so.status)).length ?? 0;
    return {
      buy: toBuy.reduce((n, i) => n + (i.quantity - i.qtyPurchased), 0),
      progress: by(TAB_STATUSES.progress),
      received: by(TAB_STATUSES.received),
      closed: by(TAB_STATUSES.closed),
      all: list?.length ?? 0,
    };
  }, [list, toBuy]);

  const rows = useMemo(() => {
    if (!list || !tab || tab === 'buy') return undefined;
    const q = search.trim().toLowerCase();
    const sign = sort.dir === 'asc' ? 1 : -1;
    return list
      .filter((so) => tab === 'all' || TAB_STATUSES[tab].includes(so.status))
      .filter(
        (so) =>
          !q ||
          so.storeName.toLowerCase().includes(q) ||
          (so.externalRef ?? '').toLowerCase().includes(q) ||
          (so.sellerTrackingNumber ?? '').toLowerCase().includes(q) ||
          so.items.some(
            (i) =>
              i.orderNumber.toLowerCase().includes(q) || i.description.toLowerCase().includes(q),
          ),
      )
      .sort((a, b) =>
        sort.key === 'amount'
          ? sign * (a.amount - b.amount)
          : sign * a.purchasedAt.localeCompare(b.purchasedAt),
      );
  }, [list, tab, search, sort]);

  if (!org) return null;
  const open = list?.find((so) => so.id === openId);

  async function markShipped(so: SupplierOrderInfo) {
    setError(undefined);
    try {
      const updated = await api<SupplierOrderInfo>(`/org/supplier-orders/${so.id}`, {
        org: org!,
        method: 'PATCH',
        body: { status: 'shipped_by_seller' },
      });
      setList((l) => l?.map((x) => (x.id === so.id ? updated : x)));
      setMsg('Achat marqué « expédié par le vendeur ».');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action impossible.');
    }
  }

  const columns: Column<SupplierOrderInfo>[] = [
    {
      key: 'store',
      label: 'Vendeur',
      cell: (so) => (
        <span className="flex flex-col">
          <span>{so.storeName}</span>
          {so.marketplace && (
            <span className="text-xs font-normal text-muted">{MARKETPLACES[so.marketplace]}</span>
          )}
        </span>
      ),
    },
    {
      key: 'date',
      label: 'Acheté le',
      sortKey: 'date',
      cell: (so) => <span className="whitespace-nowrap text-muted">{fmtDate(so.purchasedAt)}</span>,
    },
    {
      key: 'orders',
      label: 'Commandes',
      cell: (so) => (
        <span className="flex flex-wrap gap-x-2 font-mono text-[13px]">
          {orderNumbers(so).map((n) => (
            <span key={n} className="whitespace-nowrap">
              {n}
            </span>
          ))}
        </span>
      ),
    },
    {
      key: 'received',
      label: 'Reçus',
      numeric: true,
      cell: (so) => {
        const q = qty(so);
        return (
          <span className={q.received < q.bought ? 'text-ink-2' : 'text-ok'}>
            {q.received}/{q.bought}
          </span>
        );
      },
    },
    {
      key: 'amount',
      label: 'Payé au vendeur',
      sortKey: 'amount',
      numeric: true,
      cell: (so) => <strong>{fmtAmount(so.amount, so.currency)}</strong>,
    },
    {
      key: 'tracking',
      label: 'Suivi vendeur',
      hideable: true,
      cell: (so) =>
        so.sellerTrackingNumber ? (
          <span className="font-mono text-[13px]">{so.sellerTrackingNumber}</span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'status',
      label: 'Statut',
      cell: (so) => (
        <StatusPill tone={tone(so.status)}>{SUPPLIER_STATUS_LABELS[so.status]}</StatusPill>
      ),
    },
  ];

  const blocked = items?.filter((i) => !i.canPurchase && i.quantity > i.qtyPurchased) ?? [];

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-4 py-8 lg:px-8">
      <ProNav />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">Achats chez les vendeurs</h1>
        <p className="text-sm text-muted">
          Les montants payés aux vendeurs restent internes : vos clients ne les voient jamais.
        </p>
      </div>

      {error && (
        <Notice tone="error">
          {error}{' '}
          <button type="button" onClick={() => void load()} className="font-semibold underline">
            Réessayer
          </button>
        </Notice>
      )}
      {msg && <Notice tone="ok">{msg}</Notice>}

      <TableTabs
        label="Rubriques des achats"
        value={tab ?? 'buy'}
        onChange={(t) => {
          setTab(t);
          setMsg(undefined);
        }}
        tabs={[
          { key: 'buy', label: 'À acheter', count: items ? counts.buy : undefined },
          { key: 'progress', label: 'En cours', count: list ? counts.progress : undefined },
          { key: 'received', label: 'Reçus', count: list ? counts.received : undefined },
          { key: 'closed', label: 'Clos', count: list ? counts.closed : undefined },
          { key: 'all', label: 'Tous', count: list ? counts.all : undefined },
        ]}
      />

      {tab === 'buy' && items && (
        <div className="flex max-w-3xl flex-col gap-3">
          <Card>
            <h2 className="font-display text-lg font-bold">Nouvel achat chez un vendeur</h2>
            <p className="text-sm text-muted">
              Cochez les articles achetés ensemble : un panier peut regrouper plusieurs commandes et
              plusieurs clients.
            </p>
            <NewPurchaseForm
              org={org}
              items={items}
              onDone={() => {
                setMsg('Achat enregistré. Suivez-le dans l’onglet « En cours ».');
                void load();
              }}
            />
          </Card>
          {blocked.length > 0 && (
            <p className="text-sm text-muted">
              {blocked.length} article(s) attendent encore un paiement, selon la règle d’achat de
              leur commande : la raison est indiquée dans le panier.
            </p>
          )}
        </div>
      )}

      {tab && tab !== 'buy' && (
        <>
          <DataTable
            label="Achats"
            storageKey="pro-achats"
            columns={columns}
            rows={rows}
            error={error}
            onRetry={() => void load()}
            sort={sort}
            onSort={setSort}
            activeId={openId}
            onOpen={(so) => {
              setOpenId(so.id);
              setReceiving(false);
            }}
            openLabel={(so) => `Détail de l’achat ${so.storeName} du ${fmtDate(so.purchasedAt)}`}
            toolbar={
              <label className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 focus-within:ring-2 focus-within:ring-primary sm:w-80">
                <Search aria-hidden size={16} className="text-muted" />
                <span className="sr-only">Rechercher un achat</span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Vendeur, commande, article, suivi…"
                  className="min-w-0 flex-1 border-0 bg-transparent text-sm shadow-none outline-none focus-visible:shadow-none"
                />
              </label>
            }
            card={(so) => {
              const q = qty(so);
              return (
                <>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{so.storeName}</strong>
                    <StatusPill tone={tone(so.status)}>
                      {SUPPLIER_STATUS_LABELS[so.status]}
                    </StatusPill>
                  </span>
                  <span className="text-sm text-muted">
                    {fmtDate(so.purchasedAt)} · {fmtAmount(so.amount, so.currency)} · {q.received}/
                    {q.bought} reçu(s)
                  </span>
                  <span className="font-mono text-[13px] text-muted">
                    {orderNumbers(so).join(' · ')}
                  </span>
                </>
              );
            }}
            empty={
              <p className="rounded-2xl border border-dashed border-line-strong px-5 py-6 text-sm text-muted">
                {search ? 'Aucun achat ne correspond à cette recherche.' : 'Aucun achat ici.'}
              </p>
            }
          />
          {list?.length === LIST_LIMIT && (
            <p className="text-xs text-muted">
              Seuls les {LIST_LIMIT} achats les plus récents sont affichés.
            </p>
          )}
        </>
      )}

      <Drawer
        open={Boolean(open)}
        title={open ? `${open.storeName} · ${fmtDate(open.purchasedAt)}` : 'Achat'}
        onClose={closeDrawer}
      >
        {open && (
          <>
            <DrawerSection title="Statut">
              <span className="flex flex-wrap items-center gap-2">
                <StatusPill tone={tone(open.status)}>
                  {SUPPLIER_STATUS_LABELS[open.status]}
                </StatusPill>
                <span className="text-sm text-muted">
                  {qty(open).received}/{qty(open).bought} article(s) reçu(s) à l’entrepôt
                </span>
              </span>
              {!['received', 'refunded', 'cancelled'].includes(open.status) && (
                <div className="flex flex-wrap gap-2">
                  {open.status === 'placed' && (
                    <Button variant="ghost" onClick={() => void markShipped(open)}>
                      Expédié par le vendeur
                    </Button>
                  )}
                  {!receiving && (
                    <Button onClick={() => setReceiving(true)}>Réception à l’entrepôt</Button>
                  )}
                </div>
              )}
              {receiving && (
                <ReceiveForm
                  org={org}
                  so={open}
                  onDone={(s) => {
                    setReceiving(false);
                    setList((l) => l?.map((x) => (x.id === s.id ? s : x)));
                    setMsg('Réception enregistrée.');
                    void load();
                  }}
                />
              )}
            </DrawerSection>
            <DrawerSection title="Articles">
              <ul className="flex flex-col gap-2 text-sm">
                {open.items.map((i) => (
                  <li key={i.orderItemId} className="flex flex-col">
                    <span>{i.description}</span>
                    <span className="text-muted">
                      <Link
                        href={`/pro/commandes/${i.orderId}`}
                        className="font-mono font-semibold text-primary-strong hover:underline"
                      >
                        {i.orderNumber}
                      </Link>{' '}
                      · {i.qtyPurchased} acheté(s) · {i.qtyReceived} reçu(s)
                    </span>
                  </li>
                ))}
              </ul>
            </DrawerSection>
            <DrawerSection title="Paiement au vendeur (interne)">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted">Payé</dt>
                <dd className="font-semibold tabular-nums">
                  {fmtAmount(open.amount, open.currency)}
                </dd>
                {open.conversionFeeAmount > 0 && (
                  <>
                    <dt className="text-muted">Frais de conversion</dt>
                    <dd className="tabular-nums">
                      {fmtAmount(open.conversionFeeAmount, open.currency)}
                    </dd>
                  </>
                )}
                {open.externalRef && (
                  <>
                    <dt className="text-muted">Réf. vendeur</dt>
                    <dd className="font-mono">{open.externalRef}</dd>
                  </>
                )}
                {open.sellerTrackingNumber && (
                  <>
                    <dt className="text-muted">Suivi vendeur</dt>
                    <dd className="font-mono">{open.sellerTrackingNumber}</dd>
                  </>
                )}
              </dl>
              {open.note && <p className="text-sm">Note : {open.note}</p>}
            </DrawerSection>
          </>
        )}
      </Drawer>
    </main>
  );
}
