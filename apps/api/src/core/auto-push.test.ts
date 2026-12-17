import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './testing/world.ts';
import { deviceFromUserAgent, loginMethodOf } from './login-log.ts';

const admin = (userId: string) => ({ userId, role: 'ADMIN' as const });
const ios = (n: string) => 'apns:' + n.repeat(64).slice(0, 64);
const android = (n: string) => 'fcm:' + n.repeat(40).slice(0, 40);

async function setup() {
  const w = makeWorld();
  w.push.nativeEnabled = true;
  const { ana, bia, caio } = await w.signUpMany('ana', 'bia', 'caio');
  await w.pushSubscriptions.upsert({ userId: bia!, endpoint: ios('b'), p256dh: 'apns', auth: 'apns', createdAt: w.clock.now(), device: 'iPhone' });
  await w.pushSubscriptions.upsert({ userId: bia!, endpoint: android('b'), p256dh: 'fcm', auth: 'fcm', createdAt: w.clock.now(), device: 'Samsung SM-S918B' });
  return { w, ana: ana!, bia: bia!, caio: caio! };
}

test('notificações automáticas: registra para quem, a situação e cada aparelho', async () => {
  const { w, ana, bia } = await setup();
  w.push.results.set(android('b'), 'GONE');
  await w.core.follows.follow(ana, bia);
  await w.core.flushNotifications();
  const page = await w.core.autoPushes.list(admin(ana), {});
  assert.equal(page.total, 1);
  const row = page.items[0]!;
  assert.equal(row.user?.username, 'bia');
  assert.equal(row.status, 'PARTIAL');
  assert.deepEqual(row.deliveries.map((d) => [d.platform, d.device, d.result]).sort(), [['ANDROID', 'Samsung SM-S918B', 'GONE'], ['IOS', 'iPhone', 'SENT']]);
});

test('notificações automáticas: sem aparelho e silenciada também ficam registradas; filtros; só admin', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.follows.follow(bia, caio); // caio não tem aparelho
  await w.core.notifications.setMuteSettings(bia, { all: true });
  await w.core.follows.follow(caio, bia); // bia silenciou tudo
  await w.core.flushNotifications();
  const all = await w.core.autoPushes.list(admin(ana), {});
  assert.deepEqual(all.items.map((r) => [r.user?.username, r.status]).sort(), [['bia', 'MUTED'], ['caio', 'NO_DEVICE']]);
  const muted = await w.core.autoPushes.list(admin(ana), { status: 'MUTED' });
  assert.deepEqual(muted.items.map((r) => r.user?.username), ['bia']);
  const byUser = await w.core.autoPushes.list(admin(ana), { q: '@caio' });
  assert.deepEqual(byUser.items.map((r) => r.status), ['NO_DEVICE']);
  assert.equal((await w.core.autoPushes.list(admin(ana), { q: '@ninguem' })).total, 0);
  await assert.rejects(() => w.core.autoPushes.list({ userId: bia, role: 'USER' }, {}), /administradores/);
  await assert.rejects(() => w.core.autoPushes.list(admin(ana), { status: 'XYZ' }), /Filtro/);
});

test('notificações automáticas: limpeza apaga o que passou de 90 dias', async () => {
  const { w, ana, bia } = await setup();
  await w.core.follows.follow(ana, bia);
  await w.core.flushNotifications();
  w.clock.tick(91 * 86_400_000);
  assert.equal(await w.core.autoPushes.purgeOld(), 1);
  assert.equal((await w.core.autoPushes.list(admin(ana), {})).total, 0);
});

test('notificações automáticas: texto de conversa fica cifrado no banco e não aparece na gestão', async () => {
  const { w, ana, bia } = await setup();
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  const dm = await w.core.conversations.open(ana, bia);
  await w.core.conversations.send(ana, dm.id, { body: 'segredo da conversa' });
  await w.core.flushNotifications();
  const stored = w.autoPushes.rows.find((r) => r.type === 'MESSAGE')!;
  assert.ok(stored.body.startsWith('enc:') && stored.title.startsWith('enc:'));
  assert.ok(!stored.body.includes('segredo'));
  assert.equal(w.secretBox.open(stored.body.slice(4)), 'segredo da conversa', 'cifrado com a chave do servidor');
  const row = (await w.core.autoPushes.list(admin(ana), { type: 'MESSAGE' })).items[0]!;
  assert.deepEqual([row.encrypted, row.title, row.body], [true, '', '']);
  assert.equal((await w.core.autoPushes.list(admin(ana), { q: 'segredo' })).total, 0, 'a busca não acha texto cifrado');
  assert.equal((await w.core.autoPushes.list(admin(ana), { q: 'enc' })).total, 0);
  const other = (await w.core.autoPushes.list(admin(ana), {})).items.find((r) => r.type !== 'MESSAGE')!;
  assert.equal(other.encrypted, false);
  assert.notEqual(other.body, '');
});

