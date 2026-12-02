'use client';

import type { AdminOrganizationRow } from '@konzia/shared';
import Link from 'next/link';
import { useState } from 'react';
import { AdminList, AdminShell, ORG_STATUS_LABELS, VERIF_LABELS } from '@/components/admin';
import { TableTabs } from '@/components/data-table';
import { fmtDate } from '@/lib/format';

const TABS = [
  { key: 'to_review', label: 'À examiner' },
  { key: 'pending', label: 'Dossier incomplet ou en attente' },
  { key: 'approved', label: 'Approuvés' },
  { key: 'rejected', label: 'Refusés' },
  { key: 'suspended', label: 'Suspendus' },
] as const;
type Tab = (typeof TABS)[number]['key'];

/** File des vérifications : un onglet par étape, décision sur la fiche du commissionnaire. */
export default function AdminVerificationsPage() {
  const [tab, setTab] = useState<Tab>('to_review');
  return (
    <AdminShell title="Vérifications">
      <p className="text-sm text-muted">
        Ouvrez un dossier pour consulter les pièces (chaque ouverture est journalisée), puis
        approuvez ou refusez avec un motif.
      </p>
      <TableTabs
        label="Étapes de vérification"
        value={tab}
        onChange={setTab}
        tabs={TABS.map((t) => ({ key: t.key, label: t.label }))}
      />
      <AdminList<AdminOrganizationRow>
        key={tab}
        endpoint="/admin/organizations"
        extraQuery={`&status=${tab}`}
        searchLabel="Nom du commissionnaire"
        columns={[
          {
            label: 'Commissionnaire',
            render: (o) => (
              <Link
                href={`/admin/commissionnaires/${o.id}`}
                className="font-semibold text-primary-strong underline"
              >
                {o.name}
              </Link>
            ),
          },
          { label: 'Statut', render: (o) => ORG_STATUS_LABELS[o.status] },
          {
            label: 'Dossier',
            render: (o) => (o.verificationStatus ? VERIF_LABELS[o.verificationStatus] : '—'),
          },
          { label: 'Inscrit le', render: (o) => fmtDate(o.createdAt) },
        ]}
      />
    </AdminShell>
  );
}
