import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { AreaCatalog, AreaShape } from '../../core/ports.ts';

/**
 * Municípios e estados do Brasil com o contorno de cada município (malha do IBGE, via o pacote aberto
 * "ibge-cidades-com-poligonos", licença ISC). O arquivo vem junto da API, então não depende de serviço de fora.
 * Coordenadas guardadas em inteiros (grau × 10⁴, ~11 m), cada anel achatado em [lng, lat, lng, lat, ...].
 * O estado é a soma dos seus municípios.
 */
interface RawCity {
  /** Código IBGE. */
  c: string;
  n: string;
  u: string;
  /** [minLng, minLat, maxLng, maxLat] × 10⁴. */
  b: [number, number, number, number];
  r: number[][];
}

const DATA_URL = new URL('./municipios-br.json.gz', import.meta.url);
const SCALE = 1e4;

export const UF_NAMES: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás',
  MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco',
  PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina',
  SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};

export const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Ponto dentro dos anéis (par-ímpar: buracos e ilhas funcionam sem separar contorno de buraco). */
function insideRings(x: number, y: number, rings: number[][]): boolean {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

const inBox = (b: RawCity['b'], x: number, y: number) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const toBox = (b: RawCity['b']) => ({ minLng: b[0] / SCALE, minLat: b[1] / SCALE, maxLng: b[2] / SCALE, maxLat: b[3] / SCALE });

export class IbgeAreaCatalog implements AreaCatalog {
  private loaded: { cities: RawCity[]; byCode: Map<string, RawCity>; byUf: Map<string, RawCity[]>; folded: string[] } | undefined;

  private data() {
    if (!this.loaded) {
      const cities = JSON.parse(gunzipSync(readFileSync(DATA_URL)).toString('utf8')) as RawCity[];
      const byUf = new Map<string, RawCity[]>();
      for (const c of cities) byUf.set(c.u, [...(byUf.get(c.u) ?? []), c]);
      this.loaded = { cities, byCode: new Map(cities.map((c) => [c.c, c])), byUf, folded: cities.map((c) => fold(c.n)) };
    }
    return this.loaded;
  }

  search(query: string, limit: number): { kind: 'CITY' | 'STATE'; code: string; label: string }[] {
    const q = fold(query);
    if (q.length < 2) return [];
    const { cities, folded } = this.data();
    const states = Object.entries(UF_NAMES)
      .filter(([uf, name]) => fold(name).startsWith(q) || uf.toLowerCase() === q)
      .map(([uf, name]) => ({ kind: 'STATE' as const, code: uf, label: `${name} (estado)` }));
    // Começa com o texto antes de só conter; dentro de cada grupo, nome mais curto primeiro (São Paulo antes de São Paulo das Missões).
    const starts: number[] = [];
    const contains: number[] = [];
    folded.forEach((name, i) => {
      if (name.startsWith(q)) starts.push(i);
      else if (name.includes(q)) contains.push(i);
    });
    const order = (a: number, b: number) => folded[a]!.length - folded[b]!.length || folded[a]!.localeCompare(folded[b]!);
    const found = [...starts.sort(order), ...contains.sort(order)].map((i) => cities[i]!).map((c) => ({ kind: 'CITY' as const, code: c.c, label: `${c.n}, ${c.u}` }));
    return [...states, ...found].slice(0, limit);
  }

  find(kind: 'CITY' | 'STATE', code: string): AreaShape | undefined {
    const { byCode, byUf } = this.data();
    if (kind === 'CITY') {
      const city = byCode.get(code);
      if (!city) return undefined;
      return { kind, code, label: `${city.n}, ${city.u}`, box: toBox(city.b), contains: (lat, lng) => this.inCity(city, lng * SCALE, lat * SCALE) };
    }
    const list = byUf.get(code);
    const name = UF_NAMES[code];
    if (!list || !name) return undefined;
    const b: RawCity['b'] = [Math.min(...list.map((c) => c.b[0])), Math.min(...list.map((c) => c.b[1])), Math.max(...list.map((c) => c.b[2])), Math.max(...list.map((c) => c.b[3]))];
    return {
      kind, code, label: `${name} (estado)`, box: toBox(b),
      contains: (lat, lng) => {
        const x = lng * SCALE, y = lat * SCALE;
        return inBox(b, x, y) && list.some((c) => this.inCity(c, x, y));
      },
    };
  }

  locate(lat: number, lng: number): string | undefined {
    const x = lng * SCALE, y = lat * SCALE;
    const city = this.data().cities.find((c) => this.inCity(c, x, y));
    return city ? `${city.n}, ${city.u}` : undefined;
  }

  private inCity(c: RawCity, x: number, y: number): boolean {
    return inBox(c.b, x, y) && insideRings(x, y, c.r);
  }
}
