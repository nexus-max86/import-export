import { z } from 'zod';

/** Avis sur un commissionnaire, après une commande terminée (P1-4). */
export const ReviewSchema = z.object({
  rating: z.number().int().min(1, 'Choisissez une note.').max(5),
  comment: z.string().trim().max(1000).nullable().optional(),
});
export type ReviewInput = z.infer<typeof ReviewSchema>;

export const ReviewReplySchema = z.object({
  reply: z.string().trim().min(2, 'Écrivez votre réponse.').max(1000),
});
export type ReviewReplyInput = z.infer<typeof ReviewReplySchema>;

export interface ReviewInfo {
  id: string;
  authorName: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  reply: string | null;
  repliedAt: string | null;
  /** « hidden » : masqué par l'administration (visible seulement de l'auteur et de l'organisation). */
  status: 'published' | 'hidden';
  hiddenReason: string | null;
  /** Côté commissionnaire seulement : la commande concernée. */
  orderId?: string;
  orderNumber?: string;
}

export interface ReviewSummary {
  /** Moyenne des avis publiés, à une décimale ; null sans avis. */
  average: number | null;
  count: number;
}

/** Signalements (R-11). */
export const REPORT_CATEGORIES = [
  'fraud',
  'no_delivery',
  'abusive',
  'fake_review',
  'inappropriate',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  fraud: 'Arnaque ou fraude',
  no_delivery: 'Commande payée jamais livrée',
  abusive: 'Comportement abusif',
  fake_review: 'Faux avis',
  inappropriate: 'Contenu inapproprié',
  other: 'Autre',
};

export const ReportSchema = z.object({
  target: z.discriminatedUnion('type', [
    z.object({ type: z.literal('organization'), slug: z.string().regex(/^[a-z0-9-]{1,80}$/) }),
    z.object({ type: z.literal('review'), id: z.uuid() }),
  ]),
  category: z.enum(REPORT_CATEGORIES),
  details: z
    .string()
    .trim()
    .min(10, 'Décrivez ce qui s’est passé (10 caractères minimum).')
    .max(1000),
});
export type ReportInput = z.infer<typeof ReportSchema>;

export type ReportStatus = 'open' | 'resolved' | 'dismissed';
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  open: 'À traiter',
  resolved: 'Traité',
  dismissed: 'Classé sans suite',
};

export interface ReportInfo {
  id: string;
  targetType: 'organization' | 'review';
  targetId: string;
  organizationName: string;
  category: ReportCategory;
  details: string;
  status: ReportStatus;
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** Vue d'administration : l'auteur et, pour un avis, son contenu. */
export interface AdminReportRow extends ReportInfo {
  organizationId: string;
  reporterEmail: string | null;
  review: { rating: number; comment: string | null; status: 'published' | 'hidden' } | null;
}

export const ResolveReportSchema = z.object({
  decision: z.enum(['resolved', 'dismissed']),
  resolution: z.string().trim().min(5, 'Expliquez la décision (5 caractères minimum).').max(1000),
});
export type ResolveReportInput = z.infer<typeof ResolveReportSchema>;
