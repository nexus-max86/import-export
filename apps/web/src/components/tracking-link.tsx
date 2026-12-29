'use client';

import type { OrderDetail, TrackingLinkInfo } from '@konzia/shared';
import { Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Card, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { allows, useOrgRole } from '@/lib/use-org-role';

/**
 * Lien de suivi sans compte (retour terrain R1) : une page que le client ouvre depuis WhatsApp,
 * sans connexion, avec ses articles et leurs étapes (jamais de prix ni de note interne).
 */
export function OrgTrackingLinkCard({
  org,
  order,
  onLink,
}: {
  org: string;
  order: OrderDetail;
  /** Adresse du lien actif (ou null), pour le message WhatsApp. */
  onLink: (url: string | null) => void;
}) {
  const role = useOrgRole(org);
  const [link, setLink] = useState<TrackingLinkInfo | null>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string>();
  const path = `/org/orders/${order.id}/tracking-link`;

  useEffect(() => {
    api<{ link: TrackingLinkInfo | null }>(path, { org }).then(
      (r) => {
        setLink(r.link);
        onLink(r.link?.url ?? null);
      },
      () => setLink(null),
    );
    // onLink est un setState de la page, donc stable : seule la commande relance la lecture.
  }, [path, org, onLink]);

  async function run(work: () => Promise<TrackingLinkInfo | null>) {
    setBusy(true);
    setError(undefined);
    setCopied(false);
    try {
      const next = await work();
      setLink(next);
      onLink(next?.url ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action impossible.');
    } finally {
      setBusy(false);
    }
  }

  const manage = allows(role, 'order.status.update');
  if (link === undefined || order.status === 'cancelled') return null;
  if (!link && !manage) return null;
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-strong">
          <Link2 aria-hidden size={20} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-display text-lg font-bold">Lien de suivi pour le client</h2>
          <p className="text-sm text-ink-2">
            Le client suit ses articles et leurs étapes sans compte ni mot de passe. Ni prix, ni
            note interne, ni coordonnées n’y figurent.
          </p>
        </div>
      </div>
      {link ? (
        <>
          <p className="rounded-lg bg-sunken p-3 font-mono text-xs break-all select-all">
            {link.url}
          </p>
          <p className="text-sm text-muted">
            Créé le {fmtDate(link.createdAt)} ·{' '}
            {link.lastViewedAt
              ? `ouvert par le client le ${fmtDate(link.lastViewedAt)}`
              : 'pas encore ouvert'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link.url);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? 'Lien copié' : 'Copier le lien'}
            </Button>
            {manage && (
              <>
                <Button
                  variant="ghost"
                  busy={busy}
                  onClick={() => run(() => api<TrackingLinkInfo>(path, { org, method: 'POST' }))}
                >
                  Remplacer le lien
                </Button>
                <Button
                  variant="danger"
                  busy={busy}
                  onClick={() =>
                    run(async () => {
                      await api(path, { org, method: 'DELETE' });
                      return null;
                    })
                  }
                >
                  Désactiver le lien
                </Button>
              </>
            )}
          </div>
          {manage && (
            <p className="text-xs text-muted">
              Remplacer ou désactiver le lien : l’ancienne adresse cesse aussitôt de fonctionner.
            </p>
          )}
        </>
      ) : (
        <div>
          <Button
            variant="secondary"
            busy={busy}
            onClick={() => run(() => api<TrackingLinkInfo>(path, { org, method: 'POST' }))}
          >
            Créer le lien de suivi
          </Button>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}
