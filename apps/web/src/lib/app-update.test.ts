import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareVersions, updateNeeded, type AppVersionConfig } from './app-update.ts';

const cfg: AppVersionConfig = { ios: { latest: '1.0.14', minimum: '1.0.10' }, android: { latest: '1.0.3', minimum: null } };

describe('aviso de atualização', () => {
  it('compara versões número a número', () => {
    assert.equal(compareVersions('1.0.9', '1.0.10'), -1);
    assert.equal(compareVersions('1.0', '1.0.0'), 0);
  });

  it('abaixo da mínima obriga; abaixo da mais recente pergunta; em dia, nada', () => {
    assert.equal(updateNeeded({ platform: 'ios', version: '1.0.9' }, cfg)?.kind, 'required');
    const opt = updateNeeded({ platform: 'ios', version: '1.0.12' }, cfg);
    assert.equal(opt?.kind, 'optional');
    assert.match(opt!.storeUrl, /apps\.apple\.com/);
    assert.equal(updateNeeded({ platform: 'ios', version: '1.0.14' }, cfg), null);
    assert.equal(updateNeeded({ platform: 'ios', version: '1.1' }, cfg), null);
  });

  it('cada loja tem a sua configuração', () => {
    const a = updateNeeded({ platform: 'android', version: '1.0.1' }, cfg);
    assert.equal(a?.kind, 'optional');
    assert.match(a!.storeUrl, /play\.google\.com/);
    assert.equal(updateNeeded({ platform: 'android', version: '1.0.3' }, cfg), null);
  });

  it('Android: com o mesmo nome, quem tem um build mais antigo vê o aviso', () => {
    const play: AppVersionConfig = { ios: { latest: null, minimum: null }, android: { latest: '1.0.18 (157)', minimum: null } };
    const old = updateNeeded({ platform: 'android', version: '1.0.18', build: '155' }, play);
    assert.equal(old?.kind, 'optional');
    assert.equal(old?.installed, '1.0.18 (155)');
    assert.equal(updateNeeded({ platform: 'android', version: '1.0.18', build: '157' }, play), null);
    assert.equal(updateNeeded({ platform: 'android', version: '1.0.18', build: '161' }, play), null);
    assert.equal(updateNeeded({ platform: 'android', version: '1.0.17', build: '200' }, play)?.kind, 'optional');
    // Sem o build instalado, compara só o nome.
    assert.equal(updateNeeded({ platform: 'android', version: '1.0.18' }, play), null);
    // Mais recente sem build: o build instalado não faz diferença.
    assert.equal(updateNeeded({ platform: 'android', version: '1.0.3', build: '10' }, cfg), null);
  });

  it('sem configuração, no navegador ou com versão estranha, não avisa', () => {
    const empty: AppVersionConfig = { ios: { latest: null, minimum: null }, android: { latest: null, minimum: null } };
    assert.equal(updateNeeded({ platform: 'ios', version: '0.1' }, empty), null);
    assert.equal(updateNeeded({ platform: 'web', version: '1.0' }, cfg), null);
    assert.equal(updateNeeded({ platform: 'android', version: '1.0-beta' }, cfg), null);
  });
});
