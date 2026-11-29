import {
  analyzeProductUrl,
  MARKETPLACES,
  TRANSPORT_MODES,
  type MarketplaceCode,
  type PublicCommissioner,
} from '@konzia/shared';
import { CircleAlert, Link2, PencilLine } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Badges, RateHint, RatingHint, Summary } from '@/components/commissioner-bits';
import { MarketFooter, MarketHeader } from '@/components/market-header';
import { buttonClass } from '@/components/ui';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = {
  title: 'Recherche — Konzia',
  // Résultats de recherche : pas d'indexation.
  robots: { index: false },
};

/** Comparaison sans accents ni casse (« Kolwézi » = « kolwezi »). */
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const looksLikeLink = (q: string) => /https?:\/\/|\b[\w-]+\.(com|cn|fr|net|co)\b\//i.test(q);

function matches(c: PublicCommissioner, words: string[]): boolean {
  const haystack = norm(
    [
      c.name,
      c.description ?? '',
      ...c.zones.map((z) => `${z.cityName} ${z.zoneName}`),
      ...c.marketplaces.map((m) => MARKETPLACES[m]),
      ...c.transportModes.map((m) => TRANSPORT_MODES[m]),
    ].join(' '),
  );
  return words.every((w) => haystack.includes(w));
}

function LinkResult({ q }: { q: string }) {
  const a = analyzeProductUrl(q);
  if (!a.ok)
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
        <p className="flex items-start gap-2 font-semibold text-danger">
          <CircleAlert aria-hidden size={18} className="mt-0.5 shrink-0" />
          {a.reason}
        </p>
        <p className="text-sm text-ink-2">
          Vérifiez le lien copié, ou décrivez l’article à la main dans une demande de devis.
        </p>
        <Link href="/demande" className={buttonClass('secondary', 'self-start')}>
          Décrire l’article
        </Link>
      </section>
    );
  const site: string | null = a.marketplace ? MARKETPLACES[a.marketplace as MarketplaceCode] : null;
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-strong">
          <Link2 aria-hidden size={20} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-display text-lg font-bold">
            {site ? `Lien ${site} reconnu` : 'Lien d’un autre site'}
          </h2>
          <p className="text-sm break-all text-muted">{a.url}</p>
        </div>
      </div>
      <p className="text-sm text-ink-2">
        {site
          ? 'Ajoutez-le à une demande de devis : Konzia lira l’article, puis vous choisirez les commissionnaires qui vous répondront.'
          : 'Ce site n’est pas lu automatiquement : vous compléterez le nom et le prix de l’article dans votre demande.'}
      </p>
      <Link
        href={`/demande?lien=${encodeURIComponent(a.url)}`}
        className={buttonClass('primary', 'self-start')}
      >
        Demander un devis pour cet article
      </Link>
    </section>
  );
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw)?.trim().slice(0, 2048) ?? '';
  const isLink = q !== '' && looksLikeLink(q);
  const words = norm(q).split(/\s+/).filter(Boolean);
  const all = !isLink && q ? await serverApi<PublicCommissioner[]>('/commissioners', 0) : null;
  const found = all?.filter((c) => matches(c, words)) ?? [];

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <MarketHeader q={q} />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 lg:px-8">
        <h1 className="font-display text-2xl font-bold">
          {q ? (isLink ? 'Votre lien' : `Résultats pour « ${q.slice(0, 80)} »`) : 'Rechercher'}
        </h1>

        {!q && (
          <p className="text-ink-2">
            Collez le lien d’un article (SHEIN, AliExpress, Alibaba, Temu…) ou cherchez un
            commissionnaire par nom, ville ou site d’achat.
          </p>
        )}

        {isLink && <LinkResult q={q} />}

        {!isLink && q && (
          <>
            <p className="rounded-xl bg-info-soft px-4 py-3 text-sm text-info">
              Konzia n’a pas de catalogue d’articles : pour un article précis, collez son lien
              depuis le site du vendeur, ou décrivez-le dans une demande de devis.
            </p>
            <section aria-labelledby="res-pros" className="flex flex-col gap-3">
              <h2 id="res-pros" className="font-display text-lg font-bold">
                Commissionnaires ({all === null ? '…' : found.length})
              </h2>
              {all === null ? (
                <p className="text-sm text-muted">
                  L’annuaire est momentanément indisponible.{' '}
                  <Link href="/commissionnaires" className="font-semibold underline">
                    Réessayer depuis l’annuaire
                  </Link>
                </p>
              ) : found.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-line-strong px-5 py-6 text-sm text-muted">
                  Aucun commissionnaire ne correspond à « {q.slice(0, 80)} ».{' '}
                  <Link
                    href="/commissionnaires"
                    className="font-semibold text-primary-strong underline"
                  >
                    Voir tout l’annuaire
                  </Link>
                </p>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {found.map((c) => (
                    <li key={c.slug}>
                      <Link
                        href={`/commissionnaires/${c.slug}`}
                        className="flex h-full flex-col gap-2 rounded-2xl border border-line bg-surface p-5 text-ink outline-none hover:border-line-strong focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <strong className="font-display text-lg">{c.name}</strong>
                        <Badges c={c} />
                        <Summary c={c} />
                        <RateHint c={c} />
                        <RatingHint c={c} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-5">
              <PencilLine aria-hidden size={20} className="text-muted" />
              <span className="min-w-0 flex-1 text-sm text-ink-2">
                Vous cherchez un article sans lien ? Décrivez-le : nom, taille, couleur, quantité.
              </span>
              <Link href="/demande" className={buttonClass('secondary')}>
                Décrire un article
              </Link>
            </section>
          </>
        )}
      </main>
      <MarketFooter />
    </div>
  );
}
