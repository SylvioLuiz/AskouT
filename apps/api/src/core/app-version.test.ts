import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareVersions, parseAppVersionInput } from './app-version.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

describe('versão do app', () => {
  it('compara número a número', () => {
    assert.equal(compareVersions('1.0.9', '1.0.10'), -1);
    assert.equal(compareVersions('1.0', '1.0.0'), 0);
    assert.equal(compareVersions('2.0', '1.9.9'), 1);
  });

  it('com o mesmo nome, compara o build do Google Play', () => {
    assert.equal(compareVersions('1.0.18 (155)', '1.0.18 (157)'), -1);
    assert.equal(compareVersions('1.0.18 (161)', '1.0.18 (157)'), 1);
    assert.equal(compareVersions('1.0.18(157)', '1.0.18 (157)'), 0);
    assert.equal(compareVersions('1.0.17 (999)', '1.0.18 (1)'), -1);
    assert.equal(compareVersions('1.0.18 (157)', '1.0.18'), 1);
    assert.deepEqual(parseAppVersionInput({ android: { latest: ' 1.0.18(157) ', minimum: '1.0.18 (150)' } }).android, { latest: '1.0.18 (157)', minimum: '1.0.18 (150)' });
    assert.throws(() => parseAppVersionInput({ android: { latest: '1.0.18 (157)', minimum: '1.0.18 (160)' } }));
    assert.throws(() => parseAppVersionInput({ android: { latest: '1.0.18 (abc)' } }));
  });

  it('confere o formato e a mínima abaixo da mais recente, por loja', () => {
    assert.deepEqual(parseAppVersionInput({ ios: { latest: ' 1.0.14 ', minimum: '' }, android: { latest: '1.0.3', minimum: '1.0.1' } }), {
      ios: { latest: '1.0.14', minimum: null },
      android: { latest: '1.0.3', minimum: '1.0.1' },
    });
    assert.throws(() => parseAppVersionInput({ ios: { latest: 'v1' } }));
    assert.throws(() => parseAppVersionInput({ android: { latest: '1.0.1', minimum: '1.0.2' } }));
  });

  it('só a gestão muda; o app lê sem login; fica na Auditoria', async () => {
    const w = makeWorld();
    const u = await w.signUpMany('adm', 'ana');
    w.users.users.set(u['adm']!, { ...w.users.users.get(u['adm']!)!, role: 'ADMIN' });
    const A = { userId: u['adm']!, role: 'ADMIN' as const };
    const U = { userId: u['ana']!, role: 'USER' as const };
    assert.deepEqual(await w.core.appVersion.get(), { ios: { latest: null, minimum: null }, android: { latest: null, minimum: null } });
    await rejectsWith(w.core.admin.setAppVersion(U, { ios: { latest: '1.0.0' } }), 'FORBIDDEN');
    await rejectsWith(w.core.admin.setAppVersion(A, { ios: { latest: 'abc' } }), 'VALIDATION');
    await w.core.admin.setAppVersion(A, { ios: { latest: '1.0.14', minimum: '1.0.10' }, android: { latest: '1.0.3' } });
    assert.deepEqual(await w.core.appVersion.get(), { ios: { latest: '1.0.14', minimum: '1.0.10' }, android: { latest: '1.0.3', minimum: null } });
    const audit = (await w.core.admin.audit(A, {})).items.filter((a) => a.action === 'APP_VERSION_UPDATED');
    assert.equal(audit.length, 1);
    assert.equal(audit[0]!.changes?.length, 3);
  });
});

describe('versão mais recente pelas automações das lojas', () => {
  it('Android em produção vira a mais recente, sem nunca voltar para trás', async () => {
    const w = makeWorld();
    assert.equal((await w.core.appReleases.published('android', '1.0.3', 'teste')).updated, true);
    assert.equal((await w.core.appReleases.published('android', '1.0.2', 'teste')).updated, false);
    assert.equal((await w.core.appReleases.published('android', '1.0.3', 'teste')).updated, false);
    assert.deepEqual((await w.core.appVersion.get()).android, { latest: '1.0.3', minimum: null });
    await rejectsWith(w.core.appReleases.published('web', '1.0', 'teste'), 'VALIDATION');
  });

  it('iPhone: a versão enviada para revisão só vira a mais recente quando a Apple avisa que publicou', async () => {
    const w = makeWorld();
    await w.core.appReleases.pendingIos('abc-123', '1.0.15');
    const event = (state: string, id = 'abc-123') => ({
      data: { type: 'appStoreVersionAppVersionStateUpdated', attributes: { newValue: state, oldValue: 'x' }, relationships: { instance: { data: { type: 'appStoreVersions', id } } } },
    });
    assert.equal((await w.core.appReleases.appleStateChanged(event('WAITING_FOR_REVIEW'))).updated, false);
    assert.equal((await w.core.appReleases.appleStateChanged(event('READY_FOR_DISTRIBUTION', 'outra'))).updated, false);
    assert.equal((await w.core.appVersion.get()).ios.latest, null);
    assert.equal((await w.core.appReleases.appleStateChanged(event('READY_FOR_DISTRIBUTION'))).updated, true);
    assert.equal((await w.core.appVersion.get()).ios.latest, '1.0.15');
  });
});
