import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PASSWORD, makeWorld } from './testing/world.ts';
import { rejectsWith } from './testing/helpers.ts';
import { ACCESS_LOG_RETENTION_DAYS, crc32, sha256Hex } from './judicial.ts';


async function setup() {
  const w = makeWorld();
  const { adm, ana, bia } = await w.signUpMany('adm', 'ana', 'bia');
  w.users.users.set(adm!, { ...w.users.users.get(adm!)!, role: 'ADMIN' });
  for (const [a, b] of [[ana!, bia!], [bia!, ana!]] as const) await w.follows.save({ followerId: a, followeeId: b, status: 'ACCEPTED', createdAt: w.clock.now() });
  const conv = await w.core.conversations.open(ana!, bia!);
  return { w, admin: { userId: adm!, role: 'ADMIN' as const }, ana: ana!, bia: bia!, conv: conv.id };
}

/** Lê os arquivos de um zip "stored". */
function unzip(zip: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    const size = view.getUint32(p + 18, true);
    const nameLen = view.getUint16(p + 26, true);
    const name = new TextDecoder().decode(zip.subarray(p + 30, p + 30 + nameLen));
    const data = zip.subarray(p + 30 + nameLen, p + 30 + nameLen + size);
    assert.equal(view.getUint32(p + 14, true), crc32(data), `CRC de ${name}`);
    out.set(name, data);
    p += 30 + nameLen + size;
  }
  return out;
}

const CASE = { caseNumber: '0001234-56.2026.8.26.0100', court: '1ª Vara Criminal de São Paulo', reason: 'Ofício pede conversas e IPs', from: '2026-01-01', to: '2026-12-31', scopes: ['PROFILE', 'MESSAGES', 'ACCESS_LOGS', 'CONTENT'] };

