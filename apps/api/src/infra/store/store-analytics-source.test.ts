import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  appleReviewOf, appleUnitKind, appStoreConnectToken, decodeReport, googleInstallDays, googleReviewOf, monthsOf, parseTable, reportingRows, StoreAnalyticsFetcher, sumAppleSales,
} from './store-analytics-source.ts';
import type { StoreFetch } from './store-analytics-source.ts';

const ecKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const p8 = ecKey.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const res = (status: number, body: string | Buffer) => {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  return { status, text: async () => buf.toString('utf8'), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer };
};

const utf16 = (s: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);

describe('lojas: leitura dos relatórios', () => {
  it('token do App Store Connect é ES256 com kid, issuer e público da Apple', () => {
    const token = appStoreConnectToken({ keyId: 'ABC123DEFG', issuerId: '57246542-96fe-1a63-e053-0824d011072a', privateKey: p8 }, 1_000);
    const [h, p, s] = token.split('.');
    assert.deepEqual(JSON.parse(Buffer.from(h!, 'base64url').toString()), { alg: 'ES256', kid: 'ABC123DEFG', typ: 'JWT' });
    const payload = JSON.parse(Buffer.from(p!, 'base64url').toString());
    assert.equal(payload.aud, 'appstoreconnect-v1');
    assert.ok(payload.exp - payload.iat <= 20 * 60);
    assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: ecKey.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s!, 'base64url')));
  });

  it('lê gzip, UTF-16 e CSV com aspas', () => {
    assert.equal(decodeReport(gzipSync('a\tb\n1\t2')), 'a\tb\n1\t2');
    assert.equal(decodeReport(utf16('x,y')), 'x,y');
    assert.deepEqual(parseTable('"Date","Note"\r\n"2026-12-01","a, ""b"""\r\n', ','), [{ Date: '2026-12-01', Note: 'a, "b"' }]);
    assert.deepEqual(monthsOf(['2026-11-30', '2026-12-01', '2026-12-02']), ['202611', '202612']);
  });

  it('soma downloads, downloads de novo e atualizações da Apple; compra no app não conta', () => {
    assert.equal(appleUnitKind('1F'), 'download');
    assert.equal(appleUnitKind('IA1'), undefined);
    const rows = parseTable(['Product Type Identifier\tUnits\tCountry Code', '1F\t5\tBR', '1\t2\tUS', '3F\t1\tBR', '7F\t9\tBR', 'IA1\t4\tBR'].join('\n'), '\t');
    const s = sumAppleSales(rows);
    assert.equal(s.downloads, 7);
    assert.equal(s.redownloads, 1);
    assert.equal(s.updates, 9);
    assert.deepEqual([...s.byCountry], [['BR', 5], ['US', 2]]);
  });

  it('instalações e nota do Play Console por dia', () => {
    const inst = parseTable('Date,Package Name,Daily Device Installs,Daily Device Uninstalls,Daily Device Upgrades,Total User Installs,Daily User Installs,Daily User Uninstalls,Active Device Installs,Install events,Update events,Uninstall events\n2026-12-01,br.com.askout,4,1,2,50,3,1,40,5,6,1\n', ',');
    const rates = parseTable('Date,Package Name,Daily Average Rating,Total Average Rating\n2026-12-01,br.com.askout,5,4.62\n2026-12-03,br.com.askout,NA,4.65\n', ',');
    const g = googleInstallDays(inst, rates, ['2026-12-01', '2026-12-02']);
    assert.deepEqual(g.daily[0], { day: '2026-12-01', installs: 3, uninstalls: 1, updates: 6, activeDevices: 40, rating: 4.62 });
    assert.equal(g.daily[1]!.installs, null);
    assert.equal(g.rating, 4.62);
    assert.equal(g.activeDevices, 40);
  });

  it('avaliações das duas lojas no mesmo formato', () => {
    assert.deepEqual(appleReviewOf({ id: '1', attributes: { rating: 4, title: 'Bom', body: 'Gostei', reviewerNickname: 'ana', createdDate: '2026-12-01T10:00:00-08:00', territory: 'BRA' }, relationships: { response: { data: { id: 'r' } } } }), {
      id: 'apple:1', store: 'APPLE', rating: 4, title: 'Bom', text: 'Gostei', author: 'ana', at: '2026-12-01T18:00:00.000Z', version: null, where: 'BRA', replied: true,
    });
    assert.deepEqual(googleReviewOf({ reviewId: 'g', authorName: 'Bia', comments: [{ userComment: { text: '\tTrava ao abrir', starRating: 2, lastModified: { seconds: '1764583200' }, appVersionName: '1.0.18', deviceMetadata: { productName: 'Galaxy S23' } } }] }), {
      id: 'google:g', store: 'GOOGLE', rating: 2, title: null, text: 'Trava ao abrir', author: 'Bia', at: '2025-12-01T10:00:00.000Z', version: '1.0.18', where: 'Galaxy S23', replied: false,
    });
    assert.equal(appleReviewOf({ id: '1', attributes: { rating: 9 } }), undefined);
  });

  it('linhas da Play Developer Reporting API', () => {
    const m = reportingRows({ rows: [{ startTime: { year: 2026, month: 12, day: 1 }, metrics: [{ metric: 'userPerceivedCrashRate', decimalValue: { value: '0.0123' } }] }] }, 'userPerceivedCrashRate');
    assert.deepEqual([...m], [['2026-12-01', 0.0123]]);
  });
});

