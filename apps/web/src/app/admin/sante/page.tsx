'use client';

import type { AdminHealth } from '@konzia/shared';
import type { ReactNode } from 'react';
import { AdminShell, useAdmin } from '@/components/admin';
import { StatusPill } from '@/components/status-pill';
import { Loading, Notice } from '@/components/ui';
import { fmtDate } from '@/lib/format';

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3.5">
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-semibold">{label}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </span>
      <span className="text-sm">{children}</span>
    </li>
  );
}

const up = (s: 'ok' | 'down') =>
  s === 'ok' ? (
    <StatusPill tone="ok">Opérationnelle</StatusPill>
  ) : (
    <StatusPill tone="bad">Injoignable</StatusPill>
  );

/** Santé de la plateforme : sondes réelles et réglages en vigueur, sans aucun secret. */
export default function AdminHealthPage() {
  const { data: h, error } = useAdmin<AdminHealth>('/admin/health');
  const prod = h?.environment === 'production';
  return (
    <AdminShell title="Santé de la plateforme">
      {error && <Notice tone="error">{error}</Notice>}
      {!h && !error && <Loading lines={3} />}
      {h && (
        <>
          <p className="text-sm text-muted">
            Relevé du {fmtDate(h.checkedAt)} · environnement {h.environment}. Les sauvegardes
            tournent dans un service séparé : leur état n’est pas visible d’ici.
          </p>
          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <h2 className="px-5 pt-4 pb-3 font-display text-lg font-bold">Services</h2>
            <ul>
              <Row label="Base de données">{up(h.database)}</Row>
              <Row label="Redis" hint="File d’envoi, limites de débit">
                {up(h.redis)}
              </Row>
            </ul>
          </section>
          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <h2 className="px-5 pt-4 pb-3 font-display text-lg font-bold">E-mails</h2>
            <ul>
              <Row label="Mode d’envoi">
                {h.emails.transport === 'smtp' ? (
                  <StatusPill tone="ok">SMTP (envoi réel)</StatusPill>
                ) : (
                  <StatusPill tone={prod ? 'bad' : 'neutral'}>Factice (aucun envoi)</StatusPill>
                )}
              </Row>
              <Row
                label="En file d’attente"
                hint={
                  h.emails.oldestQueuedMinutes != null
                    ? `Le plus ancien attend depuis ${h.emails.oldestQueuedMinutes} min`
                    : undefined
                }
              >
                <strong className="tabular-nums">{h.emails.queued}</strong>
              </Row>
              <Row label="Envoyés sur 24 h">
                <strong className="tabular-nums">{h.emails.sent24h}</strong>
              </Row>
              <Row label="Échecs définitifs sur 24 h">
                {h.emails.failed24h > 0 ? (
                  <StatusPill tone="bad">{`${h.emails.failed24h} échec(s)`}</StatusPill>
                ) : (
                  <strong className="tabular-nums">0</strong>
                )}
              </Row>
              {h.emails.lastErrors.length > 0 && (
                <Row label="Erreurs fréquentes (7 jours)">
                  <span className="flex flex-col items-end font-mono text-xs">
                    {h.emails.lastErrors.map((e) => (
                      <span key={e.code}>
                        {e.code} × {e.count}
                      </span>
                    ))}
                  </span>
                </Row>
              )}
            </ul>
          </section>
          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <h2 className="px-5 pt-4 pb-3 font-display text-lg font-bold">Configuration</h2>
            <ul>
              <Row label="Alerte d’erreurs (Sentry)">
                {h.errorReporting ? (
                  <StatusPill tone="ok">Active</StatusPill>
                ) : (
                  <StatusPill tone={prod ? 'warn' : 'neutral'}>Non configurée</StatusPill>
                )}
              </Row>
              <Row label="Stockage des fichiers">
                {h.fileStorage === 's3' ? (
                  <StatusPill tone="ok">Stockage objet (S3/R2)</StatusPill>
                ) : (
                  <StatusPill tone={prod ? 'bad' : 'neutral'}>Disque local</StatusPill>
                )}
              </Row>
              <Row label="WhatsApp automatique">
                {h.whatsapp === 'cloud' ? (
                  <StatusPill tone="ok">API Cloud de Meta</StatusPill>
                ) : (
                  <StatusPill tone="neutral">
                    {h.whatsapp === 'fake' ? 'Factice' : 'Désactivé (liens wa.me)'}
                  </StatusPill>
                )}
              </Row>
              <Row label="Lecture des liens produits">
                {h.productFetcher === 'http' ? (
                  <StatusPill tone="ok">Lecture réelle</StatusPill>
                ) : (
                  <StatusPill tone={prod ? 'bad' : 'neutral'}>Données d’exemple</StatusPill>
                )}
              </Row>
            </ul>
          </section>
        </>
      )}
    </AdminShell>
  );
}
