'use client';

import {
  formatPhone,
  ORDER_STATUS_LABELS,
  whatsappLink,
  type PublicOrderTracking,
} from '@konzia/shared';
import { MessageCircle } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { JourneyBar } from '@/components/journey';
import { StatusPill } from '@/components/status-pill';
import { ParcelTracking } from '@/components/tracking';
import { Card, Loading, Logo, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';

/**
 * Suivi sans compte (retour terrain R1) : ouvert depuis le lien WhatsApp du commissionnaire.
 * Ne montre que les articles et leurs étapes, sans prix, note interne ni coordonnées du client.
 */
export default function PublicTrackingPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicOrderTracking>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    api<PublicOrderTracking>(`/track/${encodeURIComponent(token)}`).then(setData, (err: unknown) =>
      setError(
        err instanceof ApiError && err.status === 404
          ? 'Ce lien de suivi n’est plus actif. Demandez un nouveau lien à votre commissionnaire.'
          : err instanceof ApiError
            ? err.message
            : 'Chargement impossible. Vérifiez votre connexion et réessayez.',
      ),
    );
  }, [token]);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-8">
      <Logo />
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading />}
      {data && <Tracking data={data} />}
      <p className="text-xs text-muted">
        Page de suivi partagée par votre commissionnaire. Gardez ce lien pour vous : toute personne
        qui l’a peut voir l’avancement de cette commande.
      </p>
    </main>
  );
}

function Tracking({ data }: { data: PublicOrderTracking }) {
  const tone =
    data.status === 'completed'
      ? 'ok'
      : data.status === 'in_dispute'
        ? 'bad'
        : data.status === 'ready_for_handover'
          ? 'info'
          : 'warn';
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted">Suivi de commande · {data.organizationName}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-mono text-xl font-bold">{data.orderNumber}</h1>
          <StatusPill tone={tone}>{ORDER_STATUS_LABELS[data.status]}</StatusPill>
        </div>
      </div>
      <JourneyBar status={data.status} />
      {data.handoverConfirmedAt && (
        <Notice tone="ok">Remise confirmée le {fmtDate(data.handoverConfirmedAt)}.</Notice>
      )}
      <Card>
        <h2 className="font-display text-lg font-bold">Articles ({data.items.length})</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {data.items.map((i, idx) => (
            <li key={idx}>
              {i.description} × {i.quantity}
            </li>
          ))}
        </ul>
      </Card>
      {data.parcels.length > 0 && (
        <Card>
          <h2 className="font-display text-lg font-bold">Colis</h2>
          {data.parcels.map((p) => (
            <ParcelTracking key={p.parcelCode} p={p} />
          ))}
        </Card>
      )}
      <Card>
        <h2 className="font-display text-lg font-bold">Étapes de la commande</h2>
        <ol className="flex flex-col gap-2 border-l-2 border-line pl-4 text-sm">
          <li className="flex flex-col">
            <span className="font-semibold">Commande créée</span>
            <span className="text-muted">{fmtDate(data.createdAt)}</span>
          </li>
          {data.statusHistory.map((h, idx) => (
            <li key={idx} className="flex flex-col">
              <span className="font-semibold">{ORDER_STATUS_LABELS[h.status]}</span>
              <span className="text-muted">{fmtDate(h.at)}</span>
            </li>
          ))}
        </ol>
      </Card>
      {data.organizationWhatsapp && (
        <a
          href={whatsappLink(
            data.organizationWhatsapp,
            `Bonjour, je vous écris au sujet de ma commande ${data.orderNumber}.`,
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#1f7a4d] px-4 font-semibold text-white"
        >
          <MessageCircle aria-hidden size={18} />
          Écrire à {data.organizationName} sur WhatsApp
          <span className="sr-only"> ({formatPhone(data.organizationWhatsapp)})</span>
        </a>
      )}
    </>
  );
}
