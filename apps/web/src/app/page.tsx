import { MARKETPLACES, type PublicCommissioner } from '@konzia/shared';
import {
  BadgeCheck,
  FileText,
  Link2,
  MessageSquareWarning,
  PackageSearch,
  Scale,
  Truck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Badges, RateHint, RatingHint, Summary } from '@/components/commissioner-bits';
import { MarketFooter, MarketHeader, MarketSearch } from '@/components/market-header';
import { buttonClass } from '@/components/ui';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = {
  title: 'Konzia — Achetez à l’international, sans mauvaise surprise',
  description:
    'Collez le lien d’un article vu sur SHEIN, Alibaba, AliExpress ou Temu : des commissionnaires vérifiés de Lubumbashi vous envoient un prix détaillé, poste par poste.',
};

// Page publique rendue côté serveur, relue à chaque visite : un commissionnaire approuvé,
// un tarif ou un avis apparaît aussitôt.
export const dynamic = 'force-dynamic';

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Link2,
    title: 'Collez le lien',
    text: 'Copiez le lien de l’article sur SHEIN, AliExpress, Alibaba, Temu… Konzia lit le nom, la photo et, quand le site le permet, le prix affiché.',
  },
  {
    icon: FileText,
    title: 'Recevez des devis détaillés',
    text: 'Les commissionnaires choisis vous répondent : article, transport, douane, livraison, chaque poste à part.',
  },
  {
    icon: Scale,
    title: 'Comparez, puis acceptez',
    text: 'Les devis côte à côte : total, délai, ce qui est inclus. Vous acceptez celui qui vous convient.',
  },
  {
    icon: Truck,
    title: 'Suivez jusqu’à la remise',
    text: 'Achat, réception à l’entrepôt, expédition vers la RDC : vous suivez vos articles à chaque étape.',
  },
];

const PROMISES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: BadgeCheck,
    title: 'Commissionnaires vérifiés',
    text: 'Documents d’entreprise et identité contrôlés par Konzia avant d’apparaître dans l’annuaire.',
  },
  {
    icon: Wallet,
    title: 'Vous payez le commissionnaire directement',
    text: 'Mobile Money, banque ou espèces : Konzia n’encaisse pas votre argent. Chaque paiement est vérifié et tracé.',
  },
  {
    icon: PackageSearch,
    title: 'Rien de caché dans le prix',
    text: 'Une estimation est marquée comme telle ; toute hausse vous est soumise avant d’être appliquée.',
  },
  {
    icon: MessageSquareWarning,
    title: 'Un recours en cas de problème',
    text: 'Article abîmé, manquant ou en retard : vous ouvrez un litige depuis votre commande.',
  },
];

export default async function HomePage() {
  const commissioners = await serverApi<PublicCommissioner[]>('/commissioners', 0);
  const shown = commissioners?.slice(0, 6) ?? [];

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <MarketHeader search={false} />
      <main className="flex flex-1 flex-col">
        <section className="border-b border-line bg-surface">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-12 lg:px-8 lg:py-20">
            <div className="flex max-w-3xl flex-col gap-4">
              <h1 className="font-display text-4xl leading-tight font-extrabold text-balance lg:text-5xl">
                Achetez à l’international, sans mauvaise surprise.
              </h1>
              <p className="text-lg text-ink-2">
                Collez le lien d’un article. Des commissionnaires vérifiés de Lubumbashi vous
                envoient leur prix détaillé, que vous comparez avant de décider.
              </p>
            </div>
            <div className="max-w-3xl">
              <MarketSearch large />
            </div>
            <p className="text-sm text-muted">
              Sites pris en charge : {Object.values(MARKETPLACES).join(', ')}. Un autre site ?
              Décrivez l’article à la main.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/demande" className={buttonClass('primary')}>
                Demander un devis
              </Link>
              <Link href="/commissionnaires" className={buttonClass('secondary')}>
                Voir les commissionnaires vérifiés
              </Link>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="how"
          id="comment-ca-marche"
          className="mx-auto w-full max-w-6xl px-4 py-12 lg:px-8"
        >
          <h2 id="how" className="font-display text-2xl font-bold">
            Comment ça marche
          </h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <li
                key={title}
                className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5"
              >
                <span className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary-strong">
                    <Icon aria-hidden size={20} />
                  </span>
                  <span className="text-sm font-semibold text-muted">Étape {i + 1}</span>
                </span>
                <strong className="font-display text-lg">{title}</strong>
                <p className="text-sm text-ink-2">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="trust" className="border-y border-line bg-surface">
          <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:px-8">
            <h2 id="trust" className="font-display text-2xl font-bold">
              Ce qui vous protège
            </h2>
            <ul className="mt-6 grid gap-6 sm:grid-cols-2">
              {PROMISES.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex gap-4">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ok-soft text-ok">
                    <Icon aria-hidden size={20} />
                  </span>
                  <span className="flex flex-col gap-1">
                    <strong>{title}</strong>
                    <span className="text-sm text-ink-2">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          aria-labelledby="pros"
          className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-12 lg:px-8"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="pros" className="font-display text-2xl font-bold">
                Commissionnaires vérifiés
              </h2>
              <p className="text-sm text-muted">
                Choisissez-en un ou plusieurs dans votre demande : vous comparerez leurs devis.
              </p>
            </div>
            <Link
              href="/commissionnaires"
              className="text-sm font-semibold text-primary-strong hover:underline"
            >
              Tout l’annuaire
            </Link>
          </div>
          {shown.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((c) => (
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
          ) : (
            <p className="rounded-2xl border border-dashed border-line-strong px-5 py-6 text-sm text-muted">
              {commissioners === null
                ? 'L’annuaire est momentanément indisponible.'
                : 'Les premiers commissionnaires vérifiés apparaîtront ici.'}{' '}
              <Link
                href="/commissionnaires"
                className="font-semibold text-primary-strong underline"
              >
                Ouvrir l’annuaire
              </Link>
            </p>
          )}
        </section>

        <section className="border-t border-line bg-surface">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-4 px-4 py-12 lg:flex-row lg:items-center lg:justify-between lg:px-8">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-2xl font-bold">Vous êtes commissionnaire ?</h2>
              <p className="text-sm text-ink-2">
                Recevez des demandes, envoyez vos devis et suivez commandes, paiements et colis dans
                Konzia Business. Gratuit pendant le pilote.
              </p>
            </div>
            <Link href="/pro" className={buttonClass('secondary')}>
              Découvrir Konzia Business
            </Link>
          </div>
        </section>
      </main>
      <MarketFooter />
    </div>
  );
}
