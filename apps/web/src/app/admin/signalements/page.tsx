'use client';

import {
  REPORT_CATEGORY_LABELS,
  REPORT_STATUS_LABELS,
  type AdminPage,
  type AdminReportRow,
  type ReportStatus,
} from '@konzia/shared';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AdminShell, useAdmin } from '@/components/admin';
import { TableTabs } from '@/components/data-table';
import { Stars } from '@/components/reviews';
import { StatusPill } from '@/components/status-pill';
import { Button, EmptyState, Loading, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';

type Action = 'resolved' | 'dismissed' | 'hide' | 'unhide';
const ACTION_LABELS: Record<Action, string> = {
  resolved: 'Marquer comme traité',
  dismissed: 'Classer sans suite',
  hide: 'Masquer l’avis',
  unhide: 'Republier l’avis',
};

/** Décision motivée (toujours journalisée) sur un signalement ou sur l'avis signalé. */
function Decide({ row, onDone }: { row: AdminReportRow; onDone: (msg: string) => void }) {
  const [action, setAction] = useState<Action>();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!action) return;
    setBusy(true);
    setError(undefined);
    try {
      if (action === 'hide' || action === 'unhide')
        await api(`/admin/reviews/${row.targetId}/${action}`, { body: { reason } });
      else
        await api(`/admin/reports/${row.id}/resolve`, {
          body: { decision: action, resolution: reason },
        });
      setAction(undefined);
      setReason('');
      onDone(`${ACTION_LABELS[action]} : fait et journalisé.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action impossible.');
    } finally {
      setBusy(false);
    }
  }

  const actions: Action[] = [
    ...(row.review ? ([row.review.status === 'published' ? 'hide' : 'unhide'] as Action[]) : []),
    ...(row.status === 'open' ? (['resolved', 'dismissed'] as Action[]) : []),
  ];
  if (actions.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button
            key={a}
            variant={a === 'hide' ? 'danger' : 'ghost'}
            onClick={() => setAction(a)}
            aria-pressed={action === a}
          >
            {ACTION_LABELS[a]}
          </Button>
        ))}
      </div>
      {action && (
        <form onSubmit={submit} className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Motif ({ACTION_LABELS[action].toLowerCase()})
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minLength={5}
              maxLength={1000}
              required
              rows={2}
              className="rounded-lg border border-line px-3 py-2 font-normal"
            />
          </label>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={busy}>
              Confirmer
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAction(undefined)}>
              Annuler
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Signalements (R-11) : commissionnaires et avis signalés par les utilisateurs. */
export default function AdminReportsPage() {
  const [status, setStatus] = useState<ReportStatus>('open');
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState<string>();
  const { data, error } = useAdmin<AdminPage<AdminReportRow>>(
    `/admin/reports?status=${status}&pageSize=50&v=${version}`,
  );

  return (
    <AdminShell title="Signalements">
      <p className="text-sm text-muted">
        Chaque décision demande un motif et est inscrite au journal d’audit. L’organisation signalée
        ne voit pas l’auteur du signalement.
      </p>
      {msg && <Notice tone="ok">{msg}</Notice>}
      <TableTabs
        label="Statut des signalements"
        value={status}
        onChange={(s) => {
          setStatus(s);
          setMsg(undefined);
        }}
        tabs={(Object.keys(REPORT_STATUS_LABELS) as ReportStatus[]).map((k) => ({
          key: k,
          label: REPORT_STATUS_LABELS[k],
          count: k === status ? data?.total : undefined,
        }))}
      />
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading lines={2} />}
      {data && data.items.length === 0 && (
        <EmptyState title="Aucun signalement ici">Rien à examiner dans cet onglet.</EmptyState>
      )}
      {data && data.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {data.items.map((r) => (
            <li
              key={r.id}
              className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={r.status === 'open' ? 'warn' : 'neutral'}>
                  {REPORT_STATUS_LABELS[r.status]}
                </StatusPill>
                <strong className="text-sm">{REPORT_CATEGORY_LABELS[r.category]}</strong>
                <span className="text-xs text-muted">
                  {fmtDate(r.createdAt)} · par {r.reporterEmail ?? 'compte supprimé'}
                </span>
              </div>
              <p className="text-sm">
                {r.targetType === 'organization' ? 'Commissionnaire signalé : ' : 'Avis sur '}
                <Link
                  href={`/admin/commissionnaires/${r.organizationId}`}
                  className="font-semibold text-primary-strong underline"
                >
                  {r.organizationName}
                </Link>
              </p>
              {r.review && (
                <blockquote className="flex flex-col gap-1 rounded-lg bg-sunken px-4 py-3 text-sm">
                  <span className="flex items-center gap-2">
                    <Stars rating={r.review.rating} size={14} />
                    {r.review.status === 'hidden' && <StatusPill tone="neutral">Masqué</StatusPill>}
                  </span>
                  {r.review.comment ?? <span className="text-muted">Sans commentaire</span>}
                </blockquote>
              )}
              <p className="text-sm text-ink-2">« {r.details} »</p>
              {r.resolution && (
                <p className="text-sm">
                  <strong>Décision :</strong> {r.resolution}
                </p>
              )}
              <Decide
                row={r}
                onDone={(m) => {
                  setMsg(m);
                  setVersion((v) => v + 1);
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </AdminShell>
  );
}
