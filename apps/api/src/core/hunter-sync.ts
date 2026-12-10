import { DomainError } from './errors.ts';
import type { HunterBridge } from './hunter-bridge.ts';

/**
 * A GESTÃO consulta o Hunter e publica. O Hunter só descobre e separa candidatos; aqui se acha o local, aplica a regra de
 * propriedade, barra duplicados e grava (tudo pela ponte). O que não puder publicar volta ao Hunter como "revisar" ou "rejeitado".
 */
export interface FeedItem { key: string; candidate: Record<string, unknown>; /** Nome legível do motor que achou ("Instagram dos locais"). */ sourceName?: string; /** Local já vinculado no Hunter (local oficial ou achado na consulta): dispensa a busca por nome. */ venueId?: string }
export type AckResult = 'PUBLISHED' | 'REVIEW' | 'REJECTED';

export interface HunterFeed {
  fetchApproved(): Promise<FeedItem[]>;
  /** `reason`: por que voltou para revisão (o Hunter mostra na etiqueta do evento). */
  ack(key: string, result: AckResult, ref?: string, reason?: string): Promise<void>;
}

export interface SyncReport { at: string; seen: number; published: number; review: number; rejected: number; stoppedDisabled: boolean }

const norm = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Mesmo local se um nome contém o outro (ex.: "Buxixo" e "Buxixo Rock Bar"). */
export function sameVenueName(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  return x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

export async function syncFromHunter(bridge: HunterBridge, feed: HunterFeed, now: Date = new Date()): Promise<SyncReport> {
  const report: SyncReport = { at: now.toISOString(), seen: 0, published: 0, review: 0, rejected: 0, stoppedDisabled: false };
  if (!(await bridge.isEnabled())) { report.stoppedDisabled = true; return report; }
  const items = await feed.fetchApproved();
  for (const { key, candidate: c, venueId: linkedVenue, sourceName } of items) {
    if (!/^[a-f0-9]{32}$/.test(key)) continue;
    report.seen += 1;
    const ref = `hunter:${key}`;
    const done = async (result: AckResult, askoutRef?: string, reason?: string): Promise<void> => {
      if (result === 'PUBLISHED') report.published += 1; else if (result === 'REJECTED') report.rejected += 1; else report.review += 1;
      await feed.ack(key, result, askoutRef, reason);
    };
    try {
      const name = str(c['venueName']);
      const area = c['area'] as { lat?: unknown; lng?: unknown } | undefined;
      const startsAt = str(c['startsAt']);
      if (!name || !startsAt) { await done('REVIEW', undefined, 'faltou o nome do local ou a data'); continue; }
      // Vinculado no Hunter: usa direto (a regra de propriedade e a existência do local são conferidas ao criar). Senão, procura pelo nome.
      let venueId = typeof linkedVenue === 'string' && UUID.test(linkedVenue) ? linkedVenue : undefined;
      // Evento avulso (Shotgun, cadastrado à mão) já nasce com o local escolhido no AskouT: só vale esse ID, nunca adivinha pelo nome.
      if (!venueId && c['source'] === 'avulso') { await done('REVIEW', undefined, 'evento avulso sem o local vinculado (refaça o cadastro escolhendo o local)'); continue; }
      if (!venueId) {
        const found = await bridge.lookupVenues({ q: name, lat: area?.lat, lng: area?.lng });
        // Nome igual primeiro; só depois o parecido ("Buxixo" e "Buxixo Rock Bar"). Entre os parecidos, só os que a gestão pode publicar.
        const same = found.venues.filter((v) => norm(v.name) === norm(name));
        const alike = found.venues.filter((v) => sameVenueName(v.name, name));
        const venue = same.find((v) => v.canPublish) ?? (same.length === 0 ? alike.find((v) => v.canPublish) : undefined);
        if (!venue) {
          const blocked = same[0] ?? alike[0];
          const why = !blocked ? `local "${name}" não encontrado no AskouT`
            : blocked.denied === 'OWNED' ? `o local "${blocked.name}" tem responsável no AskouT (só ele publica)`
            : blocked.denied === 'CLAIM_PENDING' ? `o local "${blocked.name}" tem pedido de responsável pendente`
            : `não consegui confirmar o local "${blocked.name}"`;
          await done('REVIEW', undefined, why);
          continue;
        }
        venueId = venue.id;
      }
      // Fim que o site informou só vale se vier depois do começo; senão, começo + 4h.
      const given = str(c['endsAt']);
      const endsAt = given && Date.parse(given) > Date.parse(startsAt) ? given : new Date(Date.parse(startsAt) + 4 * 3_600_000).toISOString();
      // Textos e links grandes demais (legenda longa do Instagram, link de imagem com mais de 2000 letras) não derrubam o evento: cortam ou saem.
      const cut = (v: unknown, max: number): unknown => (typeof v === 'string' && Array.from(v.trim()).length > max ? Array.from(v.trim()).slice(0, max - 1).join('') + '…' : v);
      const link = (v: unknown): unknown => (typeof v === 'string' && v.length > 2000 ? undefined : v);
      const payload = {
        ref, venueId, title: cut(c['title'], 120), description: cut(c['description'], 1500), startsAt, endsAt,
        kind: c['kind'], isFree: c['free'] === true, imageUrl: link(c['imageUrl']), ticketUrl: link(c['ticketUrl']), tags: c['tags'],
        source: sourceName ?? c['source'],
      };
      const r = await bridge.create(payload);
      // Evento que já existe (reenviado pelo Hunter): atualiza os dados, como a imagem que faltou.
      if (r.ok && !r.created) await bridge.update(ref, payload);
      if (r.ok) await done('PUBLISHED', ref);
      else if (r.refusal === 'DISABLED') { report.stoppedDisabled = true; break; }
      else if (r.refusal === 'DUPLICATE') await done('REJECTED');
      else await done('REVIEW', undefined, r.refusal === 'OWNED' ? 'o local tem responsável no AskouT (só ele publica)' : r.refusal === 'CLAIM_PENDING' ? 'o local tem pedido de responsável pendente' : 'a gestão não conseguiu confirmar o local');
    } catch (e) {
      // Dado recusado pela validação (evento já terminou, endereço inválido...): volta para revisão humana. Falha de rede: tenta de novo na próxima.
      if (e instanceof DomainError) await done('REVIEW', undefined, `dado recusado: ${Object.entries(e.details ?? {}).map(([f, m]) => `${f} (${m})`).join('; ') || e.message}`.slice(0, 160)).catch(() => undefined);
    }
  }
  return report;
}
