import { z } from 'zod';
import type { HandoverMode } from './geo';
import type { MarketplaceCode, TransportMode } from './organizations';

/** Fiche publique d'un commissionnaire vérifié (aucune donnée interne). */
export interface PublicCommissioner {
  slug: string;
  name: string;
  type: 'independent' | 'company';
  description: string | null;
  phoneWhatsapp: string | null;
  marketplaces: MarketplaceCode[];
  transportModes: TransportMode[];
  pricingPolicy: string | null;
  isPlatformOperated: boolean;
  /** Vérifié depuis moins de 60 jours. */
  isNew: boolean;
  zones: { cityName: string; zoneName: string; handoverModes: HandoverMode[] }[];
  /** Tarifs publiés (R-10), du moins cher au plus cher ; vide si le commissionnaire n'en publie pas. */
  rates: PublishedRate[];
  /** Avis publiés (P1-4) : moyenne et nombre. */
  reviews: { average: number | null; count: number };
}

/** Tarifs publiés (R-10) : indicatifs, par mode de transport ; le devis fait foi. */
export const PublishedRateSchema = z
  .object({
    mode: z.enum(['air', 'sea', 'road']),
    pricePerKg: z.number().int().min(1, 'Indiquez un prix.').max(100_000_000_000),
    currency: z.enum(['USD', 'CDF']),
    leadTimeMinDays: z.number().int().min(1).max(365),
    leadTimeMaxDays: z.number().int().min(1).max(365),
    note: z.string().trim().max(300).nullable().optional(),
  })
  .refine((r) => r.leadTimeMaxDays >= r.leadTimeMinDays, {
    message: 'Le délai maximal doit être au moins égal au délai minimal.',
    path: ['leadTimeMaxDays'],
  });
export type PublishedRateInput = z.infer<typeof PublishedRateSchema>;

export const PublishedRatesSchema = z.object({
  rates: z
    .array(PublishedRateSchema)
    .max(3)
    .refine(
      (l) => new Set(l.map((r) => r.mode)).size === l.length,
      'Un tarif par mode de transport.',
    ),
});
export type PublishedRatesInput = z.infer<typeof PublishedRatesSchema>;

export interface PublishedRate {
  mode: TransportMode;
  pricePerKg: number;
  currency: 'USD' | 'CDF';
  leadTimeMinDays: number;
  leadTimeMaxDays: number;
  note: string | null;
  updatedAt: string;
}
