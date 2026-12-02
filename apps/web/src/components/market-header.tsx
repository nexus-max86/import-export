import { Search } from 'lucide-react';
import Link from 'next/link';
import { MarketAccount } from '@/components/market-account';
import { Logo, buttonClass } from '@/components/ui';

/** Champ de recherche universelle : un lien collé ou un mot (commissionnaire, site, ville). */
export function MarketSearch({
  defaultValue = '',
  large = false,
}: {
  defaultValue?: string;
  large?: boolean;
}) {
  return (
    <form action="/recherche" method="get" role="search" className="flex w-full gap-2">
      <label
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line-strong bg-surface px-3 focus-within:ring-2 focus-within:ring-primary ${large ? 'min-h-14' : 'min-h-11'}`}
      >
        <Search aria-hidden size={large ? 20 : 17} className="shrink-0 text-muted" />
        <span className="sr-only">Rechercher sur Konzia</span>
        <input
          type="search"
          name="q"
          defaultValue={defaultValue}
          maxLength={2048}
          placeholder="Collez le lien d’un article, ou cherchez un commissionnaire…"
          className={`min-w-0 flex-1 border-0 bg-transparent shadow-none outline-none focus-visible:shadow-none ${large ? 'text-base' : 'text-sm'}`}
        />
      </label>
      <button type="submit" className={buttonClass('primary', large ? 'min-h-14 px-5' : '')}>
        Rechercher
      </button>
    </form>
  );
}

/** En-tête des pages publiques du Market (rendu serveur, sans état). */
export function MarketHeader({ search = true, q }: { search?: boolean; q?: string }) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 lg:px-8">
        <div className="flex items-center justify-between gap-3">
          <Logo />
          {search && (
            <div className="hidden max-w-xl flex-1 md:block">
              <MarketSearch defaultValue={q} />
            </div>
          )}
          <nav aria-label="Konzia" className="flex items-center gap-1 text-sm font-semibold">
            <Link
              href="/commissionnaires"
              className="hidden rounded-lg px-3 py-2 text-ink hover:bg-sunken lg:block"
            >
              Commissionnaires
            </Link>
            <Link
              href="/pro"
              className="hidden rounded-lg px-3 py-2 text-ink hover:bg-sunken lg:block"
            >
              Konzia Business
            </Link>
            <MarketAccount />
          </nav>
        </div>
        {search && (
          <div className="md:hidden">
            <MarketSearch defaultValue={q} />
          </div>
        )}
      </div>
    </header>
  );
}

export function MarketFooter() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm text-muted lg:px-8">
        <span>Konzia · Lubumbashi, RDC</span>
        <nav aria-label="Informations" className="flex flex-wrap gap-4">
          <Link href="/commissionnaires" className="hover:text-ink">
            Commissionnaires
          </Link>
          <Link href="/aide" className="hover:text-ink">
            Aide
          </Link>
          <Link href="/conditions" className="hover:text-ink">
            Conditions d’utilisation
          </Link>
          <Link href="/confidentialite" className="hover:text-ink">
            Confidentialité
          </Link>
        </nav>
      </div>
    </footer>
  );
}
