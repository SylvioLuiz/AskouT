// Contas das conversas que não dependem de tela: horários, rótulos e junção de mensagens.
import { formatDistance } from './flash.ts';
import { formatVoiceTime } from './voice.ts';
import type { ChatMemberRead, ChatMessage, ConversationItem, SuggestionCard, SuggestionItem } from './types.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';
import { dailySession, isDailyEvent } from './daily-session.ts';

const clock = new Intl.DateTimeFormat(intlLocale(), { hour: '2-digit', minute: '2-digit', hour12: false });
const dayMonth = new Intl.DateTimeFormat(intlLocale(), { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const weekday = new Intl.DateTimeFormat(intlLocale(), { weekday: 'long' });

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DAY = 86_400_000;
/** Dias de calendário entre `date` e `now` (positivo = no passado), no fuso do aparelho. */
const dayDiff = (date: Date, now: Date) => Math.round((startOfDay(now) - startOfDay(date)) / DAY);

export function formatClock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : clock.format(d);
}

/** "Hoje", "Ontem", "segunda-feira" (últimos dias) ou "13 de out.". */
export function dayLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diff = dayDiff(d, now);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  if (diff > 1 && diff < 7) return weekday.format(d);
  return dayMonth.format(d);
}

/** Para a lista de conversas: hora se foi hoje, senão o dia. */
export function listTimeLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dayDiff(d, now) === 0 ? clock.format(d) : dayLabel(iso, now);
}

/** Quando o evento acontece, em palavras, sem fingir horário que não existe. */
/**
 * Evento que acontece todo dia no mesmo horário entre duas datas (exposição, mostra): a sessão que vale agora (a de hoje
 * ou a próxima). Nulo para evento comum ou quando a última sessão já passou.
 */
function dailyParts(startsAt: string | null, endsAt: string | null, now: Date): { startsAt: string; endsAt: string } | null {
  if (startsAt === null || endsAt === null) return null;
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || !isDailyEvent(start, end)) return null;
  if (end.getTime() <= now.getTime()) return null;
  const session = dailySession(start, end, now);
  return { startsAt: session.startsAt.toISOString(), endsAt: session.endsAt.toISOString() };
}

export function formatWhen(startsAt: string | null, endsAt: string | null, now: Date): string {
  if (startsAt === null) return t('Horário não informado');
  const daily = dailyParts(startsAt, endsAt, now);
  if (daily) return formatWhen(daily.startsAt, daily.endsAt, now);
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return t('Horário não informado');
  const end = endsAt === null ? undefined : new Date(endsAt);
  const hasEnd = end !== undefined && !Number.isNaN(end.getTime());
  // O fim só leva a data quando cai em outro dia que o início (ou, em andamento, que hoje): eventos podem passar de 24 h.
  const sameDay = (a: Date, b: Date) => dayDiff(a, b) === 0;
  // O fim só leva o dia quando passa de amanhã ("amanhã" não aparece: "Hoje às 22:00 até 02:00").
  const farEnd = (e: Date, reference: Date) => !sameDay(e, reference) && -dayDiff(e, now) > 1;
  // Já terminou (ou, sem horário de fim, começou há mais de 24 h): não é mais "acontecendo agora".
  if ((hasEnd && end.getTime() <= now.getTime()) || (!hasEnd && now.getTime() - start.getTime() > 86_400_000)) return t('Aconteceu em {day}', { day: (start.getFullYear() === now.getFullYear() ? dayMonth : dayMonthYear).format(start) });
  const reference = start.getTime() <= now.getTime() ? now : start;
  // Em andamento: só "Até 02:00" (sem "acontecendo", a etiqueta Rolando agora já diz).
  if (start.getTime() <= now.getTime()) {
    if (!hasEnd) return t('Agora');
    return farEnd(end, reference) ? t('Até {day} às {time}', { day: dayMonth.format(end), time: clock.format(end) }) : t('Até {time}', { time: clock.format(end) });
  }
  const until = hasEnd ? (farEnd(end, reference) ? t(' até {day} às {time}', { day: dayMonth.format(end), time: clock.format(end) }) : t(' até {time}', { time: clock.format(end) })) : '';
  const diff = -dayDiff(start, now);
  const day = diff === 0 ? t('Hoje') : diff === 1 ? t('Amanhã') : dayLabel(startsAt, now);
  return t('{day} às {time}{until}', { day, time: clock.format(start), until });
}

