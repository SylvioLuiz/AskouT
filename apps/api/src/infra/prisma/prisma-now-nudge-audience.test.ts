import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PrismaNowNudgeAudienceRepository } from './prisma-now-nudge-audience.repository.ts';
import { PrismaNotificationRepository } from './prisma-notification.repository.ts';

/**
 * "Quem topa hoje?" contra um Postgres de TESTE (ASKOUT_TEST_DATABASE_URL, banco terminado em _test): quem pode receber
 * (limites por semana, silenciar, idade, aparelho, amigos). Sem a variável, é pulado.
 */
const url = process.env.ASKOUT_TEST_DATABASE_URL;

test('"Quem topa hoje?" no Postgres: quem pode receber', { skip: url ? false : 'defina ASKOUT_TEST_DATABASE_URL' }, async () => {
  const dbName = new URL(url!).pathname.replace(/^\//, '');
  assert.ok(dbName.endsWith('_test'), 'só roda em banco _test');
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl: url! });
  await prisma.$connect();
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const now = new Date();
  const created: string[] = [];
  try {
    const mk = async (name: string, opts: { openedAgo?: number | null; birth?: Date | null; device?: boolean } = {}) => {
      const id = (
        await prisma.user.create({
          data: {
            email: `${name}-${crypto.randomUUID()}@teste.com`,
            passwordHash: 'x',
            lastAppOpenAt: opts.openedAgo === null ? null : new Date(now.getTime() - (opts.openedAgo ?? HOUR)),
            birthDate: opts.birth ?? null,
            profile: { create: { username: `${name}${crypto.randomUUID().slice(0, 8)}`, displayName: name } },
          },
        })
      ).id;
      if (opts.device !== false) await prisma.pushSubscription.create({ data: { endpoint: `https://push.teste/${crypto.randomUUID()}`, userId: id, p256dh: 'k', auth: 'a', createdAt: now } });
      created.push(id);
      return id;
    };
    const repo = new PrismaNowNudgeAudienceRepository(prisma);
    const notifications = new PrismaNotificationRepository(prisma);

    const ok = await mk('ok');
    const semAparelho = await mk('semaparelho', { device: false });
    const sumida = await mk('sumida', { openedAgo: 40 * DAY });
    const nunca = await mk('nunca', { openedAgo: null });
    const menor = await mk('menor', { birth: new Date(now.getTime() - 16 * 365 * DAY) });
    const adulta = await mk('adulta', { birth: new Date(now.getTime() - 30 * 365 * DAY) });
    const calada = await mk('calada');
    const caladaTudo = await mk('caladatudo');
    const recente = await mk('recente');
    const semana = await mk('semana');
    const ligou = await mk('ligou');
    const sozinha = await mk('sozinha');
    const amiga = await mk('amiga', { device: false, openedAgo: null });
    // Todo mundo (menos a Sozinha) é amiga da Amiga: seguem uma à outra.
    for (const id of created.filter((x) => x !== sozinha && x !== amiga)) {
      await prisma.follow.create({ data: { followerId: id, followeeId: amiga, status: 'ACCEPTED' } });
      await prisma.follow.create({ data: { followerId: amiga, followeeId: id, status: 'ACCEPTED' } });
    }
    // Só segue (sem volta) não é amizade.
    await prisma.follow.create({ data: { followerId: sozinha, followeeId: ok, status: 'ACCEPTED' } });
    await notifications.setMuteSettings(calada, { all: false, chats: false, events: false, nudges: true }, now);
    await notifications.setMuteSettings(caladaTudo, { all: true, chats: false, events: false, nudges: false }, now);
    assert.deepEqual(await notifications.getMuteSettings(calada), { all: false, chats: false, events: false, nudges: true });
    await repo.record([recente], new Date(now.getTime() - 20 * HOUR));
    await repo.record([semana], new Date(now.getTime() - 3 * DAY));
    await repo.record([semana], new Date(now.getTime() - 5 * DAY));
    await prisma.flashUsage.create({ data: { userId: ligou, kind: 'ON', at: new Date(now.getTime() - HOUR) } });

    const query = {
      activeSince: new Date(now.getTime() - 30 * DAY),
      bornBefore: new Date(now.getTime() - 18 * 365.25 * DAY),
      nudgedSince: new Date(now.getTime() - 44 * HOUR),
      weekSince: new Date(now.getTime() - 7 * DAY),
      maxPerWeek: 2,
      onSince: new Date(now.getTime() - 2 * HOUR),
    };
    const all: string[] = [];
    let after: string | null = null;
    for (;;) {
      const page = await repo.listCandidates(query, after, 3);
      all.push(...page);
      if (page.length < 3) break;
      after = page[page.length - 1]!;
    }
    const mine = all.filter((id) => created.includes(id)).sort();
    assert.deepEqual(mine, [ok, adulta].sort(), 'só quem passa em todos os filtros');
    assert.deepEqual([...all].sort(), all, 'em ordem de id, para paginar');
    for (const id of [semAparelho, sumida, nunca, menor, calada, caladaTudo, recente, semana, ligou, sozinha, amiga]) assert.ok(!all.includes(id));

    // Gravar de novo libera o limite certo: depois de receber agora, a Ok sai da lista.
    await repo.record([ok, ok], now);
    assert.equal(await prisma.flashUsage.count({ where: { userId: ok, kind: 'NUDGE' } }), 1, 'repetido conta uma vez');
    const again = await repo.listCandidates(query, null, 1000);
    assert.ok(!again.includes(ok));
    assert.ok(again.includes(adulta));
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: created } } });
    await prisma.$disconnect();
  }
});
