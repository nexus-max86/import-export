'use client';

import { TRANSPORT_MODES, type PublishedRate, type TransportMode } from '@konzia/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { inputToMinor, minorToInput } from '@/lib/money-input';

type Row = {
  on: boolean;
  price: string;
  currency: 'USD' | 'CDF';
  min: string;
  max: string;
  note: string;
};

const MODES = Object.keys(TRANSPORT_MODES) as TransportMode[];
const empty: Row = { on: false, price: '', currency: 'USD', min: '', max: '', note: '' };

/** Tarifs publiés (R-10) : prix indicatif au kilo et délai par mode, visibles des clients. */
export function RatesCard({ org }: { org: string }) {
  const [rows, setRows] = useState<Record<TransportMode, Row>>();
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string }>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<PublishedRate[]>('/org/rates', { org }).then(
      (list) =>
        setRows(
          Object.fromEntries(
            MODES.map((m) => {
              const r = list.find((x) => x.mode === m);
              return [
                m,
                r
                  ? {
                      on: true,
                      price: minorToInput(r.pricePerKg),
                      currency: r.currency,
                      min: String(r.leadTimeMinDays),
                      max: String(r.leadTimeMaxDays),
                      note: r.note ?? '',
                    }
                  : { ...empty },
              ];
            }),
          ) as Record<TransportMode, Row>,
        ),
      () => setMsg({ tone: 'error', text: 'Chargement des tarifs impossible.' }),
    );
  }, [org]);

  const set = (m: TransportMode, patch: Partial<Row>) =>
    setRows((r) => (r ? { ...r, [m]: { ...r[m], ...patch } } : r));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!rows) return;
    const rates = [];
    for (const m of MODES) {
      const r = rows[m];
      if (!r.on) continue;
      const price = inputToMinor(r.price);
      if (!price)
        return setMsg({
          tone: 'error',
          text: `${TRANSPORT_MODES[m]} : prix au kilo invalide, par exemple 12,50.`,
        });
      rates.push({
        mode: m,
        pricePerKg: price,
        currency: r.currency,
        leadTimeMinDays: Number(r.min),
        leadTimeMaxDays: Number(r.max),
        note: r.note.trim() || null,
      });
    }
    setBusy(true);
    setMsg(undefined);
    try {
      await api('/org/rates', { org, method: 'PUT', body: { rates } });
      setMsg({
        tone: 'ok',
        text: rates.length ? 'Tarifs publiés sur votre profil.' : 'Plus aucun tarif publié.',
      });
    } catch (err) {
      setMsg({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Enregistrement impossible.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="font-display text-lg font-bold">Tarifs publiés</h2>
      <p className="text-sm text-muted">
        Indicatifs, visibles sur votre profil public et dans l’annuaire : ils aident les clients à
        vous choisir. Le devis reste la seule base de la commande.
      </p>
      {rows && (
        <form onSubmit={save} className="flex flex-col gap-4">
          {MODES.map((m) => {
            const r = rows[m];
            return (
              <fieldset key={m} className="flex flex-col gap-3 rounded-lg border border-line p-3">
                <legend className="px-1">
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={r.on}
                      onChange={(e) => set(m, { on: e.target.checked })}
                    />
                    Publier un tarif {TRANSPORT_MODES[m].toLowerCase()}
                  </label>
                </legend>
                {r.on && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-semibold">Prix au kilo</span>
                      <input
                        value={r.price}
                        onChange={(e) => set(m, { price: e.target.value })}
                        inputMode="decimal"
                        placeholder="12,50"
                        required
                        aria-label={`Prix au kilo, ${TRANSPORT_MODES[m]}`}
                        className="min-h-11 rounded-lg border border-line px-3"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-semibold">Devise</span>
                      <select
                        value={r.currency}
                        onChange={(e) => set(m, { currency: e.target.value as 'USD' | 'CDF' })}
                        className="min-h-11 rounded-lg border border-line bg-surface px-3"
                      >
                        <option value="USD">USD</option>
                        <option value="CDF">CDF</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-semibold">Délai min. (jours)</span>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={r.min}
                        onChange={(e) => set(m, { min: e.target.value })}
                        required
                        className="min-h-11 rounded-lg border border-line px-3"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-semibold">Délai max. (jours)</span>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={r.max}
                        onChange={(e) => set(m, { max: e.target.value })}
                        required
                        className="min-h-11 rounded-lg border border-line px-3"
                      />
                    </label>
                    <label className="col-span-2 flex flex-col gap-1 text-sm sm:col-span-4">
                      <span className="font-semibold">Précision (facultatif)</span>
                      <input
                        value={r.note}
                        onChange={(e) => set(m, { note: e.target.value })}
                        maxLength={300}
                        placeholder="Départ chaque semaine, minimum 1 kg…"
                        className="min-h-11 rounded-lg border border-line px-3"
                      />
                    </label>
                  </div>
                )}
              </fieldset>
            );
          })}
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <Button type="submit" busy={busy} className="self-start">
            Enregistrer les tarifs
          </Button>
        </form>
      )}
    </Card>
  );
}