/** Hora curta: "12h" quando é redonda, "13:30" quando não é. */
export function shortClock(d: Date): string {
  return d.getMinutes() === 0 ? `${d.getHours()}h` : clock.format(d);
}

/** "5 de Dez" (mês com inicial maiúscula, sem ponto). */
function dayMonthCap(d: Date): string {
  return dayMonth.format(d).replace(/\./g, '').replace(/(?<![\p{L}])(?!de(?![\p{L}]))\p{L}/gu, (c) => c.toUpperCase());
}

/**
 * Data e horário do card do evento em duas linhas: `day` ("Amanhã", "Hoje, 3 de Dez" ou "5 de Dez") e `time` ("12h às 16h",
 * "13:30 às 17:30"). Quando o evento já passou ou está em andamento, a primeira linha traz o aviso e a segunda o que sobra.
 */
export function formatWhenCard(startsAt: string | null, endsAt: string | null, now: Date): { day: string; time: string } {
  const daily = dailyParts(startsAt, endsAt, now);
  if (daily) return formatWhenCard(daily.startsAt, daily.endsAt, now);
  const text = formatWhen(startsAt, endsAt, now);
  if (startsAt === null) return { day: text, time: '' };
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return { day: text, time: '' };
  const end = endsAt === null ? undefined : new Date(endsAt);
  const hasEnd = end !== undefined && !Number.isNaN(end.getTime());
  if ((hasEnd && end.getTime() <= now.getTime()) || (!hasEnd && now.getTime() - start.getTime() > 86_400_000)) return { day: text, time: '' };
  if (start.getTime() <= now.getTime()) return { day: t('Agora'), time: hasEnd ? t('até {time}', { time: shortClock(end) }) : '' };
  const diff = -dayDiff(start, now);
  const date = dayMonthCap(start);
  const day = diff === 0 ? `${t('Hoje')}, ${date}` : diff === 1 ? t('Amanhã') : date;
  if (!hasEnd) return { day, time: shortClock(start) };
  const span = Math.abs(dayDiff(end, start));
  return { day, time: span > 1 ? t('{a} até {day}', { a: shortClock(start), day: dayMonthCap(end) }) : t('{a} às {b}', { a: shortClock(start), b: shortClock(end) }) };
}

/** "a 1,2 km de você · 800 m de Bia" */
export function formatDistances(item: Pick<SuggestionItem, 'distanceFromMeM' | 'distanceFromThemM'>, otherName: string): string {
  return t('a {me} de você · {them} de {otherName}', { me: formatDistance(item.distanceFromMeM), them: formatDistance(item.distanceFromThemM), otherName });
}

export function sourceLabel(source: SuggestionCard['source']): string {
  return source === 'EVENT' ? t('Evento no AskouT') : source === 'PLACE' ? t('Local no AskouT') : source === 'GOOGLE' ? t('Local do Google') : t('Local do OpenStreetMap');
}

/** 4.62 -> "4,6" */
export function formatRating(rating: number): string {
  return rating.toFixed(1).replace('.', ',');
}

/** "Nota 4,6 de 5, 321 avaliações no Google" */
export function ratingLabel(rating: number, count: number | null): string {
  const base = t('Nota {rating} de 5', { rating: formatRating(rating) });
  return count === null ? t('{base} no Google', { base }) : count === 1 ? t('{base}, 1 avaliação no Google', { base }) : t('{base}, {count} avaliações no Google', { base, count });
}

/** Percentual de estrelas cheias (0–100), arredondado para meia estrela. */
export function starPercent(rating: number): number {
  const clamped = Math.min(5, Math.max(0, rating));
  return (Math.round(clamped * 2) / 10) * 100;
}

/** O cartão que vai na mensagem: só os campos que o servidor aceita. */
export function toCard(item: SuggestionItem): SuggestionCard {
  return {
    source: item.source,
    title: item.title,
    venueName: item.venueName,
    lat: item.lat,
    lng: item.lng,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    sample: item.sample,
    externalId: item.key,
  };
}

/** Junta páginas de mensagens sem repetir, em ordem cronológica. */
export function mergeMessages(...lists: readonly (readonly ChatMessage[])[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const list of lists) for (const m of list) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
}

