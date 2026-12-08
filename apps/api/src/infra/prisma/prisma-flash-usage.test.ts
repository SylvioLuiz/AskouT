import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PrismaAdminRepository } from './prisma-admin.repository.ts';
import { PrismaFlashRepository } from './prisma-flash.repository.ts';

/**
 * Números do NOW na gestão contra um Postgres de TESTE (ASKOUT_TEST_DATABASE_URL, banco terminado em _test).
 * Sessões e convites do NOW são apagados um dia depois de terminar; os números ("Vezes que ligou", convites,
 * encontros) precisam continuar certos depois da limpeza. Sem a variável, é pulado.
 */
const url = process.env.ASKOUT_TEST_DATABASE_URL;

test('NOW no Postgres: a gestão continua contando depois da limpeza', { skip: url ? false : 'defina ASKOUT_TEST_DATABASE_URL' }, async () => {
  const dbName = new URL(url!).pathname.replace(/^\//, '');
  assert.ok(dbName.endsWith('_test'), 'só roda em banco _test');
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl: url! });
  await prisma.$connect();
  try {
    const mk = async (name: string) =>
      (await prisma.user.create({ data: { email: `${name}-${crypto.randomUUID()}@teste.com`, passwordHash: 'x', profile: { create: { username: `${name}${Date.now()}`.slice(0, 20), displayName: name } } } })).id;
    const ana = await mk('ana');
    const bia = await mk('bia');
    const flash = new PrismaFlashRepository(prisma);
    const admin = new PrismaAdminRepository(prisma);
    const HOUR = 3600_000;
    const t0 = new Date(Date.now() - 5 * 24 * HOUR);
    const t1 = new Date(t0.getTime() + 2 * HOUR);

    // Ana liga o NOW duas vezes, convida a Bia e a Bia aceita.
    await flash.createSession({ id: crypto.randomUUID(), userId: ana, startsAt: t0, expiresAt: new Date(t0.getTime() + HOUR), endedAt: null, note: null }, t0);
    await flash.endSession(ana, new Date(t0.getTime() + 10 * 60_000));
    await flash.createSession({ id: crypto.randomUUID(), userId: ana, startsAt: t1, expiresAt: new Date(t1.getTime() + HOUR), endedAt: null, note: 'bora' }, t1);
    const invite = { id: crypto.randomUUID(), fromUserId: ana, toUserId: bia, status: 'PENDING' as const, createdAt: t1, expiresAt: new Date(t1.getTime() + 15 * 60_000), respondedAt: null, endedAt: null };
    await flash.createInvite(invite, t1);
    const accepted = { ...invite, status: 'ACCEPTED' as const, respondedAt: new Date(t1.getTime() + 60_000) };
    await flash.saveInvite(accepted);
    await flash.saveInvite({ ...accepted, meetAt: null }); // salvar de novo o mesmo encontro não conta outro

    // Limpeza de bem depois: as sessões e o convite somem do banco.
    // (a primeira passada encerra o encontro vencido; a segunda, um dia e pouco depois, apaga o que terminou).
    await flash.purgeExpired(new Date(Date.now() + 2 * 24 * HOUR));
    await flash.purgeExpired(new Date(Date.now() + 4 * 24 * HOUR));
    assert.equal(await prisma.flashSession.count({ where: { userId: ana } }), 0);
    assert.equal(await prisma.flashInvite.count({ where: { fromUserId: ana } }), 0);

    const now = new Date();
    const a = await admin.userStats(ana, t0, now);
    assert.equal(a?.now.sessions, 2);
    assert.equal(a?.now.sessions30, 2);
    assert.equal(a?.now.lastAt?.getTime(), t1.getTime());
    assert.equal(a?.now.invitesSent, 1);
    assert.equal(a?.now.invitesReceived, 0);
    assert.equal(a?.now.meetups, 1);
    const b = await admin.userStats(bia, t0, now);
    assert.equal(b?.now.sessions, 0);
    assert.equal(b?.now.invitesReceived, 1);
    assert.equal(b?.now.meetups, 1);

    // Apagar a conta leva o histórico junto.
    await prisma.user.delete({ where: { id: ana } });
    assert.equal(await prisma.flashUsage.count({ where: { userId: ana } }), 0);
    await prisma.user.delete({ where: { id: bia } });
  } finally {
    await prisma.$disconnect();
  }
});
