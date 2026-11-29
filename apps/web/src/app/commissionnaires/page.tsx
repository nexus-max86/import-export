import {
  MARKETPLACES,
  type CityInfo,
  type MarketplaceCode,
  type PublicCommissioner,
} from '@konzia/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Badges, RateHint, RatingHint, Summary } from '@/components/commissioner-bits';
import { MarketFooter, MarketHeader } from '@/components/market-header';
import { buttonClass, Notice } from '@/components/ui';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = {
  title: 'Commissionnaires vérifiés — Konzia',
  description:
    'Commissionnaires vérifiés de Lubumbashi : services, sites d’achat, tarifs indicatifs et avis des clients.',
};

const UUID = /^[0-9a-f-]{36}$/i;
const SITES = Object.keys(MARKETPLACES) as MarketplaceCode[];

/** Lien de filtre qui conserve l'autre filtre. */
function href(f: { ville?: string; site?: string }) {
  const p = new URLSearchParams();
  if (f.ville) p.set('ville', f.ville);
  if (f.site) p.set('site', f.site);
  return `/commissionnaires${p.size ? `?${p}` : ''}`;
}

/** Annuaire rendu côté serveur : filtres par ville et par site, lisibles sans JavaScript. */
export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ ville?: string; site?: string }>;
}) {
  const sp = await searchParams;
  const ville = sp.ville && UUID.test(sp.ville) ? sp.ville : undefined;
  const site = sp.site && (SITES as string[]).includes(sp.site) ? sp.site : undefined;
  const query = new URLSearchParams();
  if (ville) query.set('ville', ville);
  if (site) query.set('site', site);
  const [cities, list] = await Promise.all([
    serverApi<CityInfo[]>('/cities', 3600),
    serverApi<PublicCommissioner[]>(`/commissioners${query.size ? `?${query}` : ''}`, 60),
  ]);

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <MarketHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 lg:px-8">
        <div className="flex max-w-3xl flex-col gap-2">
          <h1 className="font-display text-2xl font-bold">Commissionnaires vérifiés</h1>
          <p className="text-ink-2">
            Chaque commissionnaire a fourni son RCCM et une pièce d’identité, contrôlés par l’équipe
            Konzia. Comparez leurs services, puis envoyez votre demande à un ou plusieurs d’entre
            eux.
          </p>
        </div>

        <section aria-label="Filtres" className="flex flex-col gap-3">
          <form action="/commissionnaires" method="get" className="flex flex-wrap items-end gap-2">
            {site && <input type="hidden" name="site" value={site} />}
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Ville
              <select
                name="ville"
                defaultValue={ville ?? ''}
                className="min-h-11 rounded-lg border border-line-strong bg-surface px-3 font-normal"
              >
                <option value="">Toutes les villes</option>
                {(cities ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClass('secondary')}>
              Filtrer
            </button>
          </form>
          <nav aria-label="Site d’achat" className="flex flex-wrap gap-2">
            {(['', ...SITES] as (MarketplaceCode | '')[]).map((code) => (
              <Link
                key={code || 'tous'}
                href={href({ ville, site: code || undefined })}
                aria-current={(site ?? '') === code ? 'page' : undefined}
                className="flex min-h-10 items-center rounded-full border border-line bg-surface px-3 text-sm aria-[current=page]:border-primary aria-[current=page]:bg-primary-soft aria-[current=page]:font-semibold"
              >
                {code ? MARKETPLACES[code] : 'Tous les sites'}
              </Link>
            ))}
          </nav>
        </section>

        {list === null && (
          <Notice tone="error">
            L’annuaire est momentanément indisponible. Réessayez dans quelques instants.
          </Notice>
        )}
        {list?.length === 0 && (
          <Notice>
            Aucun commissionnaire vérifié ne correspond pour l’instant.{' '}
            {(ville || site) && (
              <Link href="/commissionnaires" className="font-semibold underline">
                Voir tous les commissionnaires
              </Link>
            )}
          </Notice>
        )}
        {list && list.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((c) => (
              <li key={c.slug}>
                <Link
                  href={`/commissionnaires/${c.slug}`}
                  className="flex h-full flex-col gap-2 rounded-2xl border border-line bg-surface p-5 text-ink outline-none transition-[border-color] duration-150 hover:border-line-strong focus-visible:ring-2 focus-visible:ring-primary"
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
      </main>
      <MarketFooter />
    </div>
  );
}
