'use client';

import {
  REPORT_CATEGORIES,
  REPORT_CATEGORY_LABELS,
  type OrderDetail,
  type ReportCategory,
  type ReviewInfo,
} from '@konzia/shared';
import { Flag, Star } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button, Card, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';

/** Note en étoiles (lecture), avec son équivalent texte. */
export function Stars({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <span role="img" aria-label={`${rating} sur 5`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          aria-hidden
          size={size}
          className={i <= Math.round(rating) ? 'fill-accent text-accent' : 'text-line-strong'}
        />
      ))}
    </span>
  );
}

/** Un avis publié : note, commentaire, réponse éventuelle du commissionnaire. */
export function ReviewItem({ r, action }: { r: ReviewInfo; action?: React.ReactNode }) {
  return (
    <article className="flex flex-col gap-2 border-t border-line py-4 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <Stars rating={r.rating} />
        <strong className="text-sm">{r.authorName}</strong>
        <span className="text-xs text-muted">{fmtDate(r.createdAt)}</span>
        {r.orderNumber && <span className="font-mono text-xs text-muted">{r.orderNumber}</span>}
      </div>
      {r.comment && <p className="text-sm">{r.comment}</p>}
      {r.status === 'hidden' && (
        <p className="text-xs text-danger">
          Masqué par l’équipe Konzia{r.hiddenReason ? ` : ${r.hiddenReason}` : ''}.
        </p>
      )}
      {r.reply && (
        <p className="ml-4 border-l-2 border-line pl-3 text-sm text-ink-2">
          <strong className="block text-xs text-muted">Réponse du commissionnaire</strong>
          {r.reply}
        </p>
      )}
      {action}
    </article>
  );
}

/** Signalement à l'équipe Konzia (commissionnaire ou avis). */
export function ReportForm({
  target,
  label,
}: {
  target: { type: 'organization'; slug: string } | { type: 'review'; id: string };
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ReportCategory>(
    target.type === 'review' ? 'fake_review' : 'fraud',
  );
  const [details, setDetails] = useState('');
  const [state, setState] = useState<'idle' | 'sent' | 'login'>('idle');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api('/reports', { body: { target, category, details } });
      setState('sent');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setState('login');
      else setError(err instanceof ApiError ? err.message : 'Envoi impossible.');
    } finally {
      setBusy(false);
    }
  }

  if (state === 'sent')
    return <Notice tone="ok">Signalement envoyé : l’équipe Konzia va l’examiner.</Notice>;
  if (state === 'login')
    return (
      <Notice tone="info">
        <Link
          href={`/connexion?suite=${encodeURIComponent(window.location.pathname)}`}
          className="font-semibold underline"
        >
          Connectez-vous
        </Link>{' '}
        pour envoyer un signalement.
      </Notice>
    );
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 self-start text-xs font-semibold text-muted hover:text-ink"
      >
        <Flag aria-hidden size={13} />
        {label}
      </button>
    );
  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm"
    >
      <label className="flex flex-col gap-1 font-semibold">
        Motif
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as ReportCategory)}
          className="min-h-11 rounded-lg border border-line bg-surface px-3 font-normal"
        >
          {REPORT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {REPORT_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 font-semibold">
        Ce qui s’est passé
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          minLength={10}
          maxLength={1000}
          required
          rows={3}
          className="rounded-lg border border-line px-3 py-2 font-normal"
        />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy}>
          Envoyer le signalement
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

/** Avis du client sur sa commande terminée (un seul, publié aussitôt). */
export function CustomerReviewCard({
  order,
  onChange,
}: {
  order: OrderDetail;
  onChange: (o: OrderDetail) => void;
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const review = order.review;
  if (review)
    return (
      <Card>
        <h2 className="font-display text-lg font-bold">Votre avis</h2>
        <ReviewItem r={review} />
      </Card>
    );
  if (order.status !== 'completed') return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!rating) return setError('Choisissez une note de 1 à 5.');
    setBusy(true);
    setError(undefined);
    try {
      const r = await api<ReviewInfo>(`/orders/${order.id}/review`, {
        body: { rating, comment: comment.trim() || null },
      });
      onChange({ ...order, review: r });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Envoi impossible.');
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="font-display text-lg font-bold">Votre avis sur {order.organizationName}</h2>
      <p className="text-sm text-muted">
        Publié sur son profil avec votre prénom et l’initiale de votre nom. Il aide les autres
        clients à choisir.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-semibold">Note</legend>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <label key={i} className="cursor-pointer">
                <input
                  type="radio"
                  name="rating"
                  value={i}
                  checked={rating === i}
                  onChange={() => setRating(i)}
                  className="sr-only"
                  aria-label={`${i} sur 5`}
                />
                <Star
                  aria-hidden
                  size={30}
                  className={i <= rating ? 'fill-accent text-accent' : 'text-line-strong'}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Commentaire (facultatif)
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={1000}
            rows={3}
            className="rounded-lg border border-line px-3 py-2 font-normal"
          />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" busy={busy} className="self-start">
          Publier mon avis
        </Button>
      </form>
    </Card>
  );
}
