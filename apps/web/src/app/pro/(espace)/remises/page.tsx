'use client';

import { formatPhone, ORDER_STATUS_LABELS, whatsappLink, type HandoverTask } from '@konzia/shared';
import { MapPin, MessageCircle, Phone } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { HandoverCodeForm } from '@/components/handover';
import { ProNav } from '@/components/pro-nav';
import { StatusPill } from '@/components/status-pill';
import { Card, EmptyState, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { allows, useOrgRole } from '@/lib/use-org-role';
import { useActiveOrg } from '@/lib/use-org';

/**
 * Écran du livreur (audit P1-1) : commandes arrivées, adresse et téléphone du client, articles
 * à remettre et saisie du code. Ni montant ni code : le livreur ne voit que ce qu'il remet.
 */
export default function HandoversPage() {
  const org = useActiveOrg();
  const role = useOrgRole(org);
  const [tasks, setTasks] = useState<HandoverTask[]>();
  const [error, setError] = useState<string>();
  const load = useCallback(() => {
    if (!org) return;
    api<HandoverTask[]>('/org/handovers', { org }).then(setTasks, (err: unknown) =>
      setError(err instanceof ApiError ? err.message : 'Chargement impossible.'),
    );
  }, [org]);
  useEffect(load, [load]);
  if (!org) return null;
  const todo = tasks?.filter((t) => !t.confirmedAt) ?? [];
  const done = tasks?.filter((t) => t.confirmedAt) ?? [];
  const canOpen = allows(role, 'order.status.update');
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-10">
      <ProNav />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">Remises</h1>
        <p className="text-sm text-ink-2">
          Commandes arrivées, à remettre aux clients. À la remise, demandez au client le code à 4
          chiffres affiché dans son application.
        </p>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {tasks && todo.length === 0 && (
        <EmptyState title="Rien à remettre pour l’instant">
          Les commandes apparaissent ici dès leur arrivée au point de distribution.
        </EmptyState>
      )}
      {todo.map((t) => (
        <TaskCard key={t.orderId} org={org} task={t} canOpen={canOpen} onDone={load} />
      ))}
      {done.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-bold">Remises confirmées ({done.length})</h2>
          <p className="text-sm text-muted">En attente de clôture par le commissionnaire.</p>
          <ul className="flex flex-col gap-2">
            {done.map((t) => (
              <li
                key={t.orderId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm"
              >
                <span>
                  <span className="font-mono font-semibold">{t.orderNumber}</span> ·{' '}
                  {t.customerName}
                </span>
                <span className="text-muted">
                  {t.confirmedBy === 'customer' ? 'Confirmée par le client' : 'Code vérifié'} le{' '}
                  {fmtDate(t.confirmedAt!)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function TaskCard({
  org,
  task: t,
  canOpen,
  onDone,
}: {
  org: string;
  task: HandoverTask;
  canOpen: boolean;
  onDone: () => void;
}) {
  const place = [t.address, t.landmark, t.zone, t.city].filter(Boolean).join(' · ');
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h2 className="font-display text-lg font-bold">{t.customerName}</h2>
          {canOpen ? (
            <Link
              href={`/pro/commandes/${t.orderId}`}
              className="font-mono text-sm font-semibold text-primary-strong hover:underline"
            >
              {t.orderNumber}
            </Link>
          ) : (
            <span className="font-mono text-sm font-semibold">{t.orderNumber}</span>
          )}
        </div>
        <StatusPill tone={t.status === 'ready_for_handover' ? 'info' : 'warn'}>
          {ORDER_STATUS_LABELS[t.status]}
        </StatusPill>
      </div>
      {place && (
        <p className="flex items-start gap-2 text-sm">
          <MapPin aria-hidden size={16} className="mt-0.5 shrink-0 text-muted" />
          {place}
        </p>
      )}
      {t.customerPhone && (
        <div className="flex flex-wrap gap-2">
          <a
            href={`tel:${t.customerPhone}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-semibold"
          >
            <Phone aria-hidden size={16} />
            Appeler le {formatPhone(t.customerPhone)}
          </a>
          <a
            href={whatsappLink(
              t.customerPhone,
              `Bonjour, je vous apporte la commande ${t.orderNumber}.`,
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-semibold"
          >
            <MessageCircle aria-hidden size={16} />
            WhatsApp
          </a>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">À remettre</h3>
        <ul className="text-sm">
          {t.items.map((i, idx) => (
            <li key={idx}>
              {i.description} × {i.quantity}
            </li>
          ))}
        </ul>
      </div>
      {t.hasCode ? (
        <HandoverCodeForm
          org={org}
          orderId={t.orderId}
          onDone={onDone}
          label={`Code donné par ${t.customerName}`}
        />
      ) : (
        <Notice tone="info">
          Client sans application, donc sans code : remettez les articles, le commissionnaire
          clôturera la commande.
        </Notice>
      )}
    </Card>
  );
}
