'use client';

import type { DisputeInfo } from '@konzia/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DisputeThread } from '@/components/disputes';
import { ClientShell } from '@/components/client-shell';
import { Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

export default function CustomerDisputePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [dispute, setDispute] = useState<DisputeInfo>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    api<DisputeInfo>(`/disputes/${id}`).then(setDispute, (err: unknown) => {
      if (err instanceof ApiError && err.status === 401)
        router.replace(`/connexion?suite=/litiges/${id}`);
      else setError(err instanceof ApiError ? err.message : 'Chargement impossible.');
    });
  }, [id, router]);
  return (
    <ClientShell width="max-w-2xl">
      {dispute && (
        <Link
          href={`/commandes/${dispute.orderId}`}
          className="text-sm font-semibold text-primary underline"
        >
          ← Commande {dispute.orderNumber}
        </Link>
      )}
      <h1 className="font-display text-2xl font-bold">Litige</h1>
      {error && <Notice tone="error">{error}</Notice>}
      {dispute && <DisputeThread dispute={dispute} base="/disputes" onChange={setDispute} />}
    </ClientShell>
  );
}