/**
 * Como `mergeMessages`, mas devolve a MESMA lista (e os mesmos objetos) quando nada mudou: a conversa atualiza sozinha a cada
 * poucos segundos e não deve redesenhar todas as bolhas à toa.
 */
export function mergeStableMessages(current: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const merged = mergeMessages(current, incoming);
  const before = new Map(current.map((m) => [m.id, m]));
  let same = merged.length === current.length;
  const stable = merged.map((m, i) => {
    const old = before.get(m.id);
    const equal = old !== undefined && (old === m || JSON.stringify(old) === JSON.stringify(m));
    if (!equal || current[i] !== old) same = false;
    return equal ? old : m;
  });
  return same ? (current as ChatMessage[]) : stable;
}

/** Resumo para a lista de conversas. */
export function previewOf(m: ChatMessage | null): string {
  if (!m) return t('Nenhuma mensagem ainda');
  const prefix = m.mine ? t('Você: ') : '';
  const who = m.senderName && !m.mine ? `${m.senderName}: ` : prefix;
  if (m.deleted) return `${who}${t('Mensagem apagada')}`;
  if (m.kind === 'IMAGE') return `${who}${t('Foto')}`;
  if (m.kind === 'VIDEO') return `${who}${t('Vídeo')}`;
  if (m.kind === 'FILE') return `${who}📎 ${m.body}`;
  if (m.kind === 'SUGGESTION' && m.suggestion) return `${prefix}${t('Sugeriu {venueName}', { venueName: m.suggestion.venueName })}`;
  if (m.kind === 'AUDIO') return `${m.senderName && !m.mine ? `${m.senderName}: ` : prefix}${t('Mensagem de voz')}${m.audio ? ` (${formatVoiceTime(m.audio.durationMs)})` : ''}`;
  if (m.kind === 'MEETUP') return `${prefix}${m.body}`;
  if (m.kind === 'EVENT') return `${m.senderName && !m.mine ? `${m.senderName}: ` : prefix}${t('Compartilhou {title}', { title: m.event?.title ?? t('um evento') })}`;
  if (m.senderName && !m.mine) return `${m.senderName}: ${m.body.replace(/\s+/g, ' ')}`;
  return `${prefix}${m.body.replace(/\s+/g, ' ')}`;
}

/** Trecho da mensagem para a barra "Respondendo a…". */
export function replyPreview(m: ChatMessage): string {
  if (m.deleted) return t('Mensagem apagada');
  if (m.kind === 'AUDIO') return t('Mensagem de voz');
  if (m.kind === 'IMAGE') return t('Foto');
  if (m.kind === 'VIDEO') return t('Vídeo');
  if (m.kind === 'FILE') return `📎 ${m.body}`;
  if (m.kind === 'EVENT') return t('Evento: {title}', { title: m.event?.title ?? t('compartilhado') });
  if (m.kind === 'SUGGESTION' && m.suggestion) return t('Sugestão: {venueName}', { venueName: m.suggestion.venueName });
  return Array.from(m.body.replace(/\s+/g, ' ')).slice(0, 100).join('');
}

/** Sem acento e em minúsculas, para a busca não depender de como a pessoa digita. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Nome mostrado na lista: a pessoa (1 a 1) ou o nome do grupo. */
export function conversationTitle(c: Pick<ConversationItem, 'other' | 'name'>): string {
  return c.other ? c.other.displayName : (c.name ?? 'Grupo');
}

/** Busca na lista de conversas: nome, @usuário e a última mensagem. Sem texto, devolve tudo na mesma ordem. */
export function filterConversations(items: readonly ConversationItem[], query: string): ConversationItem[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...items];
  return items.filter((c) => {
    const haystack = fold(`${conversationTitle(c)} ${c.other?.username ?? ''} ${c.lastMessage && !c.lastMessage.deleted ? previewOf(c.lastMessage) : ''}`);
    return terms.every((t) => haystack.includes(t));
  });
}

/** Abas da lista de conversas. Conversa com a página de um local conta como individual. */
export type ConversationTab = 'all' | 'direct' | 'group';

export function inConversationTab(c: ConversationItem, tab: ConversationTab): boolean {
  if (tab === 'all') return true;
  return tab === 'group' ? c.type === 'GROUP' : c.type !== 'GROUP';
}