test('notificações automáticas: registros antigos de conversa, com texto aberto, são cifrados pela limpeza', async () => {
  const { w, ana, bia } = await setup();
  await w.autoPushes.add({ id: 'a1', userId: bia, type: 'MESSAGE', title: 'ana', body: 'texto antigo', url: '/conversas/x', status: 'SENT', deliveries: [], createdAt: w.clock.now() });
  await w.autoPushes.add({ id: 'a2', userId: bia, type: 'FOLLOW_NEW', title: 'Novo seguidor', body: 'ana começou a seguir você', url: '/perfil/ana', status: 'SENT', deliveries: [], createdAt: w.clock.now() });
  assert.equal((await w.core.autoPushes.list(admin(ana), { type: 'MESSAGE' })).items[0]!.body, '', 'nem antes de cifrar aparece');
  assert.equal(await w.core.autoPushes.sealOld(), 1);
  const [a1, a2] = [w.autoPushes.rows.find((r) => r.id === 'a1')!, w.autoPushes.rows.find((r) => r.id === 'a2')!];
  assert.equal(w.secretBox.open(a1.body.slice(4)), 'texto antigo');
  assert.equal(a2.body, 'ana começou a seguir você');
  assert.equal(await w.core.autoPushes.sealOld(), 0, 'não cifra de novo');
});

test('logins: Pessoas mostra o último login, quantos e o aparelho', async () => {
  const { w, ana, bia } = await setup();
  await w.core.logins.record({ userId: bia, method: 'PASSWORD', surface: 'APP', ip: '1.2.3.4', userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36' });
  w.clock.tick(60_000);
  await w.core.logins.record({ userId: bia, method: 'GOOGLE', surface: 'APP', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', origin: 'capacitor://localhost' });
  const list = await w.core.admin.searchUsers(admin(ana), { q: 'bia' });
  const row = list.items.find((u) => u.username === 'bia')!;
  assert.equal(row.logins.count, 2);
  assert.equal(row.logins.lastDevice, 'App · iPhone (iOS 17.5)');
  assert.equal(row.logins.lastMethod, 'GOOGLE');
  const detail = await w.core.admin.userDetail(admin(ana), bia);
  assert.deepEqual(detail.logins.recent.map((r) => r.device), ['App · iPhone (iOS 17.5)', 'App · Android 14 · SM-S918B']);
  const none = (await w.core.admin.searchUsers(admin(ana), { q: 'ana' })).items.find((u) => u.username === 'ana')!;
  assert.deepEqual([none.logins.count, none.logins.lastAt], [0, null]);
});

test('logins: aparelho pelo user agent e o jeito de entrar pela rota', () => {
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'), 'Navegador · Chrome no Windows');
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'), 'Navegador · Safari no Mac');
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36'), 'Navegador · Android 10');
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (Linux; Android 13; moto g84 5G Build/T1TC; wv) AppleWebKit/537.36', 'https://localhost'), 'App · Android 13 · moto g84 5G');
  assert.equal(deviceFromUserAgent(null), 'Desconhecido');
  assert.equal(loginMethodOf('/auth/login'), 'PASSWORD');
  assert.equal(loginMethodOf('/api/auth/social', 'apple'), 'APPLE');
  assert.equal(loginMethodOf('/admin/mfa/verify'), 'MFA');
  assert.equal(loginMethodOf('/auth/phone/sms/confirm'), 'SMS');
  assert.equal(loginMethodOf('/auth/signup/confirm'), 'SIGNUP');
  assert.equal(loginMethodOf('/auth/refresh'), undefined);
  assert.equal(loginMethodOf('/auth/signup'), undefined);
});
