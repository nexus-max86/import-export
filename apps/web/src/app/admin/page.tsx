'use client';

import type { AdminOverview } from '@konzia/shared';
import { Activity, ArrowRight, Flag, Scale, ShieldCheck, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { AdminShell, useAdmin } from '@/components/admin';
import { Loading, Notice } from '@/components/ui';

function Kpi({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link
      href={href}
      className="flex flex-col gap-1 rounded-2xl border border-line bg-surface px-5 py-4 text-ink outline-none transition-[border-color] duration-150 hover:border-line-strong focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="text-[13px] font-semibold text-muted">{label}</span>
      <span className="font-display text-[28px] leading-tight font-extrabold tabular-nums">
        {value}
      </span>
    </Link>
  );
}

function Todo({
  icon: Icon,
  title,
  detail,
  href,
  action,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  href: string;
  action: string;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-warn-soft text-warn">
        <Icon aria-hidden size={18} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <strong className="text-sm">{title}</strong>
        <span className="text-xs text-muted">{detail}</span>
      </span>
      <Link
        href={href}
        className="flex items-center gap-1 text-sm font-semibold text-primary-strong hover:underline"
      >
        {action}
        <ArrowRight aria-hidden size={15} />
      </Link>
    </li>
  );
}

/** Petites barres par semaine (une série), avec équivalent texte pour les lecteurs d'écran. */
function Trend({
  title,
  weeks,
  pick,
}: {
  title: string;
  weeks: AdminOverview['weekly'];
  pick: (w: AdminOverview['weekly'][number]) => number;
}) {
  const values = weeks.map(pick);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const label = weeks
    .map((w, i) => `semaine du ${new Date(w.weekStart).toLocaleDateString('fr-FR')} : ${values[i]}`)
    .join(', ');
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-xs text-muted">{total} en 8 semaines</span>
      </div>
      <div role="img" aria-label={`${title} : ${label}`} className="flex h-20 items-end gap-1.5">
        {values.map((v, i) => (
          <span
            key={weeks[i]!.weekStart}
            title={`${v}`}
            className={`flex-1 rounded-t ${i === values.length - 1 ? 'bg-primary' : 'bg-primary-soft'}`}
            style={{ height: `${Math.max(3, (v / max) * 100)}%` }}
          />
        ))}
      </div>
      <span className="text-xs text-muted">
        Cette semaine : <strong className="text-ink tabular-nums">{values.at(-1)}</strong>
      </span>
    </div>
  );
}

export default function AdminHome() {
  const { data: o, error } = useAdmin<AdminOverview>('/admin/overview');
  const todo = o
    ? [
        o.queue.nextVerificationOrgId && {
          icon: ShieldCheck,
          title: `${o.verificationsToReview} dossier(s) de vérification à examiner`,
          detail:
            o.queue.oldestVerificationHours != null
              ? `Le plus ancien attend depuis ${o.queue.oldestVerificationHours < 1 ? 'moins d’1' : o.queue.oldestVerificationHours} h`
              : 'À examiner',
          href: `/admin/commissionnaires/${o.queue.nextVerificationOrgId}`,
          action: 'Examiner le prochain',
        },
        o.queue.nextDisputeId && {
          icon: Scale,
          title: `${o.disputesOpen} litige(s) ouvert(s)`,
          detail: 'Le plus ancien en premier',
          href: `/admin/litiges/${o.queue.nextDisputeId}`,
          action: 'Ouvrir le prochain',
        },
        o.queue.nextReportId && {
          icon: Flag,
          title: `${o.queue.openReports} signalement(s) à traiter`,
          detail: 'Commissionnaires ou avis signalés par les utilisateurs',
          href: '/admin/signalements',
          action: 'Examiner',
        },
      ].filter(Boolean)
    : [];

  return (
    <AdminShell title="Vue globale">
      {error && <Notice tone="error">{error}</Notice>}
      {!o && !error && <Loading lines={3} />}
      {o && (
        <>
          <section
            aria-labelledby="a-todo"
            className="overflow-hidden rounded-2xl border border-line bg-surface"
          >
            <h2 id="a-todo" className="px-5 pt-4 pb-3 font-display text-lg font-bold">
              À traiter
            </h2>
            {todo.length === 0 ? (
              <p className="border-t border-line px-5 py-4 text-sm text-muted">
                Aucun dossier, litige ni signalement en attente.
              </p>
            ) : (
              <ul>{todo.map((t) => t && <Todo key={t.title} {...t} />)}</ul>
            )}
          </section>

          <section
            aria-label="Indicateurs"
            className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3"
          >
            <Kpi label="Utilisateurs" value={o.users} href="/admin/utilisateurs" />
            <Kpi
              label="Commissionnaires approuvés"
              value={o.organizations.approved}
              href="/admin/commissionnaires"
            />
            <Kpi
              label="En attente de dossier"
              value={o.organizations.pending}
              href="/admin/verifications"
            />
            <Kpi
              label="Suspendus"
              value={o.organizations.suspended}
              href="/admin/commissionnaires"
            />
            <Kpi label="Commandes en cours" value={o.ordersActive} href="/admin/commandes" />
            <Kpi label="Commandes terminées" value={o.ordersCompleted} href="/admin/commandes" />
            <Kpi
              label="Paiements déclarés à vérifier"
              value={o.paymentsToVerify}
              href="/admin/paiements"
            />
            <Kpi label="Colis en cours" value={o.parcelsInProgress} href="/admin/colis" />
          </section>

          <section aria-labelledby="a-trends" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="a-trends" className="font-display text-lg font-bold">
                Tendances
              </h2>
              <span className="text-xs text-muted">8 dernières semaines, par semaine</span>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <Trend title="Inscriptions" weeks={o.weekly} pick={(w) => w.signups} />
              <Trend title="Demandes de devis envoyées" weeks={o.weekly} pick={(w) => w.requests} />
              <Trend title="Commandes créées" weeks={o.weekly} pick={(w) => w.orders} />
            </div>
          </section>

          <Link
            href="/admin/sante"
            className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-5 py-4 text-sm font-semibold text-ink hover:border-line-strong"
          >
            <Activity aria-hidden size={18} className="text-muted" />
            Santé de la plateforme : base, Redis, file d’e-mails, configuration
            <ArrowRight aria-hidden size={15} className="ml-auto text-muted" />
          </Link>
        </>
      )}
    </AdminShell>
  );
}
