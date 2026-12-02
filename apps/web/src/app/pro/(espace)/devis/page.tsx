'use client';

import {
  ORG_QUOTE_TAB_LABELS,
  ORG_QUOTE_TABS,
  QUOTE_STATUS_LABELS,
  type OrgQuotePage,
  type OrgQuoteRow,
  type OrgQuoteTab,
} from '@konzia/shared';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { DataTable, Pagination, TableTabs, type Column } from '@/components/data-table';
import { ProNav } from '@/components/pro-nav';
import { StatusPill } from '@/components/status-pill';
import { EmptyState } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtAmount, fmtDate } from '@/lib/format';
import { useActiveOrg } from '@/lib/use-org';

function tone(s: OrgQuoteRow['status']) {
  if (s === 'accepted') return 'ok' as const;
  if (s === 'changes_requested') return 'warn' as const;
  if (s === 'sent') return 'info' as const;
  if (s === 'draft') return 'neutral' as const;
  return 'neutral' as const;
}

/** Un devis envoyé expire dans moins de 48 h : à relancer. */
const expiresSoon = (r: OrgQuoteRow) =>
  r.status === 'sent' && new Date(r.validUntil).getTime() - Date.now() < 48 * 3_600_000;

export default function ProQuotesPage() {
  const router = useRouter();
  const org = useActiveOrg();
  const [tab, setTab] = useState<OrgQuoteTab>('sent');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<OrgQuotePage>();
  const [error, setError] = useState<string>();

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
    const params = new URLSearchParams({ tab, page: String(page), pageSize: String(pageSize) });
    if (q) params.set('q', q);
    try {
      setData(await api<OrgQuotePage>(`/org/quotes/page?${params}`, { org }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace('/connexion?suite=/pro/devis');
      else setError(err instanceof ApiError ? err.message : 'Chargement impossible.');
    }
  }, [org, tab, page, pageSize, q, router]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!org) return null;

  const columns: Column<OrgQuoteRow>[] = [
    { key: 'customer', label: 'Client', cell: (r) => r.customerName },
    {
      key: 'status',
      label: 'Statut',
      cell: (r) => (
        <span className="flex flex-col items-start gap-1">
          <StatusPill tone={tone(r.status)}>{QUOTE_STATUS_LABELS[r.status]}</StatusPill>
          {r.changeRequest && (
            <span className="line-clamp-2 text-xs text-ink-2">« {r.changeRequest} »</span>
          )}
        </span>
      ),
    },
    {
      key: 'total',
      label: 'Total',
      numeric: true,
      cell: (r) => (
        <span className="flex flex-col items-end">
          <strong>{fmtAmount(r.totalAmount, r.currency)}</strong>
          <span className="text-xs text-muted">version {r.versionNo}</span>
        </span>
      ),
    },
    {
      key: 'valid',
      label: 'Valable jusqu’au',
      cell: (r) => (
        <span
          className={`whitespace-nowrap ${expiresSoon(r) ? 'font-semibold text-warn' : 'text-muted'}`}
        >
          {fmtDate(r.validUntil)}
        </span>
      ),
    },
    {
      key: 'updated',
      label: 'Dernière activité',
      hideable: true,
      cell: (r) => <span className="whitespace-nowrap text-muted">{fmtDate(r.updatedAt)}</span>,
    },
  ];

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-4 py-8 lg:px-8">
      <ProNav />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">Devis</h1>
        <p className="text-sm text-muted">
          Tous vos devis, du brouillon à l’acceptation. Un nouveau devis se prépare depuis une
          demande reçue.
        </p>
      </div>

      <TableTabs
        label="Filtrer les devis"
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPage(1);
        }}
        tabs={ORG_QUOTE_TABS.map((k) => ({
          key: k,
          label: ORG_QUOTE_TAB_LABELS[k],
          count: data?.counts[k],
        }))}
      />

      <DataTable
        label="Devis"
        storageKey="pro-devis"
        columns={columns}
        rows={data?.items}
        error={error}
        onRetry={() => void load()}
        onOpen={(r) => router.push(`/pro/devis/${r.id}`)}
        openLabel={(r) => `Ouvrir le devis de ${r.customerName}`}
        toolbar={
          <label className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 focus-within:ring-2 focus-within:ring-primary sm:w-80">
            <Search aria-hidden size={16} className="text-muted" />
            <span className="sr-only">Rechercher un devis</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nom du client…"
              className="min-w-0 flex-1 border-0 bg-transparent text-sm shadow-none outline-none focus-visible:shadow-none"
            />
          </label>
        }
        card={(r) => (
          <>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <strong>{r.customerName}</strong>
              <StatusPill tone={tone(r.status)}>{QUOTE_STATUS_LABELS[r.status]}</StatusPill>
            </span>
            <span className="text-sm text-muted">
              {fmtAmount(r.totalAmount, r.currency)} · v{r.versionNo} ·{' '}
              <span className={expiresSoon(r) ? 'font-semibold text-warn' : ''}>
                valable jusqu’au {fmtDate(r.validUntil)}
              </span>
            </span>
            {r.changeRequest && (
              <span className="line-clamp-2 text-sm text-ink-2">« {r.changeRequest} »</span>
            )}
          </>
        )}
        empty={
          <EmptyState title={q ? 'Aucun devis trouvé' : 'Aucun devis ici'}>
            {q
              ? 'Aucun devis ne correspond à ce client.'
              : 'Ouvrez une demande reçue pour préparer un devis.'}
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
    </main>
  );
}
