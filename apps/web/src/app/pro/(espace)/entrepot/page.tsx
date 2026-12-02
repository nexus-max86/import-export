'use client';

import {
  ITEM_CONDITION_LABELS,
  ITEM_CONDITIONS,
  STOCK_TAB_LABELS,
  STOCK_TABS,
  type ItemCondition,
  type ReceiptPage,
  type ReceiptRow,
  type StockPage,
  type StockRow,
  type StockTab,
  type WarehouseInfo,
} from '@konzia/shared';
import { ClipboardCheck, Search, Warehouse as WarehouseIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BulkBar, DataTable, Pagination, TableTabs, type Column } from '@/components/data-table';
import { Drawer } from '@/components/drawer';
import { ProNav } from '@/components/pro-nav';
import { StatusPill } from '@/components/status-pill';
import { Button, Card, EmptyState, Field, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useActiveOrg } from '@/lib/use-org';
import { allows, useOrgRole } from '@/lib/use-org-role';

type Section = StockTab | 'journal' | 'warehouses';

const errorText = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

/** État principal d'un article en stock (texte toujours affiché, la couleur ne fait que doubler). */
function StockState({ r }: { r: StockRow }) {
  if (r.damaged > 0)
    return <StatusPill tone="bad">{`${r.damaged} endommagé(s) ou incomplet(s)`}</StatusPill>;
  if (r.controlled < r.received)
    return <StatusPill tone="warn">{`${r.received - r.controlled} à contrôler`}</StatusPill>;
  if (r.available > 0) return <StatusPill tone="ok">Disponible</StatusPill>;
  return <StatusPill tone="info">En colis</StatusPill>;
}