/** Quantas conversas não silenciadas têm mensagem não lida na aba (o número ao lado do nome da aba). */
export function unreadInTab(items: readonly ConversationItem[], tab: ConversationTab): number {
  return items.filter((c) => c.unread > 0 && !c.muted && inConversationTab(c, tab)).length;
}

/** Avisa o resto do app (a bolinha da aba Conversas) que as não lidas podem ter mudado. */
export const CHATS_CHANGED_EVENT = 'askout:chats-changed';
export function announceChatsChanged(): void {
  window.dispatchEvent(new Event(CHATS_CHANGED_EVENT));
}

/** Tipos que a pessoa pode apagar para todos (só as próprias mensagens). */
export const DELETABLE_KINDS: readonly ChatMessage['kind'][] = ['TEXT', 'AUDIO', 'IMAGE', 'VIDEO', 'FILE', 'EVENT'];

/** Mensagens sem opções: avisos do sistema e as já apagadas. */
export function selectable(m: ChatMessage): boolean {
  return m.kind !== 'SYSTEM' && !m.deleted;
}

/** Dá para apagar todas as escolhidas? Só se forem todas suas e de tipo apagável. */
export function allDeletable(messages: readonly ChatMessage[]): boolean {
  return messages.length > 0 && messages.every((m) => m.mine && !m.deleted && DELETABLE_KINDS.includes(m.kind));
}

/**
 * Texto para copiar: uma mensagem sai pura; várias saem como "[hh:mm] Nome: texto", na ordem da conversa (como no
 * WhatsApp Web). `otherName`: nome da outra pessoa na conversa 1 a 1 (lá as mensagens não trazem o nome).
 * Texto, link e o nome de um arquivo entram; foto, áudio e cartões ficam de fora.
 */
export function copyText(messages: readonly ChatMessage[], otherName?: string): string {
  const texts = messages.filter((m) => (m.kind === 'TEXT' || m.kind === 'FILE') && !m.deleted && m.body.trim() !== '');
  if (texts.length === 0) return '';
  const first = texts[0];
  if (messages.length === 1 && first) return first.body;
  return texts.map((m) => `[${formatClock(m.createdAt)}] ${m.mine ? t('Você') : (m.senderName ?? otherName ?? t('Contato'))}: ${m.kind === 'FILE' ? `📎 ${m.body}` : m.body}`).join('\n');
}

// ---------- Layout no estilo das DMs ----------

/** Mensagens da mesma pessoa com até este intervalo ficam no mesmo bloco de balões. */
export const RUN_GAP_MS = 5 * 60_000;
/** Passado esse tempo sem mensagens, a hora volta a aparecer no meio da conversa. */
export const TIME_BREAK_MS = 60 * 60_000;
/** Fotos seguidas da mesma pessoa com até este intervalo viram uma grade. */
export const ALBUM_GAP_MS = 2 * 60_000;

const ms = (iso: string) => new Date(iso).getTime();

/** As duas mensagens ficam no mesmo bloco: mesma pessoa, perto no tempo e no mesmo dia. */
function sameRun(a: ChatMessage, b: ChatMessage): boolean {
  return a.kind !== 'SYSTEM' && b.kind !== 'SYSTEM' && a.senderId === b.senderId && ms(b.createdAt) - ms(a.createdAt) <= RUN_GAP_MS && dayDiff(new Date(a.createdAt), new Date(b.createdAt)) === 0;
}

export type RunPosition = 'single' | 'first' | 'middle' | 'last';

/** Onde cada mensagem cai no seu bloco: os cantos dos balões e a foto da pessoa dependem disso. */
export function runPositions(messages: readonly ChatMessage[]): RunPosition[] {
  return messages.map((m, i) => {
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const joinsPrev = prev !== undefined && sameRun(prev, m) && !timeBreak(prev, m);
    const joinsNext = next !== undefined && sameRun(m, next) && !timeBreak(m, next);
    return joinsPrev ? (joinsNext ? 'middle' : 'last') : joinsNext ? 'first' : 'single';
  });
}

