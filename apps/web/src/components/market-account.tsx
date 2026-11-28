'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { buttonClass } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * Liens de compte de l'en-tête public : la page est rendue côté serveur sans session ; le
 * navigateur vérifie ensuite si le visiteur est connecté.
 */
export function MarketAccount() {
  const [signedIn, setSignedIn] = useState<boolean>();
  useEffect(() => {
    api('/auth/me').then(
      () => setSignedIn(true),
      () => setSignedIn(false),
    );
  }, []);

  if (signedIn)
    return (
      <>
        <Link
          href="/demandes"
          className="hidden rounded-lg px-3 py-2 whitespace-nowrap text-ink hover:bg-sunken sm:block"
        >
          Mes demandes
        </Link>
        <Link href="/compte" className={buttonClass('secondary', 'min-h-10 whitespace-nowrap')}>
          Mon compte
        </Link>
      </>
    );
  return (
    <>
      <Link
        href="/connexion"
        className="rounded-lg px-3 py-2 whitespace-nowrap text-ink hover:bg-sunken"
      >
        Se connecter
      </Link>
      <Link
        href="/inscription"
        className={buttonClass('primary', 'hidden min-h-10 sm:inline-flex')}
      >
        Créer un compte
      </Link>
    </>
  );
}