describe('proteção judicial', () => {
  it('só admin exporta, liga retenção ou vê o resumo', async () => {
    const { w, ana } = await setup();
    const user = { userId: ana, role: 'USER' as const };
    await rejectsWith(w.core.judicial.exportPackage(user, ana, CASE), 'FORBIDDEN');
    await rejectsWith(w.core.judicial.setLegalHold(user, ana, { on: true, reason: 'x' }), 'FORBIDDEN');
    await rejectsWith(w.core.judicial.overview(user, ana), 'FORBIDDEN');
  });

  it('exige processo, juízo, motivo, período e escopo', async () => {
    const { w, admin, ana } = await setup();
    const err = await rejectsWith(w.core.judicial.exportPackage(admin, ana, { scopes: [] }), 'VALIDATION');
    assert.deepEqual(Object.keys((err as unknown as { details: Record<string, string> }).details ?? {}).sort(), ['caseNumber', 'court', 'from', 'reason', 'scopes', 'to']);
    await rejectsWith(w.core.judicial.exportPackage(admin, ana, { ...CASE, from: '2026-12-31', to: '2026-01-01' }), 'VALIDATION');
  });

  it('gera o pacote com PDF, JSON, CSV e manifesto, com SHA-256 conferível e registro na auditoria', async () => {
    const { w, admin, ana, bia, conv } = await setup();
    await w.core.conversations.send(ana, conv, { body: 'oi, tudo bem?' });
    await w.core.conversations.send(bia, conv, { body: 'tudo; e você?' });
    await w.core.judicial.recordAccess({ userId: ana, ip: '203.0.113.7', surface: 'APP', userAgent: 'AskouT/1.0' });
    await w.core.judicial.recordAccess({ userId: ana, ip: '203.0.113.7', surface: 'APP' }); // mesma janela: não duplica
    const pkg = await w.core.judicial.exportPackage(admin, ana, CASE);

    assert.match(pkg.filename, /^askout-judicial-0001234-56\.2026\.8\.26\.0100-ana-\d{4}-\d{2}-\d{2}\.zip$/);
    assert.equal(pkg.sha256, sha256Hex(pkg.zip));
    const files = unzip(pkg.zip);
    assert.deepEqual([...files.keys()].sort(), ['dados.json', 'manifesto.json', 'mensagens.csv', 'publicacoes.csv', 'registros-de-acesso.csv', 'relatorio.pdf']);
    const manifest = JSON.parse(new TextDecoder().decode(files.get('manifesto.json'))) as { arquivos: { nome: string; sha256: string }[] };
    for (const f of manifest.arquivos) assert.equal(sha256Hex(files.get(f.nome)!), f.sha256, f.nome);
    assert.equal(new TextDecoder('latin1').decode(files.get('relatorio.pdf')!.subarray(0, 8)), '%PDF-1.4');

    const msgs = new TextDecoder().decode(files.get('mensagens.csv'));
    assert.match(msgs, /oi, tudo bem\?/);
    assert.match(msgs, /tudo; e você\?/, 'mensagens recebidas também entram');
    const access = new TextDecoder().decode(files.get('registros-de-acesso.csv'));
    assert.equal(access.match(/203\.0\.113\.7/g)?.length, 1);

    const audit = [...w.admin.audit.values()].find((a) => a.action === 'JUDICIAL_EXPORT');
    assert.ok(audit, 'exportação vai para a auditoria');
    assert.equal(audit.adminId, admin.userId);
    assert.ok(audit.changes?.some((c) => c.field === 'SHA-256 do pacote' && c.after === pkg.sha256));
    assert.match(audit.note ?? '', /0001234-56\.2026/);
  });

  it('recorta pelo período e pelo escopo pedidos', async () => {
    const { w, admin, ana, conv } = await setup();
    await w.core.conversations.send(ana, conv, { body: 'fora do período' });
    const pkg = await w.core.judicial.exportPackage(admin, ana, { ...CASE, from: '2027-01-01', to: '2027-01-31', scopes: ['MESSAGES'] });
    const files = unzip(pkg.zip);
    assert.ok(!files.has('registros-de-acesso.csv'));
    assert.doesNotMatch(new TextDecoder().decode(files.get('mensagens.csv')), /fora do período/);
  });

  it('retenção legal: liga com motivo, vai para a auditoria e protege os registros de acesso da limpeza', async () => {
    const { w, admin, ana, bia } = await setup();
    await w.core.judicial.recordAccess({ userId: ana, ip: '198.51.100.1', surface: 'APP' });
    await w.core.judicial.recordAccess({ userId: bia, ip: '198.51.100.2', surface: 'APP' });
    await rejectsWith(w.core.judicial.setLegalHold(admin, ana, { on: true }), 'VALIDATION');
    await w.core.judicial.setLegalHold(admin, ana, { on: true, reason: 'Processo 123' });
    await rejectsWith(w.core.judicial.setLegalHold(admin, ana, { on: true, reason: 'de novo' }), 'CONFLICT');
    assert.ok([...w.admin.audit.values()].some((a) => a.action === 'LEGAL_HOLD_ON' && a.targetId === ana));
    w.clock.tick((ACCESS_LOG_RETENTION_DAYS + 1) * 86_400_000);
    assert.equal(await w.core.judicial.purgeAccessLogs(), 1);
    assert.deepEqual(w.judicial.logs.map((l) => l.userId), [ana]);
    const o = await w.core.judicial.overview(admin, ana);
    assert.equal(o.legalHold?.reason, 'Processo 123');
    assert.equal(o.accessLogs.count, 1);
  });

  it('com retenção, mensagem apagada mantém o texto original no pacote', async () => {
    const { w, admin, ana, bia, conv } = await setup();
    await w.core.judicial.setLegalHold(admin, ana, { on: true, reason: 'Processo 123' });
    const sent = await w.core.conversations.send(bia, conv, { body: 'mensagem comprometedora' });
    await w.core.conversations.deleteMessage(bia, conv, sent.id);
    const files = unzip((await w.core.judicial.exportPackage(admin, ana, { ...CASE, scopes: ['MESSAGES'] })).zip);
    assert.match(new TextDecoder().decode(files.get('mensagens.csv')), /mensagem comprometedora/);
  });

  it('com retenção, a conta apagada pela pessoa continua exportável', async () => {
    const { w, admin, ana, conv } = await setup();
    await w.core.conversations.send(ana, conv, { body: 'antes de apagar' });
    await w.core.judicial.setLegalHold(admin, ana, { on: true, reason: 'Processo 123' });
    await w.core.account.deleteAccount(ana, { username: 'ana', password: PASSWORD });
    const preserved = await w.core.judicial.preservedAccounts(admin);
    assert.deepEqual(preserved.map((p) => [p.userId, p.label, p.legalHold]), [[ana, '@ana', true]]);
    const files = unzip((await w.core.judicial.exportPackage(admin, ana, CASE)).zip);
    assert.match(new TextDecoder().decode(files.get('mensagens.csv')), /antes de apagar/);
    assert.ok([...w.admin.audit.values()].some((a) => a.action === 'LEGAL_HOLD_PRESERVED'));
  });

  it('quem conversava com alguém sob retenção e apaga a conta deixa as mensagens guardadas para essa pessoa', async () => {
    const { w, admin, ana, bia, conv } = await setup();
    await w.core.conversations.send(bia, conv, { body: 'mensagem da bia' });
    await w.core.judicial.setLegalHold(admin, ana, { on: true, reason: 'Processo 123' });
    await w.core.account.deleteAccount(bia, { username: 'bia', password: PASSWORD });
    w.conversations.messages.splice(0, w.conversations.messages.length); // o banco apaga as mensagens de quem saiu
    const files = unzip((await w.core.judicial.exportPackage(admin, ana, { ...CASE, scopes: ['MESSAGES'] })).zip);
    assert.match(new TextDecoder().decode(files.get('mensagens.csv')), /mensagem da bia/);
  });

  it('sem retenção, apagar a conta não guarda nada', async () => {
    const { w, admin, ana } = await setup();
    await w.core.account.deleteAccount(ana, { username: 'ana', password: PASSWORD });
    assert.deepEqual(await w.core.judicial.preservedAccounts(admin), []);
    await rejectsWith(w.core.judicial.exportPackage(admin, ana, CASE), 'NOT_FOUND');
  });
});
