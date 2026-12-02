'use client';

import Link from 'next/link';
import {
  BadgeCheck,
  ChartColumn,
  LayoutDashboard,
  Boxes,
  FileText,
  Inbox,
  Package,
  Plane,
  Scale,
  ShoppingBag,
  Star,
  UserCog,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import type { Permission } from '@konzia/shared';
import { ScrollNav, SideNav, type NavGroup } from '@/components/nav';
import { getActiveOrg } from '@/lib/active-org';
import { allows, useOrgRole } from '@/lib/use-org-role';
import { NotificationBell } from '@/components/notifications';
import { Logo } from '@/components/ui';

/** Liens de l'espace ; `perm` : affiché seulement aux rôles qui ont cette permission. */
const GROUPS: (Omit<NavGroup, 'links'> & {
  links: (NavGroup['links'][number] & { perm?: Permission })[];
})[] = [
  {
    title: 'Activité',
    links: [
      { href: '/pro/vue-generale', label: 'Vue générale', icon: LayoutDashboard },
      { href: '/pro/demandes', label: 'Demandes', icon: Inbox },
      { href: '/pro/devis', label: 'Devis', icon: FileText },
      { href: '/pro/commandes', label: 'Commandes', icon: Package },
      { href: '/pro/achats', label: 'Achats', icon: ShoppingBag },
      { href: '/pro/entrepot', label: 'Entrepôt', icon: Warehouse },
      { href: '/pro/colis', label: 'Colis', icon: Boxes },
      { href: '/pro/expeditions', label: 'Expéditions', icon: Plane },
    ],
  },
  {
    title: 'Argent et suivi',
    links: [
      { href: '/pro/paiements', label: 'Paiements', icon: Wallet },
      { href: '/pro/litiges', label: 'Litiges', icon: Scale },
      { href: '/pro/rapports', label: 'Rapports', icon: ChartColumn, perm: 'export.csv' },
    ],
  },
  {
    title: 'Mon activité',
    links: [
      { href: '/pro/clients', label: 'Clients', icon: Users },
      { href: '/pro/avis', label: 'Avis', icon: Star },
      { href: '/pro/equipe', label: 'Équipe', icon: UserCog },
      { href: '/pro/profil', label: 'Profil et vérification', icon: BadgeCheck },
    ],
  },
];

const switchLink = (
  <Link
    href="/pro"
    className="rounded-md text-sm font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary"
  >
    Changer d’activité
  </Link>
);

/** Groupes visibles pour le rôle de l'utilisateur dans l'organisation active. */
function useGroups(): NavGroup[] {
  const role = useOrgRole(typeof window === 'undefined' ? null : getActiveOrg());
  return GROUPS.map((g) => ({
    ...g,
    links: g.links.filter((l) => !l.perm || allows(role, l.perm)),
  }));
}

/** En-tête de l'espace professionnel sur téléphone et tablette (barre latérale au-delà). */
export function ProNav() {
  const groups = useGroups();
  return (
    <header className="flex flex-col gap-3 lg:hidden">
      <div className="flex items-center justify-between gap-3">
        <Logo />
        <div className="flex items-center gap-3 whitespace-nowrap">
          <NotificationBell />
          {switchLink}
        </div>
      </div>
      <ScrollNav label="Espace professionnel" groups={groups} />
    </header>
  );
}

/** Barre latérale de l'espace professionnel (ordinateur). */
export function ProSidebar() {
  const groups = useGroups();
  return (
    <SideNav
      label="Espace professionnel"
      groups={groups}
      badge="Business"
      top={<NotificationBell />}
      bottom={switchLink}
    />
  );
}
