'use client';

import type { ReviewInfo } from '@konzia/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ProNav } from '@/components/pro-nav';
import { ReportForm, ReviewItem, Stars } from '@/components/reviews';
import { Button, EmptyState, Loading, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useActiveOrg } from '@/lib/use-org';
import { allows, useOrgRole } from '@/lib/use-org-role';

function ReplyForm({
  org,
  review,
  onDone,
}: {
  org: string;
  review: ReviewInfo;
  onDone: (r: ReviewInfo) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      onDone(
        await api<ReviewInfo>(`/org/reviews/${review.id}/reply`, { org, body: { reply: text } }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Envoi impossible.');
      setBusy(false);
    }
  }

  if (!open)
    return (
      <Button variant="ghost" className="self-start" onClick={() => setOpen(true)}>
        Répondre publiquement
      </Button>
    );
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Votre réponse (publique, une seule fois)
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          required
          rows={3}
          className="rounded-lg border border-line px-3 py-2 font-normal"
        />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy}>
          Publier la réponse
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

/** Avis reçus (P1-4) : réponse publique ; un avis abusif se signale à l'équipe Konzia. */
export default function ProReviewsPage() {
  const router = useRouter();
  const org = useActiveOrg();
  const role = useOrgRole(org);
  const [list, setList] = useState<ReviewInfo[]>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!org) return;
    try {
      setList(await api<ReviewInfo[]>('/org/reviews', { org }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401)
        router.replace('/connexion?suite=/pro/avis');
      else setError(err instanceof ApiError ? err.message : 'Chargement impossible.');
    }
  }, [org, router]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!org) return null;
  const published = list?.filter((r) => r.status === 'published') ?? [];
  const average = published.length
    ? Math.round((published.reduce((n, r) => n + r.rating, 0) / published.length) * 10) / 10
    : null;
  const canReply = allows(role, 'review.reply');

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8 lg:px-8">
      <ProNav />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">Avis clients</h1>
        <p className="text-sm text-muted">
          Laissés par vos clients après une commande terminée, publiés sur votre profil. Vous ne
          pouvez pas les supprimer : répondez, ou signalez un avis abusif à l’équipe Konzia.
        </p>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!list && !error && <Loading lines={2} />}
      {average !== null && (
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-5 py-4">
          <span className="font-display text-3xl font-extrabold tabular-nums">
            {average.toLocaleString('fr-FR', { minimumFractionDigits: 1 })}
          </span>
          <span className="flex flex-col gap-1">
            <Stars rating={average} />
            <span className="text-xs text-muted">{published.length} avis publié(s)</span>
          </span>
        </div>
      )}
      {list && list.length === 0 && (
        <EmptyState title="Pas encore d’avis">
          Vos clients pourront en laisser un dès qu’une commande sera terminée.
        </EmptyState>
      )}
      {list && list.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface px-5">
          {list.map((r) => (
            <ReviewItem
              key={r.id}
              r={r}
              action={
                <div className="flex flex-col gap-2">
                  {!r.reply && canReply && (
                    <ReplyForm
                      org={org}
                      review={r}
                      onDone={(u) =>
                        setList((l) => l?.map((x) => (x.id === u.id ? { ...x, ...u } : x)))
                      }
                    />
                  )}
                  {r.status === 'published' && (
                    <ReportForm
                      target={{ type: 'review', id: r.id }}
                      label="Signaler cet avis à l’équipe Konzia"
                    />
                  )}
                </div>
              }
            />
          ))}
        </section>
      )}
    </main>
  );
}
