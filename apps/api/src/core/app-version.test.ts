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