/** Contrôle d'articles reçus : entrepôt, puis quantité, état et emplacement par article. */
function ControlForm({
  org,
  rows,
  warehouses,
  onDone,
}: {
  org: string;
  rows: StockRow[];
  warehouses: WarehouseInfo[];
  onDone: (message: string) => void;
}) {
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [conditions, setConditions] = useState<Record<string, ItemCondition>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const items = rows.map((r) => ({
      orderItemId: r.id,
      quantity: Number(f.get(`q-${r.id}`) ?? 0),
      condition: conditions[r.id] ?? 'ok',
      location: String(f.get(`l-${r.id}`) ?? '').trim() || null,
      note: String(f.get(`n-${r.id}`) ?? '').trim() || null,
    }));
    const lines = items.filter((i) => i.quantity > 0);
    if (lines.length === 0) return setError('Indiquez au moins une quantité contrôlée.');
    setBusy(true);
    setError(undefined);
    try {
      await api('/org/item-receipts', { org, body: { warehouseId, items: lines } });
      onDone(`${lines.length} article(s) contrôlé(s).`);
    } catch (err) {
      setError(errorText(err, 'Enregistrement impossible.'));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Entrepôt
        <select
          value={warehouseId}
          onChange={(e) => setWarehouseId(e.target.value)}
          className="min-h-11 rounded-lg border border-line bg-surface px-3 font-normal"
        >
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
              {w.city ? ` · ${w.city}` : ''}
            </option>
          ))}
        </select>
      </label>
      {rows.map((r) => {
        const left = r.received - r.controlled;
        const cond = conditions[r.id] ?? 'ok';
        return (
          <fieldset
            key={r.id}
            className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm"
          >
            <legend className="px-1 font-semibold">{r.description}</legend>
            <span className="text-muted">
              <span className="font-mono">{r.orderNumber}</span> · {r.customerName} · {left} à
              contrôler
            </span>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-muted">Quantité contrôlée</span>
                <input
                  type="number"
                  name={`q-${r.id}`}
                  min={0}
                  max={left}
                  defaultValue={left}
                  aria-label={`Quantité contrôlée pour ${r.description}`}
                  className="min-h-10 rounded-lg border border-line px-2"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-muted">État</span>
                <select
                  value={cond}
                  onChange={(e) =>
                    setConditions((c) => ({ ...c, [r.id]: e.target.value as ItemCondition }))
                  }
                  aria-label={`État de ${r.description}`}
                  className="min-h-10 rounded-lg border border-line bg-surface px-2"
                >
                  {ITEM_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {ITEM_CONDITION_LABELS[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-muted">Emplacement</span>
                <input
                  name={`l-${r.id}`}
                  placeholder="A-03"
                  maxLength={60}
                  defaultValue={r.location ?? ''}
                  className="min-h-10 rounded-lg border border-line px-2"
                />
              </label>
              {cond !== 'ok' && (
                <label className="col-span-2 flex flex-col gap-1">
                  <span className="text-muted">Problème constaté (obligatoire)</span>
                  <input
                    name={`n-${r.id}`}
                    required
                    maxLength={500}
                    className="min-h-10 rounded-lg border border-line px-2"
                  />
                </label>
              )}
            </div>
          </fieldset>
        );
      })}
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" busy={busy} disabled={!warehouseId}>
        Enregistrer le contrôle
      </Button>
    </form>
  );
}

/** Entrepôts : liste, création, désactivation. */
function Warehouses({
  org,
  list,
  canManage,
  onChanged,
}: {
  org: string;
  list: WarehouseInfo[];
  canManage: boolean;
  onChanged: (message: string) => void;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy('create');
    setError(undefined);
    try {
      await api('/org/warehouses', {
        org,
        body: {
          name: String(f.get('whName') ?? ''),
          city: String(f.get('whCity') ?? '').trim() || null,
          address: String(f.get('whAddress') ?? '').trim() || null,
        },
      });
      form.reset();
      onChanged('Entrepôt créé.');
    } catch (err) {
      setError(errorText(err, 'Création impossible.'));
    } finally {
      setBusy(undefined);
    }
  }

  async function toggle(w: WarehouseInfo) {
    setBusy(w.id);
    setError(undefined);
    try {
      await api(`/org/warehouses/${w.id}`, {
        org,
        method: 'PATCH',
        body: { isActive: !w.isActive },
      });
      onChanged(w.isActive ? `« ${w.name} » désactivé.` : `« ${w.name} » réactivé.`);
    } catch (err) {
      setError(errorText(err, 'Action impossible.'));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <section aria-label="Vos entrepôts" className="flex flex-col gap-3">
        {error && <Notice tone="error">{error}</Notice>}
        {list.length === 0 ? (
          <EmptyState title="Aucun entrepôt">
            Créez l’entrepôt où vos articles arrivent (par exemple à Guangzhou) : vous pourrez y
            contrôler chaque article reçu.
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {list.map((w) => (
              <li
                key={w.id}
                className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4"
              >
                <span className="flex items-start justify-between gap-2">
                  <strong className="flex items-center gap-2">
                    <WarehouseIcon aria-hidden size={17} className="text-muted" />
                    {w.name}
                  </strong>
                  {!w.isActive && <StatusPill tone="neutral">Désactivé</StatusPill>}
                </span>
                {(w.city || w.address) && (
                  <span className="text-sm text-muted">
                    {[w.address, w.city].filter(Boolean).join(', ')}
                  </span>
                )}
                <span className="text-sm">
                  <strong className="tabular-nums">{w.unitsHere}</strong> unité(s) contrôlée(s) sur
                  place
                </span>
                {canManage && (
                  <Button
                    variant="ghost"
                    busy={busy === w.id}
                    onClick={() => void toggle(w)}
                    className="self-start"
                  >
                    {w.isActive ? 'Désactiver' : 'Réactiver'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {canManage && (
        <Card>
          <h2 className="font-display text-lg font-bold">Nouvel entrepôt</h2>
          <form onSubmit={create} className="flex flex-col gap-3">
            <Field id="whName" label="Nom" placeholder="Entrepôt Guangzhou" required />
            <Field id="whCity" label="Ville (facultatif)" placeholder="Guangzhou" />
            <Field id="whAddress" label="Adresse (facultatif)" />
            <Button type="submit" busy={busy === 'create'}>
              Créer l’entrepôt
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}

export default function ProWarehousePage() {
  const router = useRouter();
  const org = useActiveOrg();
  const role = useOrgRole(org);
  const [section, setSection] = useState<Section>('to_control');
  const [warehouses, setWarehouses] = useState<WarehouseInfo[]>();
  const [warehouseId, setWarehouseId] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [stock, setStock] = useState<StockPage>();
  const [journal, setJournal] = useState<ReceiptPage>();
  const [error, setError] = useState<string>();
  const [msg, setMsg] = useState<string>();
  const [selected, setSelected] = useState<string[]>([]);
  const [controlling, setControlling] = useState<StockRow[]>();

  // Lien direct vers un onglet (ex. depuis la réception d'un achat : ?onglet=entrepots).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('onglet') === 'entrepots')
      setSection('warehouses');
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const loadWarehouses = useCallback(async () => {
    if (!org) return;
    try {
      setWarehouses(await api<WarehouseInfo[]>('/org/warehouses', { org }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace('/connexion?suite=/pro/entrepot');
      else setError(errorText(err, 'Chargement impossible.'));
    }
  }, [org, router]);

  const load = useCallback(async () => {
    if (!org || section === 'warehouses') return;
    setError(undefined);
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (warehouseId) params.set('warehouseId', warehouseId);
    try {
      if (section === 'journal') {
        setJournal(await api<ReceiptPage>(`/org/item-receipts?${params}`, { org }));
      } else {
        params.set('tab', section);
        if (q) params.set('q', q);
        setStock(await api<StockPage>(`/org/stock?${params}`, { org }));
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace('/connexion?suite=/pro/entrepot');
      else setError(errorText(err, 'Chargement impossible.'));
    }
  }, [org, section, page, pageSize, warehouseId, q, router]);

  useEffect(() => {
    void loadWarehouses();
  }, [loadWarehouses]);
  useEffect(() => {
    void load();
  }, [load]);

  const closeControl = useCallback(() => setControlling(undefined), []);

  if (!org) return null;
  const active = warehouses?.filter((w) => w.isActive) ?? [];
  const canControl = allows(role, 'stock.control');
  // Sélection multiple seulement là où elle sert : les articles à contrôler.
  const selectable = canControl && section === 'to_control';
  const toControlRows = (stock?.items ?? []).filter((r) => r.controlled < r.received);

  const stockColumns: Column<StockRow>[] = [
    {
      key: 'item',
      label: 'Article',
      cell: (r) => <span className="line-clamp-2">{r.description}</span>,
    },
    {
      key: 'order',
      label: 'Commande',
      cell: (r) => (
        <Link
          href={`/pro/commandes/${r.orderId}`}
          className="font-mono text-[13px] font-semibold whitespace-nowrap text-primary-strong hover:underline"
        >
          {r.orderNumber}
        </Link>
      ),
    },
    { key: 'customer', label: 'Client', cell: (r) => r.customerName },
    { key: 'state', label: 'État', cell: (r) => <StockState r={r} /> },
    {
      key: 'qty',
      label: 'Reçus · contrôlés · en colis',
      numeric: true,
      cell: (r) => (
        <span className="text-ink-2">
          {r.received} · {r.controlled} · {r.packed}
        </span>
      ),
    },
    {
      key: 'place',
      label: 'Entrepôt · emplacement',
      hideable: true,
      cell: (r) =>
        r.warehouseName ? (
          <span className="flex flex-col">
            <span>{r.warehouseName}</span>
            {r.location && <span className="font-mono text-xs text-muted">{r.location}</span>}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'last',
      label: 'Dernier contrôle',
      hideable: true,
      cell: (r) => (
        <span className="whitespace-nowrap text-muted">
          {r.lastControlAt ? fmtDate(r.lastControlAt) : '—'}
        </span>
      ),
    },
  ];

  const journalColumns: Column<ReceiptRow>[] = [
    {
      key: 'date',
      label: 'Date',
      cell: (r) => <span className="whitespace-nowrap text-muted">{fmtDate(r.recordedAt)}</span>,
    },
    { key: 'item', label: 'Article', cell: (r) => r.description },
    {
      key: 'order',
      label: 'Commande',
      cell: (r) => (
        <Link
          href={`/pro/commandes/${r.orderId}`}
          className="font-mono text-[13px] font-semibold whitespace-nowrap text-primary-strong hover:underline"
        >
          {r.orderNumber}
        </Link>
      ),
    },
    { key: 'qty', label: 'Quantité', numeric: true, cell: (r) => r.quantity },
    {
      key: 'condition',
      label: 'État',
      cell: (r) => (
        <span className="flex flex-col items-start gap-1">
          <StatusPill tone={r.condition === 'ok' ? 'ok' : 'bad'}>
            {ITEM_CONDITION_LABELS[r.condition]}
          </StatusPill>
          {r.note && <span className="text-xs text-ink-2">{r.note}</span>}
        </span>
      ),
    },
    {
      key: 'place',
      label: 'Entrepôt · emplacement',
      cell: (r) => (
        <span className="flex flex-col">
          <span>{r.warehouseName}</span>
          {r.location && <span className="font-mono text-xs text-muted">{r.location}</span>}
        </span>
      ),
    },
  ];

  const warehouseFilter = warehouses && warehouses.length > 0 && (
    <label className="flex min-h-10 items-center gap-2 text-sm font-semibold">
      Entrepôt
      <select
        value={warehouseId}
        onChange={(e) => {
          setWarehouseId(e.target.value);
          setPage(1);
        }}
        className="min-h-10 rounded-lg border border-line-strong bg-surface px-2 text-sm font-normal"
      >
        <option value="">Tous</option>
        {warehouses.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </label>
  );

  const paging = (p: { page: number; pageSize: number; total: number }) =>
    p.total > 0 && (
      <Pagination
        page={p.page}
        pageSize={p.pageSize}
        total={p.total}
        onPage={setPage}
        onPageSize={(n) => {
          setPageSize(n);
          setPage(1);
        }}
      />
    );

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-4 py-8 lg:px-8">
      <ProNav />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">Entrepôt</h1>
        <p className="text-sm text-muted">
          Les articles reçus, leur contrôle (état, emplacement) et ce qui reste à mettre en colis.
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
      {warehouses && active.length === 0 && section !== 'warehouses' && (
        <Notice tone="info">
          Aucun entrepôt actif : créez-en un dans l’onglet « Entrepôts » pour contrôler les articles
          reçus.
        </Notice>
      )}

      <TableTabs
        label="Rubriques de l’entrepôt"
        value={section}
        onChange={(s) => {
          setSection(s);
          setPage(1);
          setSelected([]);
          setMsg(undefined);
        }}
        tabs={[
          ...STOCK_TABS.map((t) => ({
            key: t as Section,
            label: STOCK_TAB_LABELS[t],
            count: stock?.counts[t],
          })),
          { key: 'journal', label: 'Contrôles', count: journal?.total },
          { key: 'warehouses', label: 'Entrepôts', count: warehouses?.length },
        ]}
      />

      {section === 'warehouses' && warehouses && (
        <Warehouses
          org={org}
          list={warehouses}
          canManage={allows(role, 'warehouse.manage')}
          onChanged={(m) => {
            setMsg(m);
            void loadWarehouses();
          }}
        />
      )}

      {section === 'journal' && (
        <>
          <DataTable
            label="Contrôles enregistrés"
            storageKey="pro-entrepot-controles"
            columns={journalColumns}
            rows={journal?.items}
            error={error}
            onRetry={() => void load()}
            toolbar={warehouseFilter}
            card={(r) => (
              <>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{r.description}</strong>
                  <StatusPill tone={r.condition === 'ok' ? 'ok' : 'bad'}>
                    {ITEM_CONDITION_LABELS[r.condition]}
                  </StatusPill>
                </span>
                <span className="text-sm text-muted">
                  {r.quantity} unité(s) · {r.warehouseName}
                  {r.location ? ` · ${r.location}` : ''} · {fmtDate(r.recordedAt)}
                </span>
                {r.note && <span className="text-sm">{r.note}</span>}
              </>
            )}
            empty={
              <EmptyState title="Aucun contrôle enregistré">
                Les contrôles apparaissent ici, à la réception d’un achat ou depuis l’onglet « À
                contrôler ».
              </EmptyState>
            }
          />
          {journal && paging(journal)}
        </>
      )}

      {section !== 'journal' && section !== 'warehouses' && (
        <>
          {selectable && (
            <BulkBar count={selected.length} onClear={() => setSelected([])}>
              <button
                type="button"
                disabled={active.length === 0}
                onClick={() => setControlling(toControlRows.filter((r) => selected.includes(r.id)))}
                className="flex min-h-9 items-center gap-2 rounded-lg bg-surface px-3 font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-55"
              >
                <ClipboardCheck aria-hidden size={16} />
                Contrôler la sélection
              </button>
            </BulkBar>
          )}
          <DataTable
            label={STOCK_TAB_LABELS[section]}
            storageKey="pro-entrepot-stock"
            columns={stockColumns}
            rows={stock?.items}
            error={error}
            onRetry={() => void load()}
            // Sélection pour contrôler : seulement les articles qui ont encore des unités à contrôler.
            selected={selectable ? selected : undefined}
            onSelectedChange={
              selectable
                ? (ids) => setSelected(ids.filter((id) => toControlRows.some((r) => r.id === id)))
                : undefined
            }
            onOpen={(r) =>
              canControl && r.controlled < r.received && active.length > 0
                ? setControlling([r])
                : router.push(`/pro/commandes/${r.orderId}`)
            }
            openLabel={(r) =>
              canControl && r.controlled < r.received
                ? `Contrôler ${r.description}`
                : `Ouvrir la commande ${r.orderNumber}`
            }
            toolbar={
              <>
                <label className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 focus-within:ring-2 focus-within:ring-primary sm:w-80">
                  <Search aria-hidden size={16} className="text-muted" />
                  <span className="sr-only">Rechercher un article</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Article, commande, client…"
                    className="min-w-0 flex-1 border-0 bg-transparent text-sm shadow-none outline-none focus-visible:shadow-none"
                  />
                </label>
                {warehouseFilter}
              </>
            }
            card={(r) => (
              <>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="line-clamp-1">{r.description}</strong>
                  <StockState r={r} />
                </span>
                <span className="text-sm text-muted">
                  <span className="font-mono">{r.orderNumber}</span> · {r.customerName}
                </span>
                <span className="text-sm text-muted">
                  {r.received} reçu(s) · {r.controlled} contrôlé(s) · {r.packed} en colis
                  {r.warehouseName ? ` · ${r.warehouseName}` : ''}
                  {r.location ? ` · ${r.location}` : ''}
                </span>
              </>
            )}
            empty={
              <EmptyState
                title={q ? 'Aucun article trouvé' : `Rien dans « ${STOCK_TAB_LABELS[section]} »`}
              >
                {q
                  ? 'Aucun article ne correspond à cette recherche.'
                  : section === 'to_control'
                    ? 'Tous les articles reçus sont contrôlés.'
                    : 'Les articles reçus à l’entrepôt apparaissent ici.'}
              </EmptyState>
            }
          />
          {stock && paging(stock)}
        </>
      )}

      <Drawer
        open={Boolean(controlling?.length)}
        title="Contrôler des articles reçus"
        onClose={closeControl}
      >
        {controlling && controlling.length > 0 && (
          <div className="px-5 py-4">
            <ControlForm
              org={org}
              rows={controlling}
              warehouses={active}
              onDone={(m) => {
                setControlling(undefined);
                setSelected([]);
                setMsg(m);
                void load();
                void loadWarehouses();
              }}
            />
          </div>
        )}
      </Drawer>
    </main>
  );
}
