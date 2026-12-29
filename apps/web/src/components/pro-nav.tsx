'use client';

import Link from 'next/link';
import {
  BadgeCheck,
  ChartColumn,
  LayoutDashboard,
  Boxes,
  FileText,
  HandHelping,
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

/**
 * Liens de l'espace ; `perm` : la permission exigée par l'API de la page, pour ne montrer à
 * chaque rôle (livreur, comptable…) que ce qu'il peut ouvrir. `strict` : caché aussi pendant le
 * chargement du rôle (pages propres à quelques rôles).
 */
const GROUPS: (Omit<NavGroup, 'links'> & {
  links: (NavGroup['links'][number] & { perm?: Permission; strict?: boolean })[];
})[] = [
  {
    title: 'Activité',
    links: [
      {
        href: '/pro/vue-generale',
        label: 'Vue générale',
        icon: LayoutDashboard,
        perm: 'order.view',
      },
      { href: '/pro/demandes', label: 'Demandes', icon: Inbox, perm: 'request.view' },
      { href: '/pro/devis', label: 'Devis', icon: FileText, perm: 'quote.edit' },
      { href: '/pro/commandes', label: 'Commandes', icon: Package, perm: 'order.view' },
      { href: '/pro/achats', label: 'Achats', icon: ShoppingBag, perm: 'supplier_order.view' },
      { href: '/pro/entrepot', label: 'Entrepôt', icon: Warehouse, perm: 'order.view' },
      { href: '/pro/colis', label: 'Colis', icon: Boxes, perm: 'order.view' },
      { href: '/pro/expeditions', label: 'Expéditions', icon: Plane, perm: 'order.view' },
      {
        href: '/pro/remises',
        label: 'Remises',
        icon: HandHelping,
        perm: 'parcel.deliver',
        strict: true,
      },
    ],
  },
  {
    title: 'Argent et suivi',
    links: [
      { href: '/pro/paiements', label: 'Paiements', icon: Wallet, perm: 'payment.view' },
      { href: '/pro/litiges', label: 'Litiges', icon: Scale, perm: 'dispute.respond' },
      {
        href: '/pro/rapports',
        label: 'Rapports',
        icon: ChartColumn,
        perm: 'export.csv',
        strict: true,
      },
    ],
  },
  {
    title: 'Mon activité',
    links: [
      { href: '/pro/clients', label: 'Clients', icon: Users, perm: 'customer.view' },
      { href: '/pro/avis', label: 'Avis', icon: Star, perm: 'order.view' },
      { href: '/pro/equipe', label: 'Équipe', icon: UserCog },
      {
        href: '/pro/profil',
        label: 'Profil et vérification',
        icon: BadgeCheck,
        perm: 'org.verification.submit',
      },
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
    // Rôle en cours de chargement : liens communs affichés (pas de saut de la barre).
    links: g.links.filter((l) =>
      role === undefined ? !l.strict : !l.perm || allows(role, l.perm),
    ),
  })).filter((g) => g.links.length > 0);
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
