/**
 * Lecture de l'API depuis le serveur Next (pages publiques rendues côté serveur).
 * Réseau interne : API_ORIGIN (en production, l'alias Docker de l'API). Une API injoignable
 * (construction de l'image, panne) donne `status: 0` : la page s'affiche sans ces données,
 * sans en inventer. `revalidate` = 0 : lecture fraîche à chaque requête.
 */
export async function serverApiResult<T>(
  path: string,
  revalidate = 300,
): Promise<{ status: number; data: T | null }> {
  const origin = process.env.API_ORIGIN ?? 'http://localhost:3001';
  try {
    const res = await fetch(
      `${origin}/api${path}`,
      revalidate > 0 ? { next: { revalidate } } : { cache: 'no-store' },
    );
    return { status: res.status, data: res.ok ? ((await res.json()) as T) : null };
  } catch {
    return { status: 0, data: null };
  }
}

export async function serverApi<T>(path: string, revalidate = 300): Promise<T | null> {
  return (await serverApiResult<T>(path, revalidate)).data;
}

/** Adresse publique de l'application (liens absolus du plan du site). */
export function publicUrl(path = ''): string {
  return `${(process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '')}${path}`;
}
