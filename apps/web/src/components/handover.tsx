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

/** Code de remise du client (D-2) : à donner seulement au moment de recevoir ses articles. */
export function CustomerHandoverCode({ order }: { order: OrderDetail }) {
  const h = order.handover;
  if (!h || order.status === 'cancelled') return null;
  if (h.verifiedAt)
    return <Notice tone="ok">Remise confirmée par votre code le {fmtDate(h.verifiedAt)}.</Notice>;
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
    </Card>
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
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const h = order.handover;
  if (!h || order.status === 'cancelled') return null;
  if (h.verifiedAt)
    return (
      <Notice tone="ok">Remise confirmée par le code du client le {fmtDate(h.verifiedAt)}.</Notice>
    );
  if (!allows(role, 'parcel.deliver')) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      onChange(await api<OrderDetail>(`/org/orders/${order.id}/handover`, { org, body: { code } }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Vérification impossible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="font-display text-lg font-bold">Confirmer la remise</h2>
      <p className="text-sm text-muted">
        À la remise, demandez au client le code à 4 chiffres affiché dans son application. Vous ne
        le connaissez pas : il prouve que le client a bien reçu ses articles.
      </p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Code donné par le client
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
    </Card>
  );
}