/** A hora aparece no meio da conversa quando muda o dia ou passa mais de uma hora sem mensagens. */
export function timeBreak(prev: ChatMessage | undefined, m: ChatMessage): boolean {
  if (!prev) return true;
  return dayDiff(new Date(prev.createdAt), new Date(m.createdAt)) !== 0 || ms(m.createdAt) - ms(prev.createdAt) > TIME_BREAK_MS;
}

/** "Hoje 14:32", "Ontem 09:10", "segunda-feira 20:00", "13 de out. 10:00". */
export function breakLabel(iso: string, now: Date): string {
  const day = dayLabel(iso, now);
  const time = formatClock(iso);
  return day && time ? `${day} ${time}` : day;
}

/** Foto que pode entrar numa grade com as vizinhas: sem resposta, sem reação e não apagada. */
function albumable(m: ChatMessage): boolean {
  return m.kind === 'IMAGE' && !m.deleted && !m.replyTo && m.reactions.length === 0;
}

/** Junta fotos seguidas da mesma pessoa (enviadas juntas) em grupos; o resto fica sozinho, na mesma ordem. */
export function groupAlbums(messages: readonly ChatMessage[]): ChatMessage[][] {
  const out: ChatMessage[][] = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    const tail = last?.[last.length - 1];
    if (last && tail && albumable(tail) && albumable(m) && tail.senderId === m.senderId && ms(m.createdAt) - ms(tail.createdAt) <= ALBUM_GAP_MS && !timeBreak(tail, m)) last.push(m);
    else out.push([m]);
  }
  return out;
}

/**
 * "Visto" embaixo da sua última mensagem, se ela for a última da conversa e alguém já leu.
 * Na 1 a 1 é só "Visto"; no grupo, "Visto por Bia e Caio" ou "Visto por todos".
 */
export function seenLabel(messages: readonly ChatMessage[], members: readonly ChatMemberRead[], isGroup: boolean): string | null {
  const last = [...messages].reverse().find((m) => m.kind !== 'SYSTEM');
  if (!last || !last.mine || last.deleted) return null;
  const at = ms(last.createdAt);
  const readers = members.filter((r) => r.readAt !== null && ms(r.readAt) >= at);
  if (readers.length === 0) return null;
  if (!isGroup) return t('Visto');
  if (readers.length === members.length && members.length > 1) return t('Visto por todos');
  const names = readers.map((r) => r.profile.displayName.split(' ')[0] ?? r.profile.displayName);
  if (names.length === 1) return t('Visto por {name}', { name: names[0] ?? '' });
  if (names.length <= 3) return t('Visto por {names} e {last}', { names: names.slice(0, -1).join(', '), last: names[names.length - 1] ?? '' });
  return t('Visto por {names} e mais {count}', { names: names.slice(0, 2).join(', '), count: names.length - 2 });
}

/** Toque duplo: dois toques no mesmo lugar em até 300 ms. */
export const DOUBLE_TAP_MS = 300;
/** Segurar o balão por esse tempo abre as reações/opções (e não abre a foto em tela cheia). */
export const LONG_PRESS_MS = 450;
export function isDoubleTap(previous: { at: number; x: number; y: number } | undefined, current: { at: number; x: number; y: number }): boolean {
  return previous !== undefined && current.at - previous.at <= DOUBLE_TAP_MS && Math.hypot(current.x - previous.x, current.y - previous.y) <= 24;
}

/**
 * Primeira mensagem de outra pessoa depois de `readAt` (até onde você tinha lido antes de abrir): a divisória
 * "Mensagens novas" vai antes dela. Sem nada novo, `undefined`. `readAt` nulo (nunca abriu): a primeira dos outros.
 */
export function firstUnreadId(messages: readonly Pick<ChatMessage, 'id' | 'mine' | 'kind' | 'createdAt'>[], readAt: string | null | undefined): string | undefined {
  if (readAt === undefined) return undefined;
  return messages.find((m) => !m.mine && m.kind !== 'SYSTEM' && (readAt === null || m.createdAt > readAt))?.id;
}

/** Etiqueta do dia que aparece flutuando no topo enquanto você rola a conversa: "Hoje", "Ontem", "sáb., 21 de nov.". */
export function dayPillLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  const diff = dayDiff(date, now);
  if (diff === 0) return t('Hoje');
  if (diff === 1) return t('Ontem');
  return date.toLocaleDateString(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short', ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
