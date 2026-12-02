import { whatsappLink } from '@konzia/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { KONZIA_CONTACT } from '@/components/legal';
import { MarketFooter, MarketHeader } from '@/components/market-header';
import { buttonClass } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Aide — Konzia',
  description:
    'Comment demander un devis, comparer, payer votre commissionnaire, suivre vos colis et signaler un problème sur Konzia.',
};

const TOPICS: { title: string; body: ReactNode }[] = [
  {
    title: 'Comment demander un devis ?',
    body: (
      <>
        Copiez le lien de l’article sur le site du vendeur (SHEIN, AliExpress, Alibaba, Temu…) et
        collez-le dans <Link href="/demande">votre demande</Link>. Sans lien, décrivez l’article :
        nom, taille, couleur, quantité. Choisissez ensuite un ou plusieurs commissionnaires vérifiés
        : chacun vous répond par un devis séparé.
      </>
    ),
  },
  {
    title: 'Comment comparer les devis ?',
    body: (
      <>
        Dès que vous recevez au moins deux devis, la page de votre demande les met côte à côte :
        total, transport, douane, délai, validité. Une ligne marquée « estimation » peut varier ;
        toute hausse vous sera soumise avant d’être appliquée. Chaque devis accepté devient une
        commande séparée.
      </>
    ),
  },
  {
    title: 'Comment payer ?',
    body: (
      <>
        Vous payez votre commissionnaire directement (Mobile Money, banque ou espèces), selon les
        instructions affichées sur votre commande. Konzia n’encaisse pas votre argent. Déclarez
        ensuite votre paiement avec sa référence : le commissionnaire le vérifie sur son relevé et
        le confirme.
      </>
    ),
  },
  {
    title: 'Comment suivre mes articles ?',
    body: (
      <>
        Chaque commande montre son avancement : achat, réception à l’entrepôt, expédition vers la
        RDC, arrivée. Retrouvez tous vos colis dans <Link href="/colis">Mes colis</Link>. Vous voyez
        seulement vos articles, même si le colis est partagé avec d’autres clients.
      </>
    ),
  },
  {
    title: 'À quoi sert le code de remise ?',
    body: (
      <>
        Un code à 4 chiffres s’affiche sur votre commande. Donnez-le au commissionnaire ou au
        livreur seulement quand vous recevez vos articles : il prouve que la remise a bien eu lieu.
        Ne le communiquez jamais avant.
      </>
    ),
  },
  {
    title: 'Un problème avec ma commande ?',
    body: (
      <>
        Écrivez d’abord au commissionnaire depuis votre commande. Si rien n’avance (article abîmé,
        manquant, retard, paiement contesté), ouvrez un litige depuis la page de la commande :
        l’équipe Konzia suit chaque litige. Pour un comportement frauduleux ou un faux avis,
        utilisez « Signaler » sur le profil du commissionnaire.
      </>
    ),
  },
  {
    title: 'Comment laisser un avis ?',
    body: (
      <>
        Une fois votre commande terminée, une note de 1 à 5 et un commentaire vous sont proposés sur
        la page de la commande. L’avis est publié sur le profil du commissionnaire avec votre prénom
        et l’initiale de votre nom.
      </>
    ),
  },
];

/** Aide : réponses courtes aux questions fréquentes, puis contact WhatsApp de l'équipe. */
export default function HelpPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <MarketHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-2xl font-bold">Aide</h1>
          <p className="text-ink-2">Les réponses aux questions les plus fréquentes.</p>
        </div>
        <div className="flex flex-col gap-3">
          {TOPICS.map((t) => (
            <details
              key={t.title}
              className="group rounded-2xl border border-line bg-surface px-5 py-4 [&_a]:font-semibold [&_a]:text-primary-strong [&_a]:underline"
            >
              <summary className="cursor-pointer list-none font-semibold marker:hidden">
                {t.title}
              </summary>
              <p className="mt-3 text-sm text-ink-2">{t.body}</p>
            </details>
          ))}
        </div>
        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-display text-lg font-bold">Vous ne trouvez pas la réponse ?</h2>
          <p className="text-sm text-ink-2">
            Écrivez à l’équipe Konzia sur WhatsApp : {KONZIA_CONTACT.whatsappIntl}.
          </p>
          <a
            href={whatsappLink(KONZIA_CONTACT.whatsappIntl, 'Bonjour Konzia, j’ai une question.')}
            target="_blank"
            rel="noreferrer"
            className={buttonClass('secondary', 'self-start')}
          >
            Écrire à Konzia sur WhatsApp
          </a>
        </section>
      </main>
      <MarketFooter />
    </div>
  );
}
