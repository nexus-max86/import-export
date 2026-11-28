'use client';

import type { AdminAuditRow } from '@konzia/shared';
import { useState } from 'react';
import { AdminList, AdminShell } from '@/components/admin';
import { fmtDate } from '@/lib/format';

/** Types d'objets journalisés les plus utiles au filtre (la recherche par action reste libre). */
const ENTITY_TYPES: [string, string][] = [
  ['organization', 'Organisation'],
  ['user', 'Utilisateur'],
  ['order', 'Commande'],
  ['payment', 'Paiement'],
  ['supplier_order', 'Achat chez un vendeur'],
  ['parcel', 'Colis'],
  ['shipment', 'Expédition'],
  ['warehouse', 'Entrepôt'],
  ['dispute', 'Litige'],
];

export default function AdminAuditPage() {
  const [entityType, setEntityType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const extra = new URLSearchParams();
  if (entityType) extra.set('entityType', entityType);
  // Bornes de la journée locale choisie.
  if (from) extra.set('from', new Date(`${from}T00:00:00`).toISOString());
  if (to) extra.set('to', new Date(`${to}T23:59:59.999`).toISOString());
  const extraQuery = extra.size ? `&${extra}` : '';

  return (
    <AdminShell title="Journal d’audit">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Objet
          <select
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            className="min-h-11 rounded-lg border border-line-strong bg-surface px-3 font-normal"
          >
            <option value="">Tous</option>
            {ENTITY_TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Du
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="min-h-11 rounded-lg border border-line-strong bg-surface px-3 font-normal"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Au
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="min-h-11 rounded-lg border border-line-strong bg-surface px-3 font-normal"
          />
        </label>
      </div>
      <AdminList<AdminAuditRow>
        key={extraQuery}
        endpoint="/admin/audit"
        extraQuery={extraQuery}
        searchLabel="Action (début), ex. payment."
        columns={[
          { label: 'Date', render: (a) => fmtDate(a.createdAt) },
          { label: 'Acteur', render: (a) => `${a.actorEmail ?? 'système'} (${a.actorRole})` },
          { label: 'Organisation', render: (a) => a.organizationName ?? '—' },
          { label: 'Action', render: (a) => <span className="font-mono">{a.action}</span> },
          {
            label: 'Objet',
            render: (a) => `${a.entityType}${a.entityId ? ` ${a.entityId.slice(0, 8)}…` : ''}`,
          },
          { label: 'Motif', render: (a) => a.reason ?? '' },
        ]}
      />
    </AdminShell>
  );
}
