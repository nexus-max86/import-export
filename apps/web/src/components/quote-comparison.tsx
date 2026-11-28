'use client';

import {
  convertMinor,
  parseRate,
  QUOTE_LINE_KINDS,
  QUOTE_LINE_LABELS,
  QUOTE_STATUS_LABELS,
  type QuoteInfo,
  type QuoteLineKind,
  type QuoteVersionInfo,
} from '@konzia/shared';
import { Clock, Trophy } from 'lucide-react';
import type { ReactNode } from 'react';
import { fmtAmount } from '@/lib/format';

type Compared = { quote: QuoteInfo; v: QuoteVersionInfo };

/** Montant d'un devis en francs congolais, pour comparer des devis en devises différentes. */
function inCdf({ v }: Compared): bigint | null {
  if (v.currency === 'CDF') return BigInt(v.totalAmount);
  const rate = v.fxUsdCdf ? parseRate(v.fxUsdCdf) : null;
  return rate ? convertMinor(BigInt(v.totalAmount), rate) : null;
}

/** Sous-total d'un type de ligne (la réduction est soustraite) et présence d'une estimation. */
function byKind(v: QuoteVersionInfo, kind: QuoteLineKind) {
  const lines = v.lines.filter((l) => l.kind === kind);
  if (lines.length === 0) return null;
  const sum = lines.reduce((n, l) => n + Math.abs(l.amount), 0);
  return { amount: sum, estimate: lines.some((l) => l.isEstimate) };
}

function Badge({ icon: Icon, children }: { icon: typeof Trophy; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-xs font-semibold text-ok">
      <Icon aria-hidden size={13} />
      {children}
    </span>
  );
}

/**
 * Comparaison côte à côte des devis d'une demande (EF-52) : total, détail par poste, délai,
 * validité. Les montants ne sont jamais additionnés : chaque devis accepté devient une commande.
 * Les repères « moins cher » et « plus rapide » sont des faits calculés, pas des recommandations.
 */
