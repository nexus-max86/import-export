'use client';

import type { OrderDetail } from '@konzia/shared';
import { KeyRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, Card, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { allows, useOrgRole } from '@/lib/use-org-role';

/** Étapes où la remise approche : le code est alors mis en avant. */
const NEAR = ['in_transit', 'at_distribution_point', 'ready_for_handover'];

/** Étapes où le client peut confirmer lui-même la réception (articles arrivés). */
export const RECEIPT_STATUSES = ['at_distribution_point', 'ready_for_handover', 'completed'];

/** Code de remise du client (D-2) : à donner seulement au moment de recevoir ses articles. */
export function CustomerHandoverCode({
  order,
  onChange,
}: {
  order: OrderDetail;
  onChange?: (o: OrderDetail) => void;
}) {
  const h = order.handover;
  if (!h || order.status === 'cancelled') return null;
  if (h.verifiedAt)
    return (
      <Notice tone="ok">
        {h.confirmedBy === 'customer'
          ? `Vous avez confirmé la réception de vos articles le ${fmtDate(h.verifiedAt)}.`
          : `Remise confirmée par votre code le ${fmtDate(h.verifiedAt)}.`}
      </Notice>
    );
  if (!h.code) return null;
  const near = NEAR.includes(order.status) || order.status === 'completed';
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-strong">
          <KeyRound aria-hidden size={20} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-display text-lg font-bold">Code de remise</h2>
          <p
            aria-label={`Code de remise : ${h.code.split('').join(' ')}`}
            className="font-mono text-3xl font-bold tracking-[0.3em] tabular-nums"
          >
            {h.code}
          </p>
          <p className="text-sm text-ink-2">
            {near
              ? 'Donnez ce code au commissionnaire ou au livreur quand vous recevez vos articles, pas avant : il confirme la remise.'
              : 'Vous le donnerez au moment de recevoir vos articles, pas avant.'}
          </p>
        </div>
      </div>
      {onChange && RECEIPT_STATUSES.includes(order.status) && (
        <ConfirmReceipt orderId={order.id} onChange={onChange} />
      )}
    </Card>
  );
}

/**
 * Confirmation facultative par le client (D-2) : quand personne n'a saisi son code à la remise,
 * il confirme lui-même avoir reçu ses articles. Demandée en deux temps pour éviter un appui par
 * erreur : elle a le même effet que le code.
 */
function ConfirmReceipt({
  orderId,
  onChange,
}: {
  orderId: string;
  onChange: (o: OrderDetail) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function confirm() {
    setBusy(true);
    setError(undefined);
    try {
      onChange(await api<OrderDetail>(`/orders/${orderId}/confirm-receipt`, { method: 'POST' }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Confirmation impossible.');
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      {!asking ? (
        <>
          <p className="text-sm text-ink-2">
            Vous avez déjà vos articles et personne n’a demandé votre code ?
          </p>
          <div>
            <Button variant="secondary" onClick={() => setAsking(true)}>
              J’ai reçu mes articles
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm font-semibold">
            Confirmez seulement si vous avez tous vos articles en main : cela vaut remise, comme
            votre code.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button busy={busy} onClick={confirm}>
              Oui, j’ai reçu mes articles
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
              Pas encore
            </Button>
          </div>
        </>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

/** Saisie du code donné par le client (commande, écran des remises). */
export function HandoverCodeForm({
  org,
  orderId,
  onDone,
  label = 'Code donné par le client',
}: {
  org: string;
  orderId: string;
  onDone: (o: OrderDetail) => void;
  label?: string;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      onDone(await api<OrderDetail>(`/org/orders/${orderId}/handover`, { org, body: { code } }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Vérification impossible.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          {label}
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            autoComplete="off"
            pattern="\d{4}"
            maxLength={4}
            required
            className="min-h-11 w-32 rounded-lg border border-line-strong px-3 font-mono text-lg tracking-[0.3em]"
          />
        </label>
        <Button type="submit" busy={busy} disabled={code.length !== 4}>
          Vérifier le code
        </Button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </>
  );
}

/** Confirmation de la remise par le commissionnaire : saisie du code donné par le client. */
export function OrgHandoverCard({
  org,
  order,
  onChange,
}: {
  org: string;
  order: OrderDetail;
  onChange: (o: OrderDetail) => void;
}) {
  const role = useOrgRole(org);
  const h = order.handover;
  if (!h || order.status === 'cancelled') return null;
  if (h.verifiedAt)
    return (
      <Notice tone="ok">
        {h.confirmedBy === 'customer'
          ? `Réception confirmée par le client dans l’application le ${fmtDate(h.verifiedAt)}.`
          : `Remise confirmée par le code du client le ${fmtDate(h.verifiedAt)}.`}
      </Notice>
    );
  if (!allows(role, 'parcel.deliver')) return null;
  return (
    <Card>
      <h2 className="font-display text-lg font-bold">Confirmer la remise</h2>
      <p className="text-sm text-muted">
        À la remise, demandez au client le code à 4 chiffres affiché dans son application. Vous ne
        le connaissez pas : il prouve que le client a bien reçu ses articles.
      </p>
      <HandoverCodeForm org={org} orderId={order.id} onDone={onChange} />
    </Card>
  );
}
