import {
  HANDOVER_LABELS,
  MARKETPLACES,
  TRANSPORT_MODES,
  type PublicCommissioner,
} from '@konzia/shared';
import { fmtAmount } from '@/lib/format';

export function Badges({ c }: { c: PublicCommissioner }) {
  return (
    <div className="flex flex-wrap gap-2">
      <span className="rounded-full bg-ok-soft px-2 py-0.5 text-xs font-semibold text-ok">
        Vérifié
      </span>
      {c.isNew && (
        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold">
          Nouveau
        </span>
      )}
      {c.isPlatformOperated && (
        <span className="rounded-full border border-line px-2 py-0.5 text-xs font-semibold">
          Service opéré par Konzia
        </span>
      )}
    </div>
  );
}

export function Summary({ c }: { c: PublicCommissioner }) {
  const cities = [...new Set(c.zones.map((z) => z.cityName))];
  return (
    <p className="text-sm text-muted">
      {[
        cities.join(', '),
        c.transportModes.map((m) => TRANSPORT_MODES[m]).join(', '),
        c.marketplaces.map((m) => MARKETPLACES[m]).join(', '),
      ]
        .filter(Boolean)
        .join(' · ')}
    </p>
  );
}

export function ZonesList({ c }: { c: PublicCommissioner }) {
  if (c.zones.length === 0)
    return <p className="text-sm text-muted">Communes desservies non renseignées.</p>;
  return (
    <ul className="flex flex-col divide-y divide-line text-sm">
      {c.zones.map((z) => (
        <li
          key={`${z.cityName}-${z.zoneName}`}
          className="flex flex-wrap justify-between gap-2 py-2"
        >
          <span>
            {z.zoneName}, {z.cityName}
          </span>
          <span className="text-muted">
            {z.handoverModes.map((m) => HANDOVER_LABELS[m]).join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Tarif le moins cher, en une ligne (cartes de l'annuaire). */
export function RateHint({ c }: { c: PublicCommissioner }) {
  // Tolérant : une réponse plus ancienne de l'API (cache, déploiement en cours) n'a pas de tarifs.
  const r = c.rates?.[0];
  if (!r) return null;
  return (
    <p className="text-sm font-semibold text-ink-2">
      {TRANSPORT_MODES[r.mode]} dès {fmtAmount(r.pricePerKg, r.currency)}/kg · {r.leadTimeMinDays}–
      {r.leadTimeMaxDays} j
    </p>
  );
}

/** Tarifs publiés (R-10) : indicatifs, le devis fait foi. */
export function RatesTable({ c }: { c: PublicCommissioner }) {
  const rates = c.rates ?? [];
  if (rates.length === 0)
    return <p className="text-sm text-muted">Pas de tarif publié : demandez un devis.</p>;
  const updated = rates
    .map((r) => r.updatedAt)
    .sort()
    .at(-1)!;
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full text-sm">
        <caption className="sr-only">Tarifs publiés par mode de transport</caption>
        <thead>
          <tr className="text-left text-xs text-muted">
            <th scope="col" className="py-1.5 font-semibold">
              Transport
            </th>
            <th scope="col" className="py-1.5 text-right font-semibold">
              Prix au kilo
            </th>
            <th scope="col" className="py-1.5 text-right font-semibold">
              Délai
            </th>
          </tr>
        </thead>
        <tbody>
          {rates.map((r) => (
            <tr key={r.mode} className="border-t border-line align-top">
              <td className="py-2">
                <span className="font-semibold">{TRANSPORT_MODES[r.mode]}</span>
                {r.note && <span className="block text-xs text-muted">{r.note}</span>}
              </td>
              <td className="py-2 text-right tabular-nums">
                {fmtAmount(r.pricePerKg, r.currency)}
              </td>
              <td className="py-2 text-right whitespace-nowrap tabular-nums">
                {r.leadTimeMinDays}–{r.leadTimeMaxDays} jours
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted">
        Tarifs indicatifs mis à jour le {new Date(updated).toLocaleDateString('fr-FR')} : le prix
        exact (articles, douane, livraison) vous est donné dans un devis détaillé, avant tout
        paiement.
      </p>
    </div>
  );
}

/** Note moyenne (avis publiés) ; dit clairement quand il n'y a pas encore d'avis. */
export function RatingHint({ c }: { c: PublicCommissioner }) {
  const r = c.reviews;
  if (!r || r.count === 0 || r.average === null)
    return <p className="text-xs text-muted">Pas encore d’avis</p>;
  return (
    <p className="text-sm font-semibold">
      <span aria-hidden className="text-accent">
        ★
      </span>{' '}
      {r.average.toLocaleString('fr-FR', { minimumFractionDigits: 1 })}
      <span className="font-normal text-muted"> · {r.count} avis</span>
    </p>
  );
}
