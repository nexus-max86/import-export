import { base32Decode, stepOf, totpAt } from '../src/auth/totp';
import { ORG_HEADER } from '@konzia/shared';
import type { TestAgent, TestContext } from './app';

export const PASSWORD = 'motdepasse-solide-42';

export interface Actor {
  agent: TestAgent;
  userId: string;
  email: string;
}

/** Crée un compte vérifié et connecté (données fictives). */
export async function actor(t: TestContext, name: string, verified = true): Promise<Actor> {
  const email = `${name.toLowerCase()}@example.test`;
  const agent = t.agent();
  await agent
    .post('/api/auth/register', { email, password: PASSWORD, displayName: name, acceptTerms: true })
    .expect(201);
  const user = await t.prisma.user.update({
    where: { email },
    data: { emailVerifiedAt: verified ? new Date() : null },
  });
  await agent.post('/api/auth/login', { email, password: PASSWORD }).expect(204);
  return { agent, userId: user.id, email };
}

export async function createOrg(owner: Actor, name: string): Promise<string> {
  const res = await owner.agent
    .post('/api/organizations', { name, type: 'independent' })
    .expect(201);
  return res.body.organizationId as string;
}

/** En-tête d'organisation active. */
export const asOrg = (orgId: string) => [ORG_HEADER, orgId] as const;

/** Ajoute directement un membre (raccourci de test, sans passer par l'invitation). */
export async function addMember(
  t: TestContext,
  orgId: string,
  userId: string,
  role: 'sales' | 'owner' | 'accountant' | 'buyer' | 'logistics' | 'courier',
) {
  return t.prisma.organizationMember.create({ data: { organizationId: orgId, userId, role } });
}

/** Code TOTP courant pour une clé base32 (comme l'application d'authentification du téléphone). */
export function totpNow(secret: string, offsetSteps = 0): string {
  return totpAt(base32Decode(secret), stepOf(Date.now()) + offsetSteps);
}

/** Promeut un compte en administrateur, double authentification activée et validée (EF-04). */
export async function makeAdmin(
  t: TestContext,
  who: Actor,
  withMfa = true,
): Promise<Actor & { mfaSecret?: string }> {
  await t.prisma.user.update({ where: { id: who.userId }, data: { platformRole: 'admin' } });
  if (!withMfa) return who;
  const setup = await who.agent.post('/api/auth/mfa/setup').expect(201);
  await who.agent.post('/api/auth/mfa/enable', { code: totpNow(setup.body.secret) }).expect(204);
  return { ...who, mfaSecret: setup.body.secret as string };
}

/** Petit PDF factice (signature %PDF-) pour les tests d'envoi de documents. */
export const PDF = Buffer.from('%PDF-1.4\n% document de test Konzia\n%%EOF\n');
export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** Approuve directement une organisation (raccourci de test, l'écran admin arrive au ticket #27). */
export async function approveOrg(t: TestContext, orgId: string): Promise<string> {
  const org = await t.prisma.organization.update({
    where: { id: orgId },
    data: { status: 'approved', verifiedAt: new Date() },
  });
  return org.slug;
}
