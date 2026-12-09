import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OverpassPlaceSource } from './overpass-place-source.ts';

const C = { lat: -23.55052, lng: -46.63331 };
const body = {
  elements: [
    { type: 'node', id: 1, lat: -23.55, lon: -46.63, tags: { name: 'Bar do Zé', amenity: 'bar' } },
    { type: 'way', id: 2, center: { lat: -23.551, lon: -46.634 }, tags: { name: 'Café Central', amenity: 'cafe' } },
    { type: 'node', id: 3, lat: -23.5, lon: -46.6, tags: { amenity: 'pub' } },
    { type: 'node', id: 1, lat: -23.55, lon: -46.63, tags: { name: 'Bar do Zé', amenity: 'bar' } },
    { type: 'node', id: 4, tags: { name: 'Sem coordenada' } },
  ],
};

function fake(fn: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return fn(url, init);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

test('lê nós e vias, ignora sem nome, sem coordenada e repetidos', async () => {
  const f = fake(() => Response.json(body));
  const src = new OverpassPlaceSource({ fetchImpl: f.fetchImpl, contact: 'a@b.com' });
  const res = await src.nearby(C, 3000, 10);
  assert.equal(res.available, true);
  assert.deepEqual(res.places.map((p) => [p.externalId, p.name, p.category]), [['node/1', 'Bar do Zé', 'bar'], ['way/2', 'Café Central', 'cafe']]);
  assert.equal(res.places[1]!.lat, -23.551);
});

test('manda a consulta com coordenada arredondada e identifica o app', async () => {
  const f = fake(() => Response.json(body));
  await new OverpassPlaceSource({ fetchImpl: f.fetchImpl, contact: 'a@b.com' }).nearby(C, 3000, 10);
  const call = f.calls[0]!;
  assert.equal(call.init.method, 'POST');
  const data = new URLSearchParams(String(call.init.body)).get('data')!;
  assert.match(data, /around:3000,-23\.551,-46\.633/);
  assert.ok(!data.includes('23.55052'), 'ponto exato não sai do servidor');
  assert.match((call.init.headers as Record<string, string>)['user-agent']!, /^AskouT\/.*a@b\.com/);
});

test('cache de 10 minutos por região', async () => {
  let t = 0;
  const f = fake(() => Response.json(body));
  const src = new OverpassPlaceSource({ fetchImpl: f.fetchImpl, now: () => t });
  await src.nearby(C, 3000, 10);
  await src.nearby({ lat: C.lat + 0.00001, lng: C.lng }, 3000, 1);
  assert.equal(f.calls.length, 1);
  t = 11 * 60_000;
  await src.nearby(C, 3000, 10);
  assert.equal(f.calls.length, 2);
});

test('falhas viram indisponível, sem lançar e sem guardar no cache', async () => {
  for (const make of [
    () => new Response('erro', { status: 429 }),
    () => new Response('não é json', { status: 200 }),
    () => {
      throw new Error('rede');
    },
  ]) {
    const f = fake(make);
    const src = new OverpassPlaceSource({ fetchImpl: f.fetchImpl });
    assert.deepEqual(await src.nearby(C, 3000, 10), { available: false, places: [] });
    await src.nearby(C, 3000, 10);
    assert.equal(f.calls.length, 2, 'falha não é cacheada');
  }
});

test('respeita o limite pedido', async () => {
  const f = fake(() => Response.json(body));
  const res = await new OverpassPlaceSource({ fetchImpl: f.fetchImpl }).nearby(C, 3000, 1);
  assert.equal(res.places.length, 1);
});

test('busca por nome (Photon): lê nome, id do OSM e endereço; sem posição, fica no Brasil; guarda 10 minutos', async () => {
  const photon = {
    features: [
      { geometry: { coordinates: [-46.6784, -23.5275] }, properties: { osm_type: 'W', osm_id: 77, osm_value: 'stadium', name: 'Arena das Palmeiras', street: 'Av. Francisco Matarazzo', housenumber: '1705', city: 'São Paulo', state: 'SP' } },
      { geometry: { coordinates: [1, 1] }, properties: { osm_type: 'X', osm_id: 1, name: 'Tipo estranho' } },
      { geometry: { coordinates: [1, 1] }, properties: { osm_type: 'N', osm_id: 2 } },
    ],
  };
  const f = fake(() => Response.json(photon));
  const src = new OverpassPlaceSource({ fetchImpl: f.fetchImpl, contact: 'a@b.com' });
  const res = await src.search('arena', undefined, 5);
  assert.deepEqual(res.places.map((p) => [p.externalId, p.source, p.name, p.address]), [['way/77', 'OSM', 'Arena das Palmeiras', 'Av. Francisco Matarazzo, 1705 - São Paulo - SP']]);
  assert.match(f.calls[0]!.url, /bbox=/);
  await src.search('arena', undefined, 5);
  assert.equal(f.calls.length, 1);
  await src.search('arena', C, 5);
  assert.match(f.calls[1]!.url, /lat=-23\.55&lon=-46\.63/);
  assert.deepEqual(await new OverpassPlaceSource({ fetchImpl: fake(() => new Response('x', { status: 500 })).fetchImpl }).search('a', undefined, 5), { available: false, places: [] });
});

test('busca por endereço (Photon): rua vem marcada como rua; número sem nome vira "Rua X, 123"', async () => {
  const photon = {
    features: [
      { geometry: { coordinates: [-46.66, -23.556] }, properties: { osm_type: 'W', osm_id: 42, osm_key: 'highway', osm_value: 'primary', type: 'street', name: 'Rua Augusta', district: 'Consolação', city: 'São Paulo', state: 'SP' } },
      { geometry: { coordinates: [-46.6612, -23.5581] }, properties: { osm_type: 'N', osm_id: 77, osm_key: 'place', osm_value: 'house', type: 'house', street: 'Rua Augusta', housenumber: '1500', city: 'São Paulo', state: 'SP' } },
      // Fora do Brasil e área (vilarejo, área de proteção): ficam de fora.
      { geometry: { coordinates: [-8.6, 41.15] }, properties: { osm_type: 'N', osm_id: 90, osm_key: 'shop', osm_value: 'confectionery', countrycode: 'PT', name: 'Bico Doce', city: 'Porto' } },
      { geometry: { coordinates: [-48.1, -20.38] }, properties: { osm_type: 'N', osm_id: 91, osm_key: 'place', osm_value: 'hamlet', countrycode: 'BR', name: 'Bico Doce', city: 'Ipuã' } },
      { geometry: { coordinates: [-43.57, -22.74] }, properties: { osm_type: 'R', osm_id: 92, osm_key: 'boundary', osm_value: 'protected_area', countrycode: 'BR', name: 'Monumento Natural do Bico-doce' } },
    ],
  };
  const src = new OverpassPlaceSource({ fetchImpl: fake(() => Response.json(photon)).fetchImpl, contact: 'a@b.com' });
  const res = await src.search('rua augusta', C, 5);
  assert.deepEqual(res.places.map((p) => [p.externalId, p.name, p.address, p.street ?? false]), [
    ['way/42', 'Rua Augusta', 'Consolação - São Paulo - SP', true],
    ['node/77', 'Rua Augusta, 1500', 'Rua Augusta, 1500 - São Paulo - SP', false],
  ]);
});

test('lookup: confere um lugar do OSM pelo id; id fora do padrão nem sai do servidor', async () => {
  const f = fake(() => Response.json({ elements: [{ type: 'way', id: 77, center: { lat: -23.5, lon: -46.6 }, tags: { name: 'Arena', leisure: 'stadium', 'addr:street': 'Rua A', 'addr:housenumber': '1' } }] }));
  const src = new OverpassPlaceSource({ fetchImpl: f.fetchImpl });
  assert.equal(await src.lookup('ChIJabc'), undefined);
  assert.equal(f.calls.length, 0);
  const place = await src.lookup('way/77');
  assert.deepEqual([place?.name, place?.category, place?.address], ['Arena', 'stadium', 'Rua A, 1']);
  assert.match(new URLSearchParams(String(f.calls[0]!.init.body)).get('data')!, /way\(77\)/);
});

const nominatimUnifesp = [
  { osm_type: 'way', osm_id: 203986836, lat: '-23.5914743', lon: '-46.6491720', category: 'amenity', type: 'university', name: 'UNIFESP', address: { road: 'Rua Sargento José Spessoto', suburb: 'Vila Clementino', city: 'São Paulo', state: 'São Paulo', country_code: 'br' } },
  { osm_type: 'way', osm_id: 558122127, lat: '-23.1646863', lon: '-45.7933409', category: 'amenity', type: 'university', name: 'UNIFESP', address: { house_number: '1201', road: 'Avenida Cesare Monsueto Giulio Lattes', village: 'Eugênio de Melo', municipality: 'São José dos Campos', state: 'São Paulo', country_code: 'br' } },
  { osm_type: 'relation', osm_id: 1, lat: '-23.5', lon: '-46.6', category: 'boundary', type: 'administrative', name: 'Bairro', address: { country_code: 'br' } },
];

test('Photon fora do ar: a busca cai no Nominatim (grátis), avisa no log e fica 1 minuto sem esperar o Photon', async () => {
  let t = 0;
  const lines: string[] = [];
  const f = fake((url) => (url.includes('photon') ? new Response('bloqueado', { status: 403 }) : Response.json(nominatimUnifesp)));
  const src = new OverpassPlaceSource({ fetchImpl: f.fetchImpl, contact: 'a@b.com', now: () => t, log: (l) => lines.push(l) });
  const res = await src.search('unifesp', C, 10);
  assert.equal(res.available, true);
  assert.deepEqual(res.places.map((p) => [p.externalId, p.name, p.address]), [
    ['way/203986836', 'UNIFESP', 'Rua Sargento José Spessoto - Vila Clementino - São Paulo - São Paulo'],
    ['way/558122127', 'UNIFESP', 'Avenida Cesare Monsueto Giulio Lattes, 1201 - São José dos Campos - São Paulo'],
  ]);
  const nominatim = new URL(f.calls[1]!.url);
  assert.equal(nominatim.pathname, '/search');
  assert.equal(nominatim.searchParams.get('countrycodes'), 'br');
  assert.ok(nominatim.searchParams.get('viewbox'), 'com posição, dá preferência ao que está perto');
  assert.match(String((f.calls[1]!.init.headers as Record<string, string>)['user-agent']), /AskouT.*a@b\.com/);
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /Photon.*HTTP 403/);
  // Outra busca dentro de 1 minuto: direto no Nominatim, desde que já tenha passado 1 segundo do último pedido.
  t += 500;
  assert.deepEqual(await src.search('outra coisa', C, 10), { available: false, places: [] }, 'menos de 1 s: não pede ao Nominatim');
  assert.equal(f.calls.length, 2);
  t += 1200;
  assert.equal((await src.search('outra coisa', C, 10)).available, true);
  assert.equal(f.calls.length, 3);
  assert.ok(!f.calls[2]!.url.includes('photon'));
  // Passado 1 minuto, volta a tentar o Photon.
  t += 61_000;
  await src.search('mais uma', C, 10);
  assert.ok(f.calls[3]!.url.includes('photon'));
});

test('Photon e Nominatim fora do ar: indisponível, sem lançar e sem guardar no cache', async () => {
  let t = 0;
  const f = fake(() => {
    throw new Error('rede');
  });
  const src = new OverpassPlaceSource({ fetchImpl: f.fetchImpl, now: () => t, log: () => {} });
  assert.deepEqual(await src.search('unifesp', undefined, 5), { available: false, places: [] });
  t += 2000;
  await src.search('unifesp', undefined, 5);
  assert.equal(f.calls.length, 3, 'Photon + Nominatim, depois só o Nominatim');
});

test('lookup: Overpass fora do ar confere o lugar no Nominatim', async () => {
  const f = fake((url) => (url.includes('/lookup') ? Response.json([nominatimUnifesp[0]]) : new Response('x', { status: 504 })));
  const src = new OverpassPlaceSource({ fetchImpl: f.fetchImpl, log: () => {} });
  const place = await src.lookup('way/203986836');
  assert.deepEqual([place?.name, place?.category, place?.lat], ['UNIFESP', 'university', -23.5914743]);
  assert.equal(new URL(f.calls[1]!.url).searchParams.get('osm_ids'), 'W203986836');
});
