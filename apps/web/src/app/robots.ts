import type { MetadataRoute } from 'next';
import { publicUrl } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

/** Seules les pages publiques sont indexées ; les espaces connectés et l'API ne le sont pas. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/',
        '/pro',
        '/admin',
        '/compte',
        '/commandes',
        '/demande',
        '/demandes',
        '/notifications',
        '/litiges',
        '/suivi',
        '/recherche',
        '/connexion',
        '/inscription',
        '/invitation',
        '/reclamer',
        '/reinitialiser',
        '/mot-de-passe-oublie',
        '/verifier-email',
      ],
    },
    sitemap: publicUrl('/sitemap.xml'),
  };
}
