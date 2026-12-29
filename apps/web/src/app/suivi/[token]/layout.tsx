import type { Metadata } from 'next';
import type { ReactNode } from 'react';

/** Page privée (le jeton est la clé) : jamais indexée, jeton jamais transmis à un autre site. */
export const metadata: Metadata = {
  title: 'Suivi de commande · Konzia',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function TrackingLayout({ children }: { children: ReactNode }) {
  return children;
}
