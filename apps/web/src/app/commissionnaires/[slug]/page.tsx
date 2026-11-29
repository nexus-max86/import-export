import {
  formatPhone,
  whatsappLink,
  type PublicCommissioner,
  type ReviewInfo,
} from '@konzia/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { Badges, RatesTable, RatingHint, Summary, ZonesList } from '@/components/commissioner-bits';
import { MarketFooter, MarketHeader } from '@/components/market-header';
import { ReportForm, ReviewItem } from '@/components/reviews';
import { Card, Notice, buttonClass } from '@/components/ui';
import { serverApiResult } from '@/lib/server-api';

const SLUG = /^[a-z0-9-]{1,80}$/;

/** Une seule lecture par requête, partagée entre les métadonnées et la page. */
const load = cache(async (slug: string) => {
  if (!SLUG.test(slug)) return { status: 404, data: null };
  return serverApiResult<PublicCommissioner>(`/commissioners/${slug}`, 60);
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { data: c } = await load((await params).slug);
  if (!c) return { title: 'Commissionnaire — Konzia' };
  const rating =
    c.reviews?.average != null ? ` Note ${c.reviews.average}/5 (${c.reviews.count} avis).` : '';
  return {
    title: `${c.name} — commissionnaire vérifié | Konzia`,
    description: `${c.description?.slice(0, 140) ?? `${c.name}, commissionnaire vérifié par Konzia.`}${rating}`,
  };
}

/** Profil public rendu côté serveur ; seuls les signalements demandent JavaScript. */
export default async function CommissionerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { status, data: c } = await load(slug);
  if (status === 404) notFound();
  const reviews = c
    ? ((await serverApiResult<ReviewInfo[]>(`/commissioners/${slug}/reviews`, 60)).data ?? [])
    : [];

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <MarketHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-8">
        <Link href="/commissionnaires" className="text-sm font-semibold text-primary underline">
          ← Tous les commissionnaires
        </Link>
        {!c && (
          <Notice tone="error">
            Ce profil est momentanément indisponible. Réessayez dans quelques instants.
          </Notice>
        )}
        {c && (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="font-display text-2xl font-bold">{c.name}</h1>
              <Badges c={c} />
              <RatingHint c={c} />
              <Summary c={c} />
            </div>
            {c.description && <p>{c.description}</p>}
            <Link href="/demande" className={buttonClass('primary', 'self-start')}>
              Demander un devis
            </Link>
            <Card>
              <h2 className="font-display text-lg font-bold">Ses tarifs</h2>
              {c.pricingPolicy && <p>{c.pricingPolicy}</p>}
              <RatesTable c={c} />
            </Card>
            <Card>
              <h2 className="font-display text-lg font-bold">
                Avis des clients{reviews.length > 0 ? ` (${reviews.length})` : ''}
              </h2>
              {reviews.length === 0 ? (
                <p className="text-sm text-muted">
                  Pas encore d’avis. Seuls les clients dont la commande est terminée peuvent en
                  laisser un.
                </p>
              ) : (
                <div className="flex flex-col">
                  {reviews.map((r) => (
                    <ReviewItem
                      key={r.id}
                      r={r}
                      action={
                        <ReportForm
                          target={{ type: 'review', id: r.id }}
                          label="Signaler cet avis"
                        />
                      }
                    />
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <h2 className="font-display text-lg font-bold">Communes desservies</h2>
              <ZonesList c={c} />
            </Card>
            {c.phoneWhatsapp && (
              <Card>
                <h2 className="font-display text-lg font-bold">Contact</h2>
                <p>
                  WhatsApp :{' '}
                  <span className="font-semibold select-all">{formatPhone(c.phoneWhatsapp)}</span>
                </p>
                <a
                  href={whatsappLink(
                    c.phoneWhatsapp,
                    `Bonjour ${c.name}, je vous ai trouvé sur Konzia.`,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClass('secondary', 'self-start')}
                >
                  Écrire sur WhatsApp
                </a>
              </Card>
            )}
            <ReportForm
              target={{ type: 'organization', slug: c.slug }}
              label="Signaler ce commissionnaire à l’équipe Konzia"
            />
          </>
        )}
      </main>
      <MarketFooter />
    </div>
  );
}
