import type { MetadataRoute } from 'next';
import type { PublicCommissioner } from '@konzia/shared';
import { publicUrl, serverApi } from '@/lib/server-api';

// Construit à la demande : l'adresse publique (APP_URL) et l'annuaire sont ceux du serveur.
export const dynamic = 'force-dynamic';

/** Plan du site : pages publiques et profils des commissionnaires approuvés. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const list = (await serverApi<PublicCommissioner[]>('/commissioners', 0)) ?? [];
  return [
    { url: publicUrl('/'), changeFrequency: 'daily', priority: 1 },
    { url: publicUrl('/commissionnaires'), changeFrequency: 'daily', priority: 0.9 },
    ...list.map((c) => ({
      url: publicUrl(`/commissionnaires/${c.slug}`),
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    { url: publicUrl('/aide'), changeFrequency: 'monthly', priority: 0.5 },
    { url: publicUrl('/conditions'), changeFrequency: 'yearly', priority: 0.2 },
    { url: publicUrl('/confidentialite'), changeFrequency: 'yearly', priority: 0.2 },
  ];
}
