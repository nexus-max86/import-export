/**
 * Lecture de l'API depuis le serveur Next (pages publiques rendues côté serveur).
 * Réseau interne : API_ORIGIN (en production, l'alias Docker de l'API). Une API injoignable
 * (construction de l'image, panne) renvoie null : la page s'affiche sans ces données, sans en inventer.
 * `revalidate` = 0 : lecture fraîche à chaque requête.
 */
export async function serverApi<T>(path: string, revalidate = 300): Promise<T | null> {
  const origin = process.env.API_ORIGIN ?? 'http://localhost:3001';
  try {
    const res = await fetch(
      `${origin}/api${path}`,
      revalidate > 0 ? { next: { revalidate } } : { cache: 'no-store' },
    );
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
