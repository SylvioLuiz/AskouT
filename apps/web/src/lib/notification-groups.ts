import type { NotificationItem } from './types.ts';
import { t } from './i18n/index.ts';

/**
 * Avisos parecidos viram uma linha só, como no Instagram ("ana, bia e mais 3 pessoas curtiram seu post").
 * Parecido = mesmo tipo, mesmo destino (o mesmo post, evento, conversa...) e a mesma frase depois do nome de quem fez.
 * Novos seguidores se juntam todos, mesmo cada um apontando para o próprio perfil.
 * "Fulano ligou o NOW" só se junta com quem esteve com o NOW ligado ao mesmo tempo (os períodos se cruzam, nem que
 * seja um pouco); quem ligou em outro horário fica numa linha separada, e aviso antigo sem período fica sozinho.
 * Tocar na linha abre a lista com cada aviso, para abrir um por um.
 */
export interface NotificationGroup {
  key: string;
  /** Do mais novo para o mais antigo. Com um aviso só, a linha é mostrada como sempre. */
  items: NotificationItem[];
}

/** Tipos que nunca se juntam: a marcação tem Aceitar/Recusar no próprio aviso e o pedido abre outra aba. */
const NEVER_GROUP = new Set<string>(['POST_TAG', 'FOLLOW_REQUEST']);

/** O que vem depois do nome de quem causou o aviso ("curtiu seu post"), ou nulo quando o título não começa pelo nome. */
function restAfterActor(item: NotificationItem, text: string = item.title): string | null {
  const name = item.actor?.username;
  if (!name || !text.startsWith(name + ' ')) return null;
  const rest = text.slice(name.length).trim();
  return rest.length > 0 ? rest : null;
}

export function groupKey(item: NotificationItem): string | null {
  if (NEVER_GROUP.has(item.type)) return null;
  if (item.type === 'FOLLOW_NEW') return 'FOLLOW_NEW';
  const rest = restAfterActor(item);
  return rest !== null ? `${item.type}|${item.url}|${rest}` : `${item.type}|${item.url}|${item.actor ? item.title : ''}`;
}

/** Aviso "fulano ligou o NOW" (para os amigos ou para quem perguntou se estava livre). */
export function isNowOn(item: NotificationItem): boolean {
  return item.type === 'FLASH_INVITE' && (item.nowPeriod != null || restAfterActor(item) === 'ligou o NOW');
}

/** Período do NOW em milissegundos, ou nulo quando o aviso não traz (antigo) ou traz algo que não dá para ler. */
function nowPeriodMs(item: NotificationItem): { from: number; until: number } | null {
  if (!item.nowPeriod) return null;
  const from = Date.parse(item.nowPeriod.from);
  const until = Date.parse(item.nowPeriod.until);
  return Number.isFinite(from) && Number.isFinite(until) ? { from, until } : null;
}

/** Os dois estiveram com o NOW ligado ao mesmo tempo, nem que por um instante. */
function nowOverlaps(a: NotificationItem, b: NotificationItem): boolean {
  const pa = nowPeriodMs(a);
  const pb = nowPeriodMs(b);
  return pa !== null && pb !== null && pa.from <= pb.until && pb.from <= pa.until;
}

/** Junta os avisos parecidos; cada grupo fica no lugar do seu aviso mais novo (a lista já vem do mais novo para o mais antigo). */
export function groupNotifications(items: readonly NotificationItem[]): NotificationGroup[] {
  const groups: NotificationGroup[] = [];
  const byKey = new Map<string, NotificationGroup>();
  /** "Ligou o NOW": pode haver vários grupos com a mesma chave, um para cada período que se cruza. */
  const nowGroups = new Map<string, NotificationGroup[]>();
  for (const item of items) {
    const key = groupKey(item);
    if (key !== null && isNowOn(item)) {
      const list = nowGroups.get(key) ?? [];
      const match = list.find((g) => g.items.some((other) => nowOverlaps(item, other)));
      if (match) {
        match.items.push(item);
        continue;
      }
      const group: NotificationGroup = { key: list.length === 0 ? key : `${key}#${item.id}`, items: [item] };
      groups.push(group);
      list.push(group);
      nowGroups.set(key, list);
      continue;
    }
    const existing = key !== null ? byKey.get(key) : undefined;
    if (existing) {
      existing.items.push(item);
      continue;
    }
    const group: NotificationGroup = { key: key ?? `one:${item.id}`, items: [item] };
    groups.push(group);
    if (key !== null) byKey.set(key, group);
  }
  return groups;
}

const IRREGULAR: Record<string, string> = { vai: 'vão', está: 'estão', é: 'são', tem: 'têm', vem: 'vêm', quer: 'querem', fez: 'fizeram', pôs: 'puseram' };

/** Passa o verbo do começo da frase para o plural ("curtiu seu post" → "curtiram seu post"). Nulo quando não sabe. */
export function pluralizeVerbPhrase(rest: string): string | null {
  const match = /^(\S+)(.*)$/s.exec(rest);
  if (!match) return null;
  const verb = match[1] as string;
  const tail = match[2] ?? '';
  const lower = verb.toLocaleLowerCase('pt-BR');
  let plural: string | null = IRREGULAR[lower] ?? null;
  if (!plural) {
    if (/ou$/.test(lower)) plural = lower.slice(0, -2) + 'aram';
    else if (/eu$/.test(lower)) plural = lower.slice(0, -2) + 'eram';
    else if (/iu$/.test(lower)) plural = lower.slice(0, -2) + 'iram';
  }
  return plural ? plural + tail : null;
}

/** Pessoas diferentes do grupo, da mais recente para a mais antiga. */
export function groupActors(group: NotificationGroup): NonNullable<NotificationItem['actor']>[] {
  const seen = new Set<string>();
  const actors: NonNullable<NotificationItem['actor']>[] = [];
  for (const item of group.items) {
    if (item.actor && !seen.has(item.actor.userId)) {
      seen.add(item.actor.userId);
      actors.push(item.actor);
    }
  }
  return actors;
}

/** "ana, bia e mais 3 pessoas curtiram ..." ou nulo quando não dá para juntar os nomes na frase. */
function joinedPhrase(group: NotificationGroup, text: (item: NotificationItem) => string): string | null {
  const latest = group.items[0] as NotificationItem;
  const actors = groupActors(group);
  if (actors.length < 2) return null;
  const rest = restAfterActor(latest, text(latest));
  const verb = rest !== null ? pluralizeVerbPhrase(rest) : null;
  if (verb === null) return null;
  const [a, b] = actors as [NonNullable<NotificationItem['actor']>, NonNullable<NotificationItem['actor']>];
  const others = actors.length - 2;
  const names =
    others === 0
      ? t('{a} e {b}', { a: a.username, b: b.username })
      : others === 1
        ? t('{a}, {b} e mais 1 pessoa', { a: a.username, b: b.username })
        : t('{a}, {b} e mais {n} pessoas', { a: a.username, b: b.username, n: others });
  return `${names} ${verb}`;
}

/**
 * Título e texto da linha do grupo. Com duas pessoas ou mais, junta os nomes na frase que começa pelo nome
 * (no título, como "ana curtiu seu post", ou no texto, como "ana vai ao encontro"); senão fica o aviso mais novo.
 */
export function groupText(group: NotificationGroup): { title: string; body: string } {
  const latest = group.items[0] as NotificationItem;
  const title = joinedPhrase(group, (i) => i.title);
  if (title !== null) return { title, body: latest.body };
  const body = joinedPhrase(group, (i) => i.body);
  return { title: latest.title, body: body ?? latest.body };
}