export function QuoteComparison({ quotes }: { quotes: QuoteInfo[] }) {
  const list: Compared[] = quotes
    .filter((q) => q.current)
    .map((q) => ({ quote: q, v: q.current! }));
  if (list.length < 2) return null;

  // Moins cher : même devise, ou équivalent CDF connu pour tous (taux copié dans chaque devis).
  const sameCurrency = list.every((c) => c.v.currency === list[0]!.v.currency);
  const comparable = sameCurrency
    ? list.map((c) => BigInt(c.v.totalAmount))
    : list.every((c) => inCdf(c) !== null)
      ? list.map((c) => inCdf(c)!)
      : null;
  const cheapest =
    comparable && comparable.some((x) => x !== comparable[0])
      ? comparable.reduce((min, x) => (x < min ? x : min))
      : null;
  const fastestDays = Math.min(...list.map((c) => c.v.leadTimeMaxDays));
  const fastestUnique =
    list.filter((c) => c.v.leadTimeMaxDays === fastestDays).length < list.length;

  const kinds = QUOTE_LINE_KINDS.filter(
    (k) => k !== 'product' && list.some((c) => c.v.lines.some((l) => l.kind === k)),
  );

  const row = (label: ReactNode, cell: (c: Compared) => ReactNode, strong = false) => (
    <tr className="border-t border-line align-top">
      <th
        scope="row"
        className="sticky left-0 z-10 w-[30%] bg-surface py-2.5 pr-3 pl-4 text-left text-[13px] font-semibold text-ink-2"
      >
        {label}
      </th>
      {list.map((c) => (
        <td
          key={c.quote.id}
          className={`px-2 py-2.5 text-right tabular-nums sm:px-3 ${strong ? 'font-display text-base font-bold sm:text-lg' : ''}`}
        >
          {cell(c)}
        </td>
      ))}
    </tr>
  );

  return (
    <section
      aria-labelledby="compare-title"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-surface py-4"
    >
      <div className="flex flex-col gap-1 px-4">
        <h2 id="compare-title" className="font-display text-lg font-bold">
          Comparer les {list.length} devis
        </h2>
        <p className="text-sm text-muted">
          Côte à côte, poste par poste. Les montants ne s’additionnent pas : chaque devis accepté
          devient une commande séparée, payée directement à son commissionnaire.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px] sm:text-sm [&_th]:tracking-normal [&_th]:normal-case">
          <caption className="sr-only">Comparaison des devis par commissionnaire</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-surface pl-4">
                <span className="sr-only">Critère</span>
              </th>
              {list.map((c) => (
                <th
                  key={c.quote.id}
                  scope="col"
                  className="min-w-[96px] px-2 pb-2 text-right align-bottom sm:min-w-[150px] sm:px-3"
                >
                  <a
                    href={`#devis-${c.quote.id}`}
                    className="font-display text-[15px] font-bold [overflow-wrap:anywhere] text-primary-strong hover:underline"
                  >
                    {c.quote.organizationName}
                  </a>
                  <span className="block text-xs font-normal text-muted">
                    {QUOTE_STATUS_LABELS[c.quote.status]} · v{c.v.versionNo}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row(
              'Total',
              (c) => {
                const i = list.indexOf(c);
                return (
                  <span className="flex flex-col items-end gap-1">
                    {fmtAmount(c.v.totalAmount, c.v.currency)}
                    {cheapest !== null && comparable![i] === cheapest && (
                      <Badge icon={Trophy}>Moins cher</Badge>
                    )}
                  </span>
                );
              },
              true,
            )}
            {!sameCurrency &&
              row('Équivalent en CDF', (c) => {
                const cdf = inCdf(c);
                return cdf !== null ? (
                  <span className="text-muted">≈ {fmtAmount(Number(cdf), 'CDF')}</span>
                ) : (
                  <span className="text-muted">—</span>
                );
              })}
            {row('Articles', (c) => fmtAmount(c.v.productsAmount, c.v.currency))}
            {kinds.map((k) => (
              <tr key={k} className="border-t border-line align-top">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-surface py-2.5 pr-3 pl-4 text-left text-[13px] font-normal text-ink-2"
                >
                  {QUOTE_LINE_LABELS[k]}
                </th>
                {list.map((c) => {
                  const s = byKind(c.v, k);
                  return (
                    <td key={c.quote.id} className="px-2 py-2.5 text-right tabular-nums sm:px-3">
                      {s ? (
                        <span className="flex flex-col items-end">
                          <span>
                            {k === 'discount' ? '− ' : ''}
                            {fmtAmount(s.amount, c.v.currency)}
                          </span>
                          {s.estimate && (
                            <span className="text-xs font-semibold text-accent-text">
                              estimation
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-muted">Non indiqué</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            {row('Délai annoncé', (c) => (
              <span className="flex flex-col items-end gap-1">
                <span>
                  {c.v.leadTimeMinDays}–{c.v.leadTimeMaxDays} jours
                </span>
                {fastestUnique && c.v.leadTimeMaxDays === fastestDays && (
                  <Badge icon={Clock}>Plus rapide</Badge>
                )}
              </span>
            ))}
            {row('Valable jusqu’au', (c) => new Date(c.v.validUntil).toLocaleDateString('fr-FR'))}
            {row('Poids estimé', (c) =>
              c.v.weightGrams != null ? (
                `${(c.v.weightGrams / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} kg`
              ) : (
                <span className="text-muted">—</span>
              ),
            )}
          </tbody>
        </table>
      </div>
      {list.length > 2 && (
        <p className="px-4 text-xs text-muted sm:hidden">
          Faites glisser le tableau pour voir tous les devis.
        </p>
      )}
      <p className="px-4 text-xs text-muted">
        « Non indiqué » : ce poste n’a pas de ligne dans ce devis (il peut être compris ailleurs ou
        exclu) ; lisez les hypothèses de chaque devis avant d’accepter.
      </p>
    </section>
  );
}
