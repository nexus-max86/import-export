'use client';

import { FileText, Home, Package, Search, UserRound, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { MarketSearch } from '@/components/market-header';
import { NotificationBell } from '@/components/notifications';
import { Logo } from '@/components/ui';

const TABS: { href: string; label: string; icon: LucideIcon; match: (p: string) => boolean }[] = [
  { href: '/', label: 'Accueil', icon: Home, match: (p) => p === '/' },
  { href: '/recherche', label: 'Rechercher', icon: Search, match: (p) => p === '/recherche' },
  {
    href: '/demandes',
    label: 'Demandes',
    icon: FileText,
    match: (p) => p === '/demande' || p.startsWith('/demandes'),
  },
  {
    href: '/commandes',
    label: 'Commandes',
    icon: Package,
    match: (p) => p.startsWith('/commandes') || p.startsWith('/litiges') || p.startsWith('/colis'),
  },
  {
    href: '/compte',
    label: 'Compte',
    icon: UserRound,
    match: (p) => p.startsWith('/compte') || p === '/notifications',
  },
];

/**
 * Cadre de l'espace client (Market) : en-tête avec recherche et navigation sur ordinateur,
 * barre d'onglets en bas sur téléphone (NAVIGATION_ARCHITECTURE § 1.2).
 */
export function ClientShell({
  children,
  width = 'max-w-3xl',
}: {
  children: ReactNode;
  width?: string;
}) {
  const path = usePathname() ?? '';
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-4 px-4 py-2.5 lg:px-8">
          <Logo />
          <div className="hidden max-w-md flex-1 md:block">
            <MarketSearch />
          </div>
          <nav
            aria-label="Mon espace"
            className="ml-auto hidden items-center gap-1 text-sm font-semibold lg:flex"
          >
            {TABS.slice(2).map((t) => (
              <Link
                key={t.href}
                href={t.href}
                aria-current={t.match(path) ? 'page' : undefined}
                className="rounded-lg px-3 py-2 text-ink-2 hover:bg-sunken aria-[current=page]:bg-primary-soft aria-[current=page]:text-primary-strong"
              >
                {t.label === 'Compte' ? 'Mon compte' : `Mes ${t.label.toLowerCase()}`}
              </Link>
            ))}
          </nav>
          <div className="ml-auto lg:ml-0">
            <NotificationBell />
          </div>
        </div>
      </header>
      <main
        className={`mx-auto flex w-full ${width} flex-1 flex-col gap-5 px-4 pt-6 pb-28 lg:pb-12`}
      >
        {children}
      </main>
      <nav
        aria-label="Navigation principale"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="mx-auto flex max-w-md">
          {TABS.map(({ href, label, icon: Icon, match }) => (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={match(path) ? 'page' : undefined}
                className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-muted aria-[current=page]:text-primary-strong"
              >
                <Icon aria-hidden size={20} />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