describe('lojas: busca', () => {
  it('sem credenciais, só a nota pública da App Store; o resto diz o que falta', async () => {
    const calls: string[] = [];
    const fetch: StoreFetch = async (url) => {
      calls.push(url);
      return res(200, JSON.stringify({ resultCount: 1, results: [{ trackId: 123, averageUserRating: 4.7, userRatingCount: 31, version: '1.0.14', trackViewUrl: 'https://apps.apple.com/br/app/id123' }] }));
    };
    const s = await new StoreAnalyticsFetcher({ apple: { bundleId: 'br.com.askout' }, google: { packageName: 'br.com.askout' }, fetch }).snapshot({ from: '2026-12-01', to: '2026-12-02' });
    assert.equal(calls.length, 1);
    assert.ok(calls[0]!.startsWith('https://itunes.apple.com/lookup?bundleId=br.com.askout'));
    assert.equal(s.apple.listing.state, 'ok');
    if (s.apple.listing.state === 'ok') assert.equal(s.apple.listing.data.rating, 4.7);
    for (const p of [s.apple.reviews, s.apple.downloads, s.google.reviews, s.google.installs, s.google.vitals]) assert.equal(p.state, 'off');
  });

  it('com as chaves, busca tudo; erro numa loja não derruba a outra; guarda o resultado', async () => {
    const calls: string[] = [];
    const fetch: StoreFetch = async (url, init) => {
      calls.push(`${init.method} ${url}`);
      if (url.startsWith('https://itunes.apple.com/')) return res(200, JSON.stringify({ results: [{ trackId: 123 }] }));
      if (url.includes('/v1/apps/123/customerReviews')) {
        assert.match(init.headers['authorization']!, /^Bearer ey/);
        return res(200, JSON.stringify({ data: [{ id: 'a1', attributes: { rating: 5, body: 'Top', createdDate: '2026-12-01T00:00:00Z' } }] }));
      }
      if (url.includes('/v1/salesReports')) {
        if (url.includes('[reportDate]=2026-12-01')) return res(200, gzipSync('Product Type Identifier\tUnits\tCountry Code\n1F\t3\tBR\n7F\t2\tBR\n'));
        return res(404, JSON.stringify({ errors: [{ detail: 'no sales' }] }));
      }
      if (url.includes('/reviews?')) return res(403, JSON.stringify({ error: { message: 'The caller does not have permission' } }));
      if (url.includes('storage.googleapis.com')) {
        if (url.includes('installs_')) return res(200, utf16('Date,Daily User Installs,Daily User Uninstalls,Active Device Installs\n2026-12-01,7,1,30\n'));
        return res(404, '');
      }
      if (url.endsWith('crashRateMetricSet') || url.endsWith('anrRateMetricSet')) return res(200, JSON.stringify({ freshnessInfo: { freshnesses: [{ aggregationPeriod: 'DAILY', latestEndTime: { year: 2026, month: 12, day: 2 } }] } }));
      if (url.endsWith(':query')) {
        const body = JSON.parse(init.body!);
        assert.deepEqual(body.timelineSpec.endTime, { year: 2026, month: 12, day: 2, timeZone: { id: 'America/Los_Angeles' } });
        const metric = body.metrics[0];
        return res(200, JSON.stringify({ rows: [{ startTime: { year: 2026, month: 12, day: 1 }, metrics: [{ metric, decimalValue: { value: metric.includes('Crash') ? '0.02' : '0.001' } }] }] }));
      }
      return res(500, '');
    };
    const tokens = { get: async () => 'google-token' };
    let now = Date.parse('2026-12-20T12:00:00Z');
    const fetcher = new StoreAnalyticsFetcher({
      apple: { bundleId: 'br.com.askout', asc: { keyId: 'ABC123DEFG', issuerId: '57246542-96fe-1a63-e053-0824d011072a', privateKey: p8, vendorNumber: '85000000' } },
      google: { packageName: 'br.com.askout', tokens, reportsBucket: 'pubsite_prod_rev_1' },
      fetch,
      nowMs: () => now,
    });
    const s = await fetcher.snapshot({ from: '2026-12-01', to: '2026-12-02' });
    assert.equal(s.apple.reviews.state, 'ok');
    assert.equal(s.apple.downloads.state, 'ok');
    if (s.apple.downloads.state === 'ok') {
      assert.deepEqual(s.apple.downloads.data.daily, [
        { day: '2026-12-01', downloads: 3, redownloads: 0, updates: 2 },
        { day: '2026-12-02', downloads: 0, redownloads: 0, updates: 0 },
      ]);
      assert.deepEqual(s.apple.downloads.data.byCountry, [{ country: 'BR', downloads: 3 }]);
    }
    assert.equal(s.google.reviews.state, 'error');
    if (s.google.reviews.state === 'error') assert.match(s.google.reviews.error, /recusou o acesso \(403\)/);
    assert.equal(s.google.installs.state, 'ok');
    if (s.google.installs.state === 'ok') assert.equal(s.google.installs.data.daily[0]!.installs, 7);
    assert.equal(s.google.vitals.state, 'ok');
    if (s.google.vitals.state === 'ok') {
      assert.equal(s.google.vitals.data.crashRate, 0.02);
      assert.equal(s.google.vitals.data.daily[1]!.crashRate, null);
    }
    const count = calls.length;
    await fetcher.snapshot({ from: '2026-12-01', to: '2026-12-02' });
    assert.equal(calls.length, count, 'guardado por 30 minutos');
    now += 31 * 60_000;
    await fetcher.snapshot({ from: '2026-12-01', to: '2026-12-02' });
    assert.equal(calls.filter((c) => c.includes('salesReports')).length, 2, 'relatório diário da Apple não é baixado de novo');
  });
});
