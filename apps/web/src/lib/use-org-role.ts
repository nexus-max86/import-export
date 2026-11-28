'use client';

import { can, type MembershipSummary, type OrgRole, type Permission } from '@konzia/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

/**
 * Rôle de l'utilisateur dans l'organisation active, pour n'afficher que les actions permises.
 * L'API reste juge : ce rôle sert seulement à ne pas proposer un bouton qui serait refusé.
 */
export function useOrgRole(org: string | null): OrgRole | null | undefined {
  const [role, setRole] = useState<OrgRole | null>();
  useEffect(() => {
    if (!org) return;
    api<MembershipSummary[]>('/organizations/mine').then(
      (list) => setRole(list.find((m) => m.organizationId === org)?.role ?? null),
      () => setRole(null),
    );
  }, [org]);
  return role;
}

/** Vrai seulement quand le rôle est connu et porte la permission. */
export const allows = (role: OrgRole | null | undefined, p: Permission) =>
  Boolean(role && can(role, p));
