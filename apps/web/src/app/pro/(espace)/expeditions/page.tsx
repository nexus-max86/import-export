'use client';

import {
  SHIPMENT_MODE_LABELS,
  SHIPMENT_STATUS_LABELS,
  type OrgParcelPage,
  type OrgShipmentPage,
  type RouteTemplateInfo,
  type ShipmentInfo,
  type ShipmentStatus,
} from '@konzia/shared';
import { Plus, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { DataTable, Pagination, TableTabs, type Column, type Sort } from '@/components/data-table';
import { Drawer } from '@/components/drawer';
import { ProNav } from '@/components/pro-nav';
import { NewShipmentForm, ShipmentDetail, shipmentTone } from '@/components/shipments';
import { StatusPill } from '@/components/status-pill';
import { buttonClass, EmptyState, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useActiveOrg } from '@/lib/use-org';

type Tab = ShipmentStatus | 'all';
const TABS: Tab[] = ['planned', 'in_transit', 'arrived', 'cancelled', 'all'];
const TAB_LABELS: Record<Tab, string> = {
  planned: 'En préparation',
  in_transit: 'En route',
  arrived: 'Arrivées',
  cancelled: 'Annulées',
  all: 'Toutes',
};

const lastStep = (s: ShipmentInfo) => s.events.filter((e) => e.kind !== 'anomaly').at(-1);

export default function ProShipmentsPage() {
  const router = useRouter();
  const org = useActiveOrg();
  const [data, setData] = useState<OrgShipmentPage>();
  const [available, setAvailable] = useState<OrgParcelPage['items']>([]);
  const [steps, setSteps] = useState<RouteTemplateInfo['steps']>([]);
  const [error, setError] = useState<string>();
  const [msg, setMsg] = useState<string>();
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>({ key: 'created', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // Expédition ouverte dans le panneau : gardée à part pour rester affichée si elle change d'onglet.
  const [open, setOpen] = useState<ShipmentInfo>();
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    if (!org) return;
    setError(undefined);
    const params = new URLSearchParams({
      tab,
      dir: sort.dir,
      page: String(page),
      pageSize: String(pageSize),
    });
    if (q) params.set('q', q);
    try {
      const [s, p, t] = await Promise.all([
        api<OrgShipmentPage>(`/org/shipments/page?${params}`, { org }),
        // Colis fermés pas encore rattachés à une expédition.
        api<OrgParcelPage>('/org/parcels/page?tab=to_ship&pageSize=100', { org }),
        api<RouteTemplateInfo[]>('/org/route-templates', { org }),
      ]);
      setData(s);
      setAvailable(p.items);
      setSteps(t.find((x) => x.global)?.steps ?? []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace('/connexion?suite=/pro/expeditions');
      else setError(err instanceof ApiError ? err.message : 'Chargement impossible.');
    }
  }, [org, router, tab, sort, page, pageSize, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const closeDrawer = useCallback(() => setOpen(undefined), []);
  const closeCreate = useCallback(() => setCreating(false), []);

  if (!org) return null;
  const counts = data?.counts;
  const rows = data?.items;

  const columns: Column<ShipmentInfo>[] = [
    {
      key: 'route',
      label: 'Trajet',
      cell: (s) => (
        <span className="whitespace-nowrap">
          {s.origin} → {s.destination}
        </span>
      ),
    },
    {
      key: 'mode',
      label: 'Transport',
      cell: (s) => (
        <span className="flex flex-col">
          <span>{SHIPMENT_MODE_LABELS[s.mode]}</span>
          {s.carrier && <span className="text-xs text-muted">{s.carrier}</span>}
        </span>
      ),
    },
    {
      key: 'parcels',
      label: 'Colis',
      numeric: true,
      cell: (s) => s.parcels.length,
    },
    {
      key: 'step',
      label: 'Dernière étape',
      cell: (s) => {
        const e = lastStep(s);
        return e ? (
          <span className="flex flex-col">
            <span>{e.label}</span>
            <span className="text-xs text-muted">{fmtDate(e.occurredAt)}</span>
          </span>
        ) : (
          <span className="text-muted">—</span>
        );
      },
    },
    {
      key: 'tracking',
      label: 'N° de suivi',
      hideable: true,
      cell: (s) =>
        s.trackingNumber ? (
          <span className="font-mono text-[13px]">{s.trackingNumber}</span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'created',
      label: 'Créée le',
      sortKey: 'created',
      hideable: true,
      cell: (s) => <span className="whitespace-nowrap text-muted">{fmtDate(s.createdAt)}</span>,
    },
    {
      key: 'status',
      label: 'Statut',
      cell: (s) => (
        <StatusPill tone={shipmentTone(s.status)}>{SHIPMENT_STATUS_LABELS[s.status]}</StatusPill>
      ),
    },
  ];

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-4 py-8 lg:px-8">
      <ProNav />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-2xl font-bold">Expéditions</h1>
          <p className="text-sm text-muted">
            Une expédition regroupe des colis fermés : chaque étape enregistrée vaut pour tous.
          </p>
        </div>
        <button type="button" onClick={() => setCreating(true)} className={buttonClass('primary')}>
          <Plus aria-hidden size={18} />
          Nouvelle expédition
        </button>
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
      {available.length > 0 && (
        <Notice tone="info">
          {available.length} colis fermé{available.length > 1 ? 's' : ''} en attente d’expédition :
          ouvrez une expédition en préparation pour les y ajouter.
        </Notice>
      )}

      <TableTabs
        label="Filtrer les expéditions"
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPage(1);
        }}
        tabs={TABS.map((t) => ({
          key: t,
          label: TAB_LABELS[t],
          count: counts?.[t],
        }))}
      />

      <DataTable
        label="Expéditions"
        storageKey="pro-expeditions"
        columns={columns}
        rows={rows}
        error={error}
        onRetry={() => void load()}
        sort={sort}
        onSort={(x) => {
          setSort(x);
          setPage(1);
        }}
        activeId={open?.id}
        onOpen={setOpen}
        openLabel={(s) => `Détail de l’expédition ${s.origin} → ${s.destination}`}
        toolbar={
          <label className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 focus-within:ring-2 focus-within:ring-primary sm:w-80">
            <Search aria-hidden size={16} className="text-muted" />
            <span className="sr-only">Rechercher une expédition</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ville, transporteur, suivi, code colis…"
              className="min-w-0 flex-1 border-0 bg-transparent text-sm shadow-none outline-none focus-visible:shadow-none"
            />
          </label>
        }
        card={(s) => (
          <>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <strong>
                {s.origin} → {s.destination}
              </strong>
              <StatusPill tone={shipmentTone(s.status)}>
                {SHIPMENT_STATUS_LABELS[s.status]}
              </StatusPill>
            </span>
            <span className="text-sm text-muted">
              {[SHIPMENT_MODE_LABELS[s.mode], `${s.parcels.length} colis`, lastStep(s)?.label]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </>
        )}
        empty={
          <EmptyState
            title={search || tab !== 'all' ? 'Aucune expédition ici' : 'Aucune expédition'}
          >
            {search || tab !== 'all'
              ? 'Aucune expédition ne correspond à cette recherche ou à cet onglet.'
              : 'Créez une expédition, puis ajoutez-y vos colis fermés.'}
          </EmptyState>
        }
      />
      {data && data.total > 0 && (
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          onPage={setPage}
          onPageSize={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}

      <Drawer
        open={Boolean(open)}
        title={open ? `${open.origin} → ${open.destination}` : 'Expédition'}
        onClose={closeDrawer}
      >
        {open && (
          <div className="px-5 py-4">
            <ShipmentDetail
              org={org}
              shipment={open}
              available={available}
              steps={steps}
              onChanged={(m) => {
                setMsg(m);
                void load();
                // Rafraîchit l'expédition ouverte (statut, colis, étapes), même hors de l'onglet.
                void api<ShipmentInfo>(`/org/shipments/${open.id}`, { org }).then(
                  setOpen,
                  () => undefined,
                );
              }}
            />
          </div>
        )}
      </Drawer>

      <Drawer open={creating} title="Nouvelle expédition" onClose={closeCreate}>
        <div className="px-5 py-4">
          <NewShipmentForm
            org={org}
            onCreated={(s) => {
              setCreating(false);
              setMsg('Expédition créée.');
              setOpen(s);
              void load();
            }}
          />
        </div>
      </Drawer>
    </main>
  );
}
