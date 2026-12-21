import { openFlashAlbum } from './album-service.ts';
import { conflict, forbidden, notFound, validationError } from './errors.ts';
import { DEFAULT_TIME_ZONE } from './availability-service.ts';
import type { CoreDeps, RouteResult } from './ports.ts';
import { distanceMeters, midpoint } from './geo.ts';
import { ArrivalTracker, estimateArrival, formatArrivalDistance, type ArrivalEstimate } from './arrival.ts';
import type { FlashHiddenRecord, FlashInviteRecord, FlashListRecord, FlashPositionRecord, FlashSessionRecord, PublicProfile } from './types.ts';
import { toPublicProfile } from './types.ts';
import type { SuggestionCard } from './types.ts';
import { parseSuggestion } from './conversation-service.ts';
import { decay, directCloseness } from './recommendation-service.ts';

/** Ordem da lista "Livres agora": quem está mais perto ou com quem você mais interage. */
export type AvailableOrder = 'near' | 'interaction';
/** Quanto tempo de conversas, curtidas e comentários conta para "mais interação". */
export const NOW_INTERACTION_DAYS = 90;
/** Arredonda a posição para ~1 km: o bastante para ordenar, sem guardar onde a pessoa está. */
export function roundArea(value: number): number {
  return Math.round(value * 100) / 100;
}

export const FLASH_HOURS: readonly number[] = [1, 2, 3];
/** Duração livre em minutos (de 5 em 5), de 5 min até 3 h. */
export const FLASH_MIN_MINUTES = 5;
export const FLASH_MAX_MINUTES = 180;
export const FLASH_NOTE_MAX = 60;
/** Mensagem de sistema que abre o encontro Flash na conversa; o app mostra nela o botão de sugerir lugar. */
export const FLASH_MATCH_MESSAGE = 'NOW combinado! Vocês dois estão disponíveis agora.';
export const INVITE_TTL_MINUTES = 15;
/**
 * Encontro aceito vale isto a partir do aceite (ou até alguém encerrar), mesmo que o NOW de um dos dois acabe antes:
 * a localização e a chegada continuam até o encontro acabar.
 */
export const MATCH_TTL_MINUTES = 180;
/** Hora do encontro: até quantas horas à frente dá para marcar. */
export const MEET_AT_MAX_AHEAD_MINUTES = 6 * 60;
/** Depois da hora marcada, o encontro dura pelo menos isto (estica se precisar). */
export const MEET_AT_GRACE_MINUTES = 90;
/** Quanto dá para estender o NOW de uma vez. O total que falta nunca passa de FLASH_MAX_MINUTES. */
export const FLASH_EXTEND_MINUTES: readonly number[] = [30, 60];
/** Depois disso a última posição conhecida é tratada como "sem sinal". */
export const POSITION_STALE_SECONDS = 120;
/** "Perguntar se está livre": no máximo um pedido por amigo a cada 3 h, até 20 amigos de uma vez. */
export const ASK_COOLDOWN_HOURS = 3;
export const ASK_MAX_USERS = 20;
/**
 * Aviso "fulano ligou o NOW" para os amigos: sai só se a pessoa não tinha ligado o NOW nas últimas 2 h, para quem
 * liga e desliga várias vezes não encher o celular dos amigos.
 */
export const FRIENDS_ON_COOLDOWN_HOURS = 2;
/** Quantos avisos aos amigos saem ao mesmo tempo. */
const FRIENDS_ON_BATCH = 20;

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/** Listas de transmissão do NOW: limites por pessoa e por lista. */
export const FLASH_LISTS_MAX = 20;
export const FLASH_LIST_MEMBERS_MAX = 200;
export const FLASH_LIST_NAME_MAX = 40;
/** Mensagem do aviso para a lista. */
export const FLASH_LIST_MESSAGE_MAX = 140;
/** Intervalo mínimo entre dois avisos para a mesma lista. */
export const FLASH_LIST_COOLDOWN_MINUTES = 30;

export interface FlashListView {
  id: string;
  name: string;
  /** Só amigos atuais: quem deixou de ser amigo some da lista na resposta (e não recebe aviso). */
  members: PublicProfile[];
  lastSentAt: string | null;
  /** Até quando não dá para mandar outro aviso para a lista (null: já pode). */
  cooldownUntil: string | null;
}

export interface FlashStatusView {
  active: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  note: string | null;
}

export interface FlashVisibilityView {
  /** Eu não vejo o Flash dela. */
  hideTheirs: boolean;
  /** Ela não vê o meu Flash. */
  hideMine: boolean;
}

/** Quem `userId` não enxerga no Flash: quem ele ocultou e quem o ocultou dele. */
function unseenBy(userId: string, rows: FlashHiddenRecord[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if (r.ownerId === userId && r.hideTheirs) out.push(r.otherId);
    if (r.otherId === userId && r.hideMine) out.push(r.ownerId);
  }
  return out;
}

export type InviteDirection = 'SENT' | 'RECEIVED' | 'MATCHED';

export interface AvailableFriendView {
  profile: PublicProfile;
  note: string | null;
  expiresAt: string;
  /** Convite aberto entre você e essa pessoa, se houver. Nunca traz localização. */
  invite: { id: string; direction: InviteDirection } | null;
  /** Distância e tempo aproximados até a pessoa (das regiões de ~1 km de cada um). Nulo se algum dos dois ligou sem localização. */
  approx: ApproxTrip | null;
  /** Ponto aproximado para o mapa: a região de quando ligou, arredondada numa grade de ~3 km. Nulo sem localização. */
  point: { lat: number; lng: number } | null;
}

/** "~3 km · 15 min de carro": arredondado de propósito; nunca dá para achar a pessoa com isso. */
export interface ApproxTrip {
  /** Quilômetros inteiros; 0 quer dizer "menos de 1 km". */
  km: number;
  /** Minutos, de 5 em 5 (mínimo 5). */
  minutes: number;
  mode: 'walk' | 'car';
}

/** Precisão que quem escolheu "aproximada" mostra no encontro. */
export const APPROX_ACCURACY_M = 3000;
/** Grade da posição aproximada: 1/40 de grau, uns 2,8 km. */
const APPROX_GRID = 40;

/** Essa pessoa escolheu mostrar só a posição aproximada neste encontro? */
function approxFor(invite: FlashInviteRecord, userId: string): boolean {
  return invite.fromUserId === userId ? invite.fromApprox === true : invite.toApprox === true;
}

/** Essa pessoa liberou o outro a acompanhar a chegada dela nas notificações do celular? */
function arrivalFor(invite: FlashInviteRecord, userId: string): boolean {
  return invite.fromUserId === userId ? invite.fromArrival === true : invite.toArrival === true;
}

function withArrival(invite: FlashInviteRecord, userId: string, share: boolean): FlashInviteRecord {
  return invite.fromUserId === userId ? { ...invite, fromArrival: share } : { ...invite, toArrival: share };
}

/** Mais gente que isto não é encontro, é evento: o encontro do NOW em grupo vai até 8 pessoas. */
export const MEET_MAX_PEOPLE = 8;

/**
 * Encontro do NOW. Começa com um convite aceito (`root`, de duas pessoas) e pode ganhar mais gente: cada pessoa
 * chamada depois tem o seu convite para entrar (`meetId` = id do encontro); aceito, ela faz parte (`joins`). Sem
 * ninguém a mais, o encontro é exatamente o de duas pessoas de sempre.
 */
interface Meet {
  root: FlashInviteRecord;
  /** Quem entrou depois (convites para entrar já aceitos). */
  joins: FlashInviteRecord[];
  /** Convites para entrar ainda sem resposta (ou esperando a aprovação de quem já está). */
  pending: FlashInviteRecord[];
}

/** Quem está no encontro agora: os dois do começo (se não saíram) e quem entrou depois, nessa ordem. */
function meetMembers(meet: Meet): string[] {
  const out: string[] = [];
  if (!meet.root.fromLeft) out.push(meet.root.fromUserId);
  if (!meet.root.toLeft) out.push(meet.root.toUserId);
  for (const j of meet.joins) if (!out.includes(j.toUserId)) out.push(j.toUserId);
  return out;
}

/** O encontro já teve mais de duas pessoas (ou alguém do começo saiu): vale como encontro em grupo. */
function isGroupMeet(meet: Meet): boolean {
  return meet.joins.length > 0 || meet.root.fromLeft === true || meet.root.toLeft === true;
}

/** O convite que guarda as escolhas (precisão e chegada) de quem está no encontro: o do começo ou o de entrada. */
function rowOf(meet: Meet, userId: string): FlashInviteRecord | undefined {
  const { root } = meet;
  if ((root.fromUserId === userId && !root.fromLeft) || (root.toUserId === userId && !root.toLeft)) return root;
  return meet.joins.find((j) => j.toUserId === userId);
}

function meetApprox(meet: Meet, userId: string): boolean {
  const row = rowOf(meet, userId);
  return row ? approxFor(row, userId) : false;
}

/** O encontro com um dos convites (o do começo ou um de entrada) trocado pela versão recém-gravada. */
function withRow(meet: Meet, row: FlashInviteRecord): Meet {
  if (row.id === meet.root.id) return { ...meet, root: row };
  return { ...meet, joins: meet.joins.map((j) => (j.id === row.id ? row : j)) };
}

function meetArrival(meet: Meet, userId: string): boolean {
  const row = rowOf(meet, userId);
  return row ? arrivalFor(row, userId) : false;
}

/** Junta os nomes como se fala: "Bia", "Bia e Caio", "Bia, Caio e Ana". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

const arrivalTag = (inviteId: string, userId: string): string => `arrival:${inviteId}:${userId}`;
/** Aviso da própria chegada de quem mostra (só iPhone: o Android já tem o aviso fixo do serviço de localização). */
const ownArrivalTag = (inviteId: string, userId: string): string => `arrival-own:${inviteId}:${userId}`;

/** Encaixa numa grade de ~3 km quando a pessoa escolheu "aproximada". A posição exata nem chega a ser guardada. */
function fuzzIfApprox(position: FlashPositionRecord, approx: boolean): FlashPositionRecord {
  if (!approx) return position;
  return { ...position, lat: Math.round(position.lat * APPROX_GRID) / APPROX_GRID, lng: Math.round(position.lng * APPROX_GRID) / APPROX_GRID, accuracyM: Math.max(position.accuracyM ?? 0, APPROX_ACCURACY_M) };
}

/** Até 2 km a pé (5 km/h); acima, de carro na cidade (~25 km/h mais 5 min para sair e estacionar). */
export function approxTrip(meters: number): ApproxTrip {
  const km = meters / 1000;
  const walk = km <= 2;
  const raw = walk ? (km / 5) * 60 : (km / 25) * 60 + 5;
  return { km: km < 1 ? 0 : Math.round(km), minutes: Math.max(5, Math.round(raw / 5) * 5), mode: walk ? 'walk' : 'car' };
}

/** Algo que você já aceitou e bate com o horário de um convite do NOW recebido (para avisar antes de responder). */
export interface InviteConflict {
  /** NOW: encontro do NOW já aceito com outra pessoa. MEETUP: encontro de evento que você confirmou. */
  kind: 'NOW' | 'MEETUP';
  title: string | null;
  /** Com quem (quem organiza o encontro ou a outra pessoa do NOW); nulo se você mesmo organiza. */
  withName: string | null;
  startsAt: string;
  endsAt: string;
}

export interface InviteView {
  id: string;
  direction: InviteDirection;
  other: PublicProfile;
  /**
   * Encontro em grupo. No convite recebido para entrar num encontro: `id` é o encontro e `members`, quem já está lá
   * (sem você). Nos encontros (`MATCHED`): `id` é o encontro e `members`, todos os outros. Ausente no encontro de dois.
   */
  meet?: { id: string; members: PublicProfile[] };
  createdAt: string;
  expiresAt: string;
  /** Só nos convites recebidos: compromissos já aceitos no mesmo horário (lista vazia quando não há). */
  conflicts?: InviteConflict[];
  /** Lugar que quem convidou já sugeriu: entra na conversa como sugestão quando o convite é aceito. */
  place?: SuggestionCard;
}

/** Sem NOW ligado, o "agora" de um convite vale por estas horas para procurar choque de horário. */
const CONFLICT_WINDOW_FALLBACK_MS = 2 * 3_600_000;

export interface InvitesOverview {
  received: InviteView[];
  sent: InviteView[];
  matches: InviteView[];
}

export interface PositionView {
  lat: number;
  lng: number;
  accuracyM: number | null;
  updatedAt: string;
  stale: boolean;
}

export interface MatchView {
  inviteId: string;
  other: PublicProfile;
  expiresAt: string;
  /** Quando o convite foi aceito: o que veio antes na conversa (sugestões e aceites de encontros anteriores) não vale para este. */
  startedAt: string;
  /** Relógio do servidor, para o app calcular "há quanto tempo" sem depender do relógio do aparelho. */
  now: string;
  me: PositionView | null;
  them: PositionView | null;
  /** Conversa 1:1 dos dois (criada ao aceitar). Continua existindo depois que o Flash acaba. */
  conversationId: string;
  /** Lugar que um dos dois escolheu no mapa; nulo enquanto ninguém escolheu. */
  destination: { name: string; lat: number; lng: number; chosenByMe: boolean; chosenAt: string } | null;
  /** Você escolheu mostrar só a sua posição aproximada. */
  meApprox: boolean;
  /** A outra pessoa só mostra a posição aproximada (~1 km). */
  themApprox: boolean;
  /** Você liberou a outra pessoa a acompanhar a sua chegada nas notificações do celular. */
  meArrival: boolean;
  /** A outra pessoa liberou você a acompanhar a chegada dela. */
  themArrival: boolean;
  /**
   * Hora do encontro: um dos dois disse a hora em que consegue chegar. `confirmed`: o outro aceitou. Sem aceite, a hora
   * vale do mesmo jeito; o outro pode aceitar ou propor outra. Nula: ninguém marcou hora (o encontro é agora).
   */
  meetAt: { at: string; byMe: boolean; confirmed: boolean } | null;
  /**
   * Todos os outros do encontro, na ordem em que entraram (no encontro de dois, só `other`). `other` e `them` continuam
   * sendo o primeiro deles, para quem ainda lê o encontro como sendo de dois.
   */
  members: MeetMemberView[];
  /** Quem foi chamado e ainda não respondeu (ou ainda espera aprovação). */
  pending: MeetPendingView[];
  /** Você começou o encontro (é quem decide se pede aprovação para entrar). */
  startedByMe: boolean;
  /** Quem começou pediu que todos aprovem antes de alguém novo ser chamado. */
  requireApproval: boolean;
  /** Ainda cabe mais gente (até {@link MEET_MAX_PEOPLE}, contando quem foi chamado). */
  canInvite: boolean;
}

export interface MeetMemberView {
  profile: PublicProfile;
  position: PositionView | null;
  approx: boolean;
  arrival: boolean;
}

export interface MeetPendingView {
  /** O convite para entrar (é com ele que se aprova, recusa ou cancela). */
  inviteId: string;
  profile: PublicProfile;
  invitedByMe: boolean;
  invitedByName: string;
  expiresAt: string;
  /** Ainda espera a aprovação de quem já está no encontro (a pessoa chamada ainda não recebeu). */
  awaitingApproval: boolean;
  /** Você ainda precisa aprovar. */
  needsMyApproval: boolean;
}

/** Rota de cada um até o lugar escolhido. `line` nulo: sem trajeto (o app desenha uma linha reta). */
export interface RoutesView {
  mode: 'foot' | 'driving';
  me: { distanceM: number; durationS: number; line: [number, number][] | null } | null;
  them: { distanceM: number; durationS: number; line: [number, number][] | null } | null;
}

/** O lugar escolhido (ou sugerido pela busca) precisa ficar a no máximo isto do ponto médio (mais metade da distância entre os dois). */
export const DESTINATION_MAX_FROM_MID_M = 100_000;
export const DESTINATION_NAME_MAX = 120;

function sessionView(s: FlashSessionRecord | undefined): FlashStatusView {
  return s
    ? { active: true, startsAt: s.startsAt.toISOString(), expiresAt: s.expiresAt.toISOString(), note: s.note }
    : { active: false, startsAt: null, expiresAt: null, note: null };
}

function parseNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw validationError('Recado inválido', { note: 'Recado inválido' });
  const note = value.trim();
  if (note === '') return null;
  if (Array.from(note).length > FLASH_NOTE_MAX) {
    throw validationError(`Use no máximo ${FLASH_NOTE_MAX} caracteres`, { note: `Use no máximo ${FLASH_NOTE_MAX} caracteres` });
  }
  if (CONTROL_CHARS_RE.test(note)) throw validationError('Recado inválido', { note: 'Recado inválido' });
  return note;
}

/**
 * Posição que vem junto do convite ou do aceite (opcional): já fica no encontro, para a outra pessoa ver no mapa
 * assim que ele começa, sem esperar o próximo envio do celular. Inválida ou ausente: ignorada (o envio normal cobre).
 */
function optionalFix(input: { lat?: unknown; lng?: unknown; accuracyM?: unknown }): { lat: number; lng: number; accuracyM: number | null } | undefined {
  const { lat, lng, accuracyM } = input;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  const accuracy = typeof accuracyM === 'number' && Number.isFinite(accuracyM) && accuracyM >= 0 && accuracyM <= 100_000 ? accuracyM : null;
  return { lat, lng, accuracyM: accuracy };
}

function parseListName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name === '' || Array.from(name).length > FLASH_LIST_NAME_MAX || CONTROL_CHARS_RE.test(name)) {
    throw validationError('Dê um nome à lista', { name: `Use de 1 a ${FLASH_LIST_NAME_MAX} caracteres` });
  }
  return name;
}

function parseListMessage(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const problem = { message: `Use no máximo ${FLASH_LIST_MESSAGE_MAX} caracteres` };
  if (typeof value !== 'string') throw validationError('Mensagem inválida', problem);
  const message = value.trim();
  if (message === '') return null;
  if (Array.from(message).length > FLASH_LIST_MESSAGE_MAX || CONTROL_CHARS_RE.test(message)) throw validationError('Confira a mensagem', problem);
  return message;
}

function parseCoordinate(value: unknown, field: 'lat' | 'lng', limit: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -limit || value > limit) {
    throw validationError('Localização inválida', { [field]: 'Localização inválida' });
  }
  return value;
}

export class FlashService {
  private readonly deps: CoreDeps;
  /** Última atualização da chegada enviada por encontro e pessoa (só na memória). */
  private readonly arrivals = new ArrivalTracker();

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  /** Liga o Flash por 1, 2 ou 3 horas. Só um por vez; para mudar a duração é preciso desligar antes. */
  async turnOn(actorId: string, input: { hours?: unknown; minutes?: unknown; note?: unknown; lat?: unknown; lng?: unknown }): Promise<FlashStatusView> {
    const { flash, clock, ids } = this.deps;
    const problems: Record<string, string> = {};
    let minutes = 0;
    if (input.minutes !== undefined) {
      const m = input.minutes;
      if (typeof m !== 'number' || !Number.isInteger(m) || m % 5 !== 0 || m < FLASH_MIN_MINUTES || m > FLASH_MAX_MINUTES) problems.minutes = 'Escolha de 5 minutos a 3 horas, de 5 em 5 minutos';
      else minutes = m;
    } else {
      const hours = input.hours;
      if (typeof hours !== 'number' || !FLASH_HOURS.includes(hours)) problems.hours = 'Escolha 1, 2 ou 3 horas';
      else minutes = hours * 60;
    }
    let note: string | null = null;
    try {
      note = parseNote(input.note);
    } catch {
      problems.note = `Use no máximo ${FLASH_NOTE_MAX} caracteres, sem caracteres especiais`;
    }
    // Localização opcional: sem ela, a lista fica na ordem de interação.
    let area: { lat: number; lng: number } | null = null;
    if (input.lat !== undefined || input.lng !== undefined) {
      const { lat, lng } = input;
      if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) problems.location = 'Localização inválida';
      else area = { lat: roundArea(lat), lng: roundArea(lng) };
    }
    if (Object.keys(problems).length > 0) throw validationError('Confira os dados do NOW', problems);

    const now = clock.now();
    const previousStart = await flash.lastSessionStart(actorId);
    const session: FlashSessionRecord = {
      id: ids.next(),
      userId: actorId,
      startsAt: now,
      expiresAt: new Date(now.getTime() + minutes * 60_000),
      endedAt: null,
      note,
      area,
    };
    await flash.createSession(session, now);
    const askers = await this.notifyAskers(actorId, now, session.expiresAt);
    const recentlyOn = previousStart !== undefined && now.getTime() - previousStart.getTime() < FRIENDS_ON_COOLDOWN_HOURS * HOUR_MS;
    if (!recentlyOn) await this.notifyFriendsOn(actorId, askers, session.expiresAt);
    return sessionView(session);
  }

  /**
   * Avisa os amigos (os dois se seguem, sem bloqueio) que a pessoa ligou o NOW. Só quem consegue ver o NOW dela
   * recebe: fica de fora quem ela ocultou ("ela não vê o meu NOW") e quem ocultou o NOW dela. Quem perguntou
   * "está livre?" já recebeu o aviso próprio e não recebe outro.
   */
  private async notifyFriendsOn(actorId: string, skip: Set<string>, nowUntil: Date): Promise<void> {
    const { flash, follows, users, notifier } = this.deps;
    const rows = await flash.listHidden(actorId);
    const cannotSee = new Set([...rows.filter((r) => r.ownerId === actorId && r.hideMine).map((r) => r.otherId), ...rows.filter((r) => r.otherId === actorId && r.hideTheirs).map((r) => r.ownerId)]);
    const targets = (await follows.listFriendIds(actorId)).filter((id) => id !== actorId && !skip.has(id) && !cannotSee.has(id));
    if (targets.length === 0) return;
    const who = (await users.findProfilesByIds([actorId]))[0]?.username ?? 'Um amigo';
    for (let i = 0; i < targets.length; i += FRIENDS_ON_BATCH) {
      await Promise.all(
        targets.slice(i, i + FRIENDS_ON_BATCH).map((id) =>
          notifier.notify({ userId: id, type: 'FLASH_INVITE', title: `${who} ligou o NOW`, body: 'Tá livre agora. Bora sair?', url: '/now', dedupeKey: `flash-on:${actorId}`, actorId, nowUntil }),
        ),
      );
    }
  }

  /** Avisa quem perguntou "está livre?" nas últimas horas que a pessoa ligou o NOW, e limpa os pedidos. Devolve quem foi avisado. */
  private async notifyAskers(actorId: string, now: Date, nowUntil: Date): Promise<Set<string>> {
    const { flash, follows, users, notifier } = this.deps;
    const askers = await flash.listAskersOf(actorId, new Date(now.getTime() - ASK_COOLDOWN_HOURS * HOUR_MS));
    await flash.clearAsksFor(actorId);
    const notified = new Set<string>();
    if (askers.length === 0) return notified;
    const friends = new Set(await follows.listFriendIds(actorId));
    const unseen = new Set(unseenBy(actorId, await flash.listHidden(actorId)));
    const who = (await users.findProfilesByIds([actorId]))[0]?.username ?? 'Seu amigo';
    for (const askerId of askers) {
      if (!friends.has(askerId) || unseen.has(askerId)) continue;
      await notifier.notify({ userId: askerId, type: 'FLASH_INVITE', title: `${who} ligou o NOW`, body: 'Você perguntou se estava livre. Bora?', url: '/now', dedupeKey: `flash-ask-on:${actorId}`, actorId, nowUntil });
      notified.add(askerId);
    }
    return notified;
  }

  /**
   * "Perguntar se está livre": manda para cada amigo escolhido um aviso que abre o NOW dele. Só amigos; quem já está
   * com o NOW ligado, quem não se vê no NOW ou quem já recebeu um pedido seu nas últimas 3 h é pulado.
   */
  async ask(actorId: string, input: { userIds?: unknown }): Promise<{ asked: string[]; skipped: string[] }> {
    const { flash, follows, users, clock, notifier } = this.deps;
    const raw = input.userIds;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > ASK_MAX_USERS || raw.some((id) => typeof id !== 'string')) {
      throw validationError('Escolha os amigos', { userIds: `Escolha de 1 a ${ASK_MAX_USERS} amigos` });
    }
    const targets = [...new Set(raw as string[])].filter((id) => id !== actorId);
    const now = clock.now();
    const friends = new Set(await follows.listFriendIds(actorId));
    const rows = await flash.listHidden(actorId);
    const blocked = new Set([...unseenBy(actorId, rows), ...rows.filter((r) => r.ownerId === actorId && r.hideMine).map((r) => r.otherId), ...rows.filter((r) => r.otherId === actorId && r.hideTheirs).map((r) => r.ownerId)]);
    const active = new Set((await flash.listActiveSessions(targets, now)).map((s) => s.userId));
    const who = (await users.findProfilesByIds([actorId]))[0]?.username ?? 'Um amigo';
    const asked: string[] = [];
    const skipped: string[] = [];
    for (const id of targets) {
      if (!friends.has(id) || blocked.has(id) || active.has(id)) {
        skipped.push(id);
        continue;
      }
      const last = await flash.lastAsk(actorId, id);
      if (last && now.getTime() - last.getTime() < ASK_COOLDOWN_HOURS * HOUR_MS) {
        skipped.push(id);
        continue;
      }
      await flash.recordAsk(actorId, id, now);
      await notifier.notify({ userId: id, type: 'FLASH_INVITE', title: `${who} quer saber se você está livre agora`, body: 'Ligue o NOW se estiver a fim de sair', url: '/now', dedupeKey: `flash-ask:${actorId}`, actorId });
      asked.push(id);
    }
    if (asked.length === 0 && targets.some((id) => !friends.has(id))) throw forbidden('Só dá para perguntar a amigos');
    return { asked, skipped };
  }

  /** Listas de transmissão da pessoa (só ela vê). */
  async listLists(actorId: string): Promise<FlashListView[]> {
    const lists = await this.deps.flash.listLists(actorId);
    return this.listViews(actorId, lists);
  }

  /** Cria uma lista de transmissão com nome e amigos: `{name, userIds}`. */
  async createList(actorId: string, input: { name?: unknown; userIds?: unknown }): Promise<FlashListView> {
    const { flash, clock, ids } = this.deps;
    const name = parseListName(input.name);
    const memberIds = await this.parseListMembers(actorId, input.userIds);
    if ((await flash.listLists(actorId)).length >= FLASH_LISTS_MAX) throw conflict(`Você pode ter até ${FLASH_LISTS_MAX} listas`);
    const now = clock.now();
    const list: FlashListRecord = { id: ids.next(), ownerId: actorId, name, memberIds, createdAt: now, updatedAt: now, lastSentAt: null };
    await flash.saveList(list);
    return (await this.listViews(actorId, [list]))[0]!;
  }

  /** Troca o nome e/ou os amigos da lista: `{name?, userIds?}`. */
  async updateList(actorId: string, listId: string, input: { name?: unknown; userIds?: unknown }): Promise<FlashListView> {
    const { flash, clock } = this.deps;
    const list = await this.ownList(actorId, listId);
    const next: FlashListRecord = { ...list, updatedAt: clock.now() };
    if (input.name !== undefined) next.name = parseListName(input.name);
    if (input.userIds !== undefined) next.memberIds = await this.parseListMembers(actorId, input.userIds);
    await flash.saveList(next);
    return (await this.listViews(actorId, [next]))[0]!;
  }

  async deleteList(actorId: string, listId: string): Promise<{ deleted: boolean }> {
    await this.ownList(actorId, listId);
    return { deleted: await this.deps.flash.deleteList(listId) };
  }

  /**
   * Avisa a lista que a pessoa está disponível, com uma mensagem opcional: `{message?}`. É um aviso extra, separado do
   * que vai para todos os amigos quando ela liga o NOW. Precisa do NOW ligado. Só recebe quem ainda é amigo e consegue
   * ver o NOW dela. Uma vez a cada 30 minutos por lista.
   */
  async sendToList(actorId: string, listId: string, input: { message?: unknown }): Promise<{ sent: number; skipped: number; cooldownUntil: string }> {
    const { flash, follows, users, clock, notifier } = this.deps;
    const message = parseListMessage(input.message);
    const list = await this.ownList(actorId, listId);
    const now = clock.now();
    await this.requireActive(actorId, now);
    const cooldown = FLASH_LIST_COOLDOWN_MINUTES * 60_000;
    if (list.lastSentAt && now.getTime() - list.lastSentAt.getTime() < cooldown) {
      throw conflict(`Você já avisou essa lista há pouco. Dá para mandar de novo daqui a ${Math.ceil((cooldown - (now.getTime() - list.lastSentAt.getTime())) / 60_000)} min`);
    }
    const friends = new Set(await follows.listFriendIds(actorId));
    const rows = await flash.listHidden(actorId);
    const cannotSee = new Set([...unseenBy(actorId, rows), ...rows.filter((r) => r.ownerId === actorId && r.hideMine).map((r) => r.otherId), ...rows.filter((r) => r.otherId === actorId && r.hideTheirs).map((r) => r.ownerId)]);
    const targets = list.memberIds.filter((id) => id !== actorId && friends.has(id) && !cannotSee.has(id));
    if (targets.length === 0) throw conflict('Ninguém dessa lista pode receber o aviso agora');
    const who = (await users.findProfilesByIds([actorId]))[0]?.username ?? 'Um amigo';
    for (let i = 0; i < targets.length; i += FRIENDS_ON_BATCH) {
      await Promise.all(
        targets.slice(i, i + FRIENDS_ON_BATCH).map((id) =>
          notifier.notify({ userId: id, type: 'FLASH_INVITE', title: `${who} está disponível agora`, body: message ?? 'Tá livre agora. Bora sair?', url: '/now', dedupeKey: `flash-list:${actorId}`, actorId }),
        ),
      );
    }
    await flash.saveList({ ...list, lastSentAt: now });
    return { sent: targets.length, skipped: list.memberIds.length - targets.length, cooldownUntil: new Date(now.getTime() + cooldown).toISOString() };
  }

  private async ownList(actorId: string, listId: string): Promise<FlashListRecord> {
    const list = await this.deps.flash.getList(listId);
    if (!list || list.ownerId !== actorId) throw notFound('Lista não encontrada');
    return list;
  }

  private async parseListMembers(actorId: string, raw: unknown): Promise<string[]> {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > FLASH_LIST_MEMBERS_MAX || raw.some((id) => typeof id !== 'string')) {
      throw validationError('Escolha os amigos', { userIds: `Escolha de 1 a ${FLASH_LIST_MEMBERS_MAX} amigos` });
    }
    const ids = [...new Set(raw as string[])].filter((id) => id !== actorId);
    const friends = new Set(await this.deps.follows.listFriendIds(actorId));
    if (ids.length === 0 || ids.some((id) => !friends.has(id))) throw forbidden('Só dá para colocar amigos na lista');
    return ids;
  }

  private async listViews(actorId: string, lists: FlashListRecord[]): Promise<FlashListView[]> {
    if (lists.length === 0) return [];
    const now = this.deps.clock.now().getTime();
    const friends = new Set(await this.deps.follows.listFriendIds(actorId));
    const allIds = [...new Set(lists.flatMap((l) => l.memberIds))].filter((id) => friends.has(id));
    const profiles = new Map((await this.deps.users.findProfilesByIds(allIds)).map((p) => [p.userId, p] as const));
    const cooldown = FLASH_LIST_COOLDOWN_MINUTES * 60_000;
    return lists.map((l) => {
      const until = l.lastSentAt ? l.lastSentAt.getTime() + cooldown : 0;
      return {
        id: l.id,
        name: l.name,
        members: l.memberIds.flatMap((id) => {
          const p = profiles.get(id);
          return p ? [toPublicProfile(p)] : [];
        }),
        lastSentAt: l.lastSentAt?.toISOString() ?? null,
        cooldownUntil: until > now ? new Date(until).toISOString() : null,
      };
    });
  }

  /**
   * Estende o NOW ligado em 30 minutos ou 1 hora, sem desligar nem perder convites. O tempo que falta fica limitado a
   * 3 horas a partir de agora.
   */
  async extend(actorId: string, input: { minutes?: unknown }): Promise<FlashStatusView> {
    const { flash, clock } = this.deps;
    const now = clock.now();
    const minutes = input.minutes;
    if (typeof minutes !== 'number' || !FLASH_EXTEND_MINUTES.includes(minutes)) throw validationError('Confira os dados do NOW', { minutes: 'Escolha 30 minutos ou 1 hora' });
    const session = await this.requireActive(actorId, now);
    const cap = now.getTime() + FLASH_MAX_MINUTES * 60_000;
    if (session.expiresAt.getTime() >= cap) throw conflict('Seu NOW já está no máximo de 3 horas');
    const expiresAt = new Date(Math.min(cap, session.expiresAt.getTime() + minutes * 60_000));
    if (!(await flash.extendSession(actorId, now, expiresAt))) throw forbidden('Ligue seu NOW primeiro');
    await this.deps.notifier.setNowUntil?.(actorId, session.startsAt, expiresAt);
    return sessionView({ ...session, expiresAt });
  }

  /** Adiciona, troca ou tira (texto vazio) o recado do NOW já ligado, sem mexer no tempo nem nos convites. */
  async setNote(actorId: string, input: { note?: unknown }): Promise<FlashStatusView> {
    const { flash, clock } = this.deps;
    const now = clock.now();
    let note: string | null;
    try {
      note = parseNote(input.note ?? '');
    } catch {
      throw validationError('Confira o recado', { note: `Use no máximo ${FLASH_NOTE_MAX} caracteres, sem caracteres especiais` });
    }
    const session = await this.requireActive(actorId, now);
    if (!(await flash.setSessionNote(actorId, now, note))) throw forbidden('Ligue seu NOW primeiro');
    return sessionView({ ...session, note });
  }

  /**
   * Desliga o NOW: cancela os convites ainda sem resposta. Encontros já aceitos continuam (localização e chegada
   * seguem até o encontro acabar ou alguém encerrar). Idempotente.
   */
  async turnOff(actorId: string): Promise<{ ended: boolean }> {
    const { flash, clock } = this.deps;
    const now = clock.now();
    const session = await flash.findActiveSession(actorId, now);
    const ended = await flash.endSession(actorId, now);
    // Desligou antes da hora: o período do NOW nos avisos "ligou o NOW" termina agora.
    if (ended && session) await this.deps.notifier.setNowUntil?.(actorId, session.startsAt, now);
    for (const invite of await flash.listOpenInvitesFor(actorId, now)) {
      if (invite.status !== 'PENDING') continue;
      const status = invite.fromUserId === actorId ? 'CANCELED' : 'DECLINED';
      await flash.saveInvite({ ...invite, status, endedAt: now, respondedAt: invite.respondedAt ?? (status === 'DECLINED' ? now : null) });
    }
    return { ended };
  }

  async status(actorId: string): Promise<FlashStatusView> {
    return sessionView(await this.deps.flash.findActiveSession(actorId, this.deps.clock.now()));
  }

  /**
   * Amigos com Flash ligado. Dá para ver mesmo com o seu desligado (para saber se vale ligar); aí a lista não traz
   * distância nem ponto no mapa, porque você não está mostrando a sua região a ninguém.
   */
  async listAvailable(actorId: string, order?: unknown): Promise<AvailableFriendView[]> {
    return (await this.listAvailableRanked(actorId, order)).items;
  }

  /**
   * "Livres agora" em ordem: `near` (padrão quando você ligou com localização) põe primeiro quem está mais perto;
   * `interaction` põe primeiro com quem você mais conversa, curte e comenta. A distância nunca sai na resposta:
   * só a ordem. Quem não informou a localização vai para o fim da ordem por distância.
   */
  async listAvailableRanked(actorId: string, order?: unknown): Promise<{ items: AvailableFriendView[]; order: AvailableOrder; nearAvailable: boolean }> {
    const { flash, follows, users, clock } = this.deps;
    const now = clock.now();
    const mine = await flash.findActiveSession(actorId, now);
    const myArea = mine?.area ?? null;
    const chosen: AvailableOrder = order === 'interaction' || order === 'near' ? order : myArea ? 'near' : 'interaction';
    const effective: AvailableOrder = chosen === 'near' && !myArea ? 'interaction' : chosen;

    const skip = new Set(unseenBy(actorId, await flash.listHidden(actorId)));
    const friendIds = (await follows.listFriendIds(actorId)).filter((id) => !skip.has(id));
    const [sessions, invites] = await Promise.all([flash.listActiveSessions(friendIds, now), flash.listOpenInvitesFor(actorId, now)]);
    // Quem aceitou sair com você continua na lista enquanto o encontro durar, mesmo depois que o NOW dele acabou.
    const friendSet = new Set(friendIds);
    const withSession = new Set(sessions.map((s) => s.userId));
    const meetups = invites.filter((i) => i.status === 'ACCEPTED').map((i) => ({ invite: i, userId: i.fromUserId === actorId ? i.toUserId : i.fromUserId })).filter((m) => friendSet.has(m.userId) && !withSession.has(m.userId));
    const profiles = new Map((await users.findProfilesByIds([...sessions.map((s) => s.userId), ...meetups.map((m) => m.userId)])).map((p) => [p.userId, p] as const));

    const items: AvailableFriendView[] = [];
    for (const s of sessions) {
      const profile = profiles.get(s.userId);
      if (!profile) continue;
      const invite = invites.find((i) => i.fromUserId === s.userId || i.toUserId === s.userId);
      items.push({
        profile: toPublicProfile(profile),
        note: s.note,
        expiresAt: s.expiresAt.toISOString(),
        invite: invite ? { id: invite.id, direction: this.directionOf(invite, actorId) } : null,
        approx: myArea && s.area ? approxTrip(distanceMeters(myArea, s.area)) : null,
        point: mine && s.area ? { lat: Math.round(s.area.lat * APPROX_GRID) / APPROX_GRID, lng: Math.round(s.area.lng * APPROX_GRID) / APPROX_GRID } : null,
      });
    }
    for (const m of meetups) {
      const profile = profiles.get(m.userId);
      if (!profile || items.some((i) => i.profile.userId === m.userId)) continue;
      // Sem NOW ligado não há área do NOW: a posição de quem está no encontro fica só na página do encontro.
      items.push({ profile: toPublicProfile(profile), note: null, expiresAt: m.invite.expiresAt.toISOString(), invite: { id: m.invite.id, direction: 'MATCHED' }, approx: null, point: null });
    }
    const areas = new Map(sessions.map((s) => [s.userId, s.area ?? null] as const));
    const interaction = await this.interactionScores(actorId, items.map((i) => i.profile.userId), now);
    const distance = (id: string): number => {
      const a = areas.get(id);
      return myArea && a ? distanceMeters(myArea, a) : Number.POSITIVE_INFINITY;
    };
    const score = (id: string) => interaction.get(id) ?? 0;
    const byName = (a: AvailableFriendView, b: AvailableFriendView) => a.profile.username.localeCompare(b.profile.username, 'pt-BR');
    items.sort((a, b) =>
      effective === 'near'
        ? distance(a.profile.userId) - distance(b.profile.userId) || score(b.profile.userId) - score(a.profile.userId) || byName(a, b)
        : score(b.profile.userId) - score(a.profile.userId) || distance(a.profile.userId) - distance(b.profile.userId) || byName(a, b),
    );
    // Infinity - Infinity dá NaN: quem está sem localização dos dois lados empata e cai no critério seguinte.
    return { items, order: effective, nearAvailable: myArea !== null };
  }

  /** Quanto você interage com cada pessoa: conversas 1 a 1 e curtidas/comentários nos posts um do outro, valendo mais o recente. */
  private async interactionScores(actorId: string, friendIds: string[], now: Date): Promise<Map<string, number>> {
    const { conversations, posts } = this.deps;
    const out = new Map<string, number>();
    if (friendIds.length === 0) return out;
    const wanted = new Set(friendIds);
    const add = (id: string | undefined, w: number) => {
      if (id && wanted.has(id)) out.set(id, (out.get(id) ?? 0) + w);
    };
    const since = new Date(now.getTime() - NOW_INTERACTION_DAYS * 86_400_000);
    for (const [id, w] of directCloseness(await conversations.directActivity(actorId, since, 2000), now)) add(id, w);
    const authorOf = new Map<string, string | undefined>();
    const author = async (postId: string) => {
      if (!authorOf.has(postId)) authorOf.set(postId, (await posts.findById(postId))?.post.authorId);
      return authorOf.get(postId);
    };
    for (const row of await posts.listEngagement(actorId, since, 500)) add(await author(row.postId), (row.kind === 'COMMENT' ? 2 : 1) * decay(row.at, now));
    for (const friendId of friendIds) {
      for (const row of await posts.listEngagement(friendId, since, 200)) {
        if ((await author(row.postId)) === actorId) add(friendId, (row.kind === 'COMMENT' ? 2 : 1) * decay(row.at, now));
      }
    }
    return out;
  }

  /**
   * Quem está com o Flash ligado e eu posso ver, para o raio no avatar: eu mesmo e amigos, menos os que eu ocultei
   * ou que me ocultaram. Não depende do meu Flash estar ligado.
   */
  async activeIds(actorId: string): Promise<string[]> {
    const { flash, follows, clock } = this.deps;
    const now = clock.now();
    const skip = new Set(unseenBy(actorId, await flash.listHidden(actorId)));
    const friendIds = (await follows.listFriendIds(actorId)).filter((id) => !skip.has(id));
    const sessions = await flash.listActiveSessions([actorId, ...friendIds], now);
    return [...new Set(sessions.map((s) => s.userId))];
  }

  /** Como o Flash está oculto entre mim e essa pessoa (só o que eu mesmo escolhi). */
  async visibility(actorId: string, otherId: string): Promise<FlashVisibilityView> {
    const row = (await this.deps.flash.listHidden(actorId)).find((r) => r.ownerId === actorId && r.otherId === otherId);
    return { hideTheirs: row?.hideTheirs ?? false, hideMine: row?.hideMine ?? false };
  }

  /**
   * `hideTheirs`: eu deixo de ver o Flash dela. `hideMine`: ela deixa de me ver disponível.
   * Só o que vier no pedido muda. Convites abertos entre os dois são cancelados ao ocultar.
   */
  async setVisibility(actorId: string, otherId: string, input: { hideTheirs?: unknown; hideMine?: unknown }): Promise<FlashVisibilityView> {
    const { flash, users, clock } = this.deps;
    if (actorId === otherId) throw validationError('Você não pode ocultar o NOW de si mesmo');
    for (const key of ['hideTheirs', 'hideMine'] as const) {
      if (input[key] !== undefined && typeof input[key] !== 'boolean') throw validationError('Confira os dados', { [key]: 'Use verdadeiro ou falso' });
    }
    const [other] = await users.findProfilesByIds([otherId]);
    if (!other) throw notFound('Pessoa não encontrada');
    const current = await this.visibility(actorId, otherId);
    const next: FlashVisibilityView = {
      hideTheirs: typeof input.hideTheirs === 'boolean' ? input.hideTheirs : current.hideTheirs,
      hideMine: typeof input.hideMine === 'boolean' ? input.hideMine : current.hideMine,
    };
    await flash.setHidden({ ownerId: actorId, otherId, ...next });
    if ((next.hideTheirs && !current.hideTheirs) || (next.hideMine && !current.hideMine)) await flash.closeOpenInvitesBetween(actorId, otherId, clock.now());
    return next;
  }

  /** Convida um amigo que está com o Flash ligado. O convite vale 15 minutos (ou até um dos Flash acabar). */
  async invite(actorId: string, targetId: string, options: { approx?: unknown; lat?: unknown; lng?: unknown; accuracyM?: unknown; place?: unknown } = {}): Promise<InviteView> {
    const { flash, follows, users, clock, ids } = this.deps;
    if (actorId === targetId) throw validationError('Você não pode convidar a si mesmo');
    // Opcional: já convidar para um lugar. Sem ele, o lugar pode ser sugerido depois na conversa, como sempre.
    const place = options.place === undefined || options.place === null ? null : parseSuggestion(options.place);
    const now = clock.now();
    const mine = await this.requireActive(actorId, now);

    const friends = await follows.listFriendIds(actorId);
    if (!friends.includes(targetId)) throw forbidden('Só amigos podem ser convidados');
    const rows = await flash.listHidden(actorId);
    if (unseenBy(actorId, rows).includes(targetId) || rows.some((r) => r.ownerId === actorId && r.otherId === targetId && r.hideMine) || rows.some((r) => r.ownerId === targetId && r.otherId === actorId && r.hideTheirs)) throw conflict('Essa pessoa não está mais com o NOW ligado');
    const theirs = await flash.findActiveSession(targetId, now);
    if (!theirs) throw conflict('Essa pessoa não está mais com o NOW ligado');
    const [profile] = await users.findProfilesByIds([targetId]);
    if (!profile) throw forbidden('Só amigos podem ser convidados');

    const expiresAt = new Date(Math.min(now.getTime() + INVITE_TTL_MINUTES * MINUTE_MS, mine.expiresAt.getTime(), theirs.expiresAt.getTime()));
    const invite: FlashInviteRecord = {
      id: ids.next(),
      fromUserId: actorId,
      toUserId: targetId,
      status: 'PENDING',
      createdAt: now,
      expiresAt,
      respondedAt: null,
      endedAt: null,
      fromApprox: options.approx === true,
      toApprox: false,
      place,
    };
    await flash.createInvite(invite, now);
    // Quem convida já deixa a posição no encontro: quem aceitar vê no mapa na hora. Até o aceite ninguém vê
    // (getMatch exige convite aceito) e, se o convite for recusado, cancelado ou vencer, a posição é apagada.
    const fix = optionalFix(options);
    if (fix) await flash.upsertPosition(fuzzIfApprox({ inviteId: invite.id, userId: actorId, ...fix, updatedAt: now }, invite.fromApprox === true));
    const inviter = (await users.findProfilesByIds([actorId]))[0]?.username ?? 'Alguém';
    await this.deps.notifier.notify({ userId: targetId, type: 'FLASH_INVITE', title: place ? `${inviter} convidou você para ir em ${place.venueName}` : `${inviter} convidou você para o NOW`, body: 'Vale por poucos minutos', url: '/now', dedupeKey: `flash-invite:${actorId}`, actorId });
    return this.inviteView(invite, actorId, profile);
  }

  /** Quem recebeu aceita ou recusa. Ao aceitar, os dois passam a ver a posição um do outro até o encontro acabar. */
  async respond(actorId: string, inviteId: string, action: unknown, options: { approx?: unknown; lat?: unknown; lng?: unknown; accuracyM?: unknown } = {}): Promise<{ status: 'ACCEPTED' | 'DECLINED'; conversationId: string | null; meetId?: string }> {
    if (action !== 'accept' && action !== 'decline') {
      throw validationError('Ação inválida', { action: 'Use accept ou decline' });
    }
    const { flash, blocks, clock } = this.deps;
    const now = clock.now();
    const invite = await flash.getInvite(inviteId);
    if (!invite || invite.toUserId !== actorId || invite.status !== 'PENDING' || invite.expiresAt <= now || invite.awaitingApproval) {
      throw notFound('Convite não encontrado ou vencido');
    }
    if (await blocks.existsEitherWay(invite.fromUserId, invite.toUserId)) {
      await flash.saveInvite({ ...invite, status: 'CANCELED', endedAt: now });
      throw notFound('Convite não encontrado ou vencido');
    }

    if (action === 'decline') {
      await flash.saveInvite({ ...invite, status: 'DECLINED', respondedAt: now, endedAt: now });
      return { status: 'DECLINED', conversationId: null };
    }
    if (invite.meetId) return this.joinMeet(actorId, invite, options, now);

    const [mine, theirs] = await Promise.all([flash.findActiveSession(actorId, now), flash.findActiveSession(invite.fromUserId, now)]);
    if (!mine) throw forbidden('Ligue seu NOW para aceitar');
    if (!theirs) {
      await flash.saveInvite({ ...invite, status: 'CANCELED', endedAt: now });
      throw conflict('Essa pessoa não está mais com o NOW ligado');
    }
    await flash.saveInvite({
      ...invite,
      status: 'ACCEPTED',
      respondedAt: now,
      toApprox: options.approx === true,
      expiresAt: new Date(now.getTime() + MATCH_TTL_MINUTES * MINUTE_MS),
    });
    // Quem aceita também já entra no mapa de quem convidou.
    const fix = optionalFix(options);
    if (fix) await flash.upsertPosition(fuzzIfApprox({ inviteId: invite.id, userId: actorId, ...fix, updatedAt: now }, options.approx === true));
    const conversation = await this.deps.conversations.getOrCreateDirect(invite.fromUserId, invite.toUserId, this.deps.ids.next(), now);
    await this.deps.conversations.addMessage({ id: this.deps.ids.next(), conversationId: conversation.id, senderId: actorId, kind: 'SYSTEM', body: FLASH_MATCH_MESSAGE, suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: now });
    // O lugar do convite chega na conversa como sugestão de quem convidou: aceitar lá vira o destino do encontro.
    if (invite.place) {
      await this.deps.conversations.addMessage({ id: this.deps.ids.next(), conversationId: conversation.id, senderId: invite.fromUserId, kind: 'SUGGESTION', body: `${invite.place.title} — ${invite.place.venueName}`, suggestion: invite.place, response: null, respondedAt: null, meetupId: null, createdAt: new Date(now.getTime() + 1) });
    }
    const accepter = (await this.deps.users.findProfilesByIds([actorId]))[0]?.username ?? 'Alguém';
    await this.deps.notifier.notify({ userId: invite.fromUserId, type: 'FLASH_INVITE', title: `${accepter} aceitou seu convite do NOW`, body: 'Vocês podem se encontrar agora', url: `/conversas/${conversation.id}`, dedupeKey: `flash-accepted:${actorId}`, actorId });
    return { status: 'ACCEPTED', conversationId: conversation.id, meetId: invite.id };
  }

  /**
   * Aceitar o convite para entrar num encontro que já está acontecendo: a pessoa passa a ver (e mostrar) a posição de
   * todos, entra na conversa do grupo (criada agora, se for a terceira pessoa) e quem já estava lá é avisado.
   */
  private async joinMeet(actorId: string, invite: FlashInviteRecord, options: { approx?: unknown; lat?: unknown; lng?: unknown; accuracyM?: unknown }, now: Date): Promise<{ status: 'ACCEPTED'; conversationId: string; meetId: string }> {
    const { flash, blocks, users, conversations, ids, notifier } = this.deps;
    const root = invite.meetId ? await flash.getInvite(invite.meetId) : undefined;
    if (!root || root.status !== 'ACCEPTED' || root.expiresAt <= now) {
      await flash.saveInvite({ ...invite, status: 'CANCELED', endedAt: now });
      throw conflict('Esse encontro já acabou');
    }
    if (!(await flash.findActiveSession(actorId, now))) throw forbidden('Ligue seu NOW para aceitar');
    const meet = await this.loadMeet(root, now);
    const members = meetMembers(meet);
    if (members.includes(actorId)) {
      await flash.saveInvite({ ...invite, status: 'CANCELED', endedAt: now });
      throw conflict('Você já está nesse encontro');
    }
    if (members.length >= MEET_MAX_PEOPLE) throw conflict(`O encontro já tem ${MEET_MAX_PEOPLE} pessoas`);
    for (const id of members) {
      if (await blocks.existsEitherWay(actorId, id)) {
        await flash.saveInvite({ ...invite, status: 'CANCELED', endedAt: now });
        throw notFound('Convite não encontrado ou vencido');
      }
    }
    const joined: FlashInviteRecord = { ...invite, status: 'ACCEPTED', respondedAt: now, toApprox: options.approx === true, expiresAt: root.expiresAt };
    await flash.saveInvite(joined);
    const fix = optionalFix(options);
    if (fix) await flash.upsertPosition(fuzzIfApprox({ inviteId: root.id, userId: actorId, ...fix, updatedAt: now }, options.approx === true));

    const profiles = new Map((await users.findProfilesByIds([...members, actorId])).map((p) => [p.userId, p.username] as const));
    const joiner = profiles.get(actorId) ?? 'Alguém';
    // A conversa do grupo nasce com a terceira pessoa; a conversa direta dos dois primeiros continua como estava.
    let conversationId = root.groupConversationId ?? null;
    if (!conversationId || !(await conversations.findById(conversationId))) {
      const owner = members.includes(root.fromUserId) ? root.fromUserId : members[0]!;
      const group = await conversations.createGroup({ id: ids.next(), name: 'Encontro do NOW', ownerId: owner, now });
      conversationId = group.id;
      for (const id of members) if (id !== owner) await conversations.addParticipant(conversationId, id, now);
      await flash.saveInvite({ ...root, groupConversationId: conversationId });
      const names = joinNames(members.map((id) => profiles.get(id) ?? 'alguém'));
      await conversations.addMessage({ id: ids.next(), conversationId, senderId: owner, kind: 'SYSTEM', body: `Encontro do NOW com ${names}`, suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: now });
    }
    await conversations.addParticipant(conversationId, actorId, now);
    await conversations.addMessage({ id: ids.next(), conversationId, senderId: actorId, kind: 'SYSTEM', body: `${joiner} entrou no encontro`, suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: new Date(now.getTime() + 1) });
    for (const id of members) {
      await notifier.notify({ userId: id, type: 'FLASH_INVITE', title: `${joiner} entrou no encontro`, body: 'Agora vocês se veem no mapa', url: `/now/encontro/${root.id}`, dedupeKey: `flash-joined:${root.id}:${actorId}`, actorId }).catch(() => undefined);
    }
    return { status: 'ACCEPTED', conversationId, meetId: root.id };
  }

  /**
   * Chamar mais amigos para um encontro que já está acontecendo. Só amigos de quem chama, com o NOW ligado, que ninguém
   * do encontro bloqueou nem escondeu do NOW (quem não pode entrar é pulado, sem dizer o motivo). Com a aprovação
   * ligada por quem começou, o convite só chega à pessoa depois que todos do encontro aprovarem.
   */
  async inviteToMeet(actorId: string, meetId: string, input: { userIds?: unknown }): Promise<{ invited: string[]; skipped: string[]; awaitingApproval: boolean }> {
    const { flash, follows, blocks, users, clock, ids, notifier } = this.deps;
    const raw = input.userIds;
    if (!Array.isArray(raw) || raw.length === 0 || raw.some((v) => typeof v !== 'string')) throw validationError('Escolha quem chamar', { userIds: 'Escolha pelo menos um amigo' });
    const targets = [...new Set(raw as string[])].filter((id) => id !== actorId);
    const now = clock.now();
    const meet = await this.requireMeet(actorId, meetId, now);
    const root = meet.root;
    const members = meetMembers(meet);
    const taken = new Set([...members, ...meet.pending.map((p) => p.toUserId)]);
    const fresh = targets.filter((id) => !taken.has(id));
    if (members.length + meet.pending.length + fresh.length > MEET_MAX_PEOPLE) {
      const room = Math.max(0, MEET_MAX_PEOPLE - members.length - meet.pending.length);
      throw conflict(room === 0 ? `O encontro já tem ${MEET_MAX_PEOPLE} pessoas, contando quem foi chamado` : `Cabem só mais ${room} no encontro (até ${MEET_MAX_PEOPLE} pessoas)`);
    }
    const friends = new Set(await follows.listFriendIds(actorId));
    const others = members.filter((id) => id !== actorId);
    const approval = root.requireApproval === true && others.length > 0;
    const hiddenOf = new Map<string, FlashHiddenRecord[]>();
    const invited: string[] = [];
    const skipped: string[] = targets.filter((id) => taken.has(id));
    for (const targetId of fresh) {
      if (!friends.has(targetId)) throw forbidden('Só amigos podem ser chamados');
      const theirs = await flash.findActiveSession(targetId, now);
      // Quem não pode ver o NOW de alguém do encontro (ou escondeu o dele) não entra: ninguém fica sabendo por quê.
      const rows = hiddenOf.get(targetId) ?? (await flash.listHidden(targetId));
      hiddenOf.set(targetId, rows);
      const hiddenWith = (id: string) => rows.some((r) => (r.ownerId === targetId && r.otherId === id && (r.hideTheirs || r.hideMine)) || (r.ownerId === id && r.otherId === targetId && (r.hideTheirs || r.hideMine)));
      let ok = theirs !== undefined && !members.some(hiddenWith);
      for (const id of members) if (ok && (await blocks.existsEitherWay(targetId, id))) ok = false;
      if (!ok || !theirs) {
        skipped.push(targetId);
        continue;
      }
      const invite: FlashInviteRecord = {
        id: ids.next(),
        fromUserId: actorId,
        toUserId: targetId,
        status: 'PENDING',
        createdAt: now,
        expiresAt: new Date(Math.min(now.getTime() + INVITE_TTL_MINUTES * MINUTE_MS, theirs.expiresAt.getTime(), root.expiresAt.getTime())),
        respondedAt: null,
        endedAt: null,
        fromApprox: meetApprox(meet, actorId),
        toApprox: false,
        place: null,
        meetId: root.id,
        awaitingApproval: approval,
        approvedBy: [],
      };
      try {
        await flash.createInvite(invite, now);
      } catch {
        // Já há um convite aberto entre vocês dois (por exemplo, um convite normal do NOW): esse fica de fora.
        skipped.push(targetId);
        continue;
      }
      invited.push(targetId);
    }
    if (invited.length === 0) return { invited, skipped, awaitingApproval: approval };
    const profiles = new Map((await users.findProfilesByIds([...members, ...invited])).map((p) => [p.userId, p.username] as const));
    const who = profiles.get(actorId) ?? 'Alguém';
    const invitedNames = joinNames(invited.map((id) => profiles.get(id) ?? 'alguém'));
    if (!approval) {
      const withNames = joinNames(others.map((id) => profiles.get(id) ?? 'alguém'));
      for (const targetId of invited) {
        await notifier.notify({ userId: targetId, type: 'FLASH_INVITE', title: `${who} chamou você para o encontro com ${withNames}`, body: 'Vale por poucos minutos', url: '/now', dedupeKey: `flash-invite:${actorId}`, actorId }).catch(() => undefined);
      }
    }
    for (const id of others) {
      const note = approval
        ? { title: `${who} quer chamar ${invitedNames} para o encontro`, body: 'Aprove ou recuse no encontro' }
        : { title: `${who} chamou ${invitedNames} para o encontro`, body: 'Quem aceitar aparece no mapa e na conversa' };
      await notifier.notify({ userId: id, type: 'FLASH_INVITE', url: `/now/encontro/${root.id}`, dedupeKey: `flash-meet-invite:${root.id}:${actorId}`, actorId, ...note }).catch(() => undefined);
    }
    return { invited, skipped, awaitingApproval: approval };
  }

  /**
   * Com a aprovação ligada: quem já está no encontro aprova ou recusa a entrada de quem foi chamado. Quando todos
   * aprovam, o convite chega à pessoa. Uma recusa basta para o convite não sair (quem chamou não fica sabendo quem recusou).
   * Quem chamou também pode desistir por aqui.
   */
  async reviewJoin(actorId: string, inviteId: string, approve: unknown): Promise<{ status: 'WAITING' | 'SENT' | 'DECLINED' }> {
    if (typeof approve !== 'boolean') throw validationError('Escolha inválida', { approve: 'Use true ou false' });
    const { flash, users, notifier, clock } = this.deps;
    const now = clock.now();
    const join = await flash.getInvite(inviteId);
    if (!join || !join.meetId || join.status !== 'PENDING' || !join.awaitingApproval || join.expiresAt <= now) throw notFound('Pedido não encontrado ou vencido');
    const meet = await this.requireMeet(actorId, join.meetId, now);
    const names = new Map((await users.findProfilesByIds([join.toUserId, actorId])).map((p) => [p.userId, p.username] as const));
    const guest = names.get(join.toUserId) ?? 'a pessoa';
    if (!approve) {
      await flash.saveInvite({ ...join, status: 'CANCELED', endedAt: now });
      if (join.fromUserId !== actorId) {
        await notifier.notify({ userId: join.fromUserId, type: 'FLASH_INVITE', title: `A entrada de ${guest} não foi aprovada`, body: 'O convite não foi enviado', url: `/now/encontro/${meet.root.id}`, dedupeKey: `flash-meet-review:${join.id}`, actorId }).catch(() => undefined);
      }
      return { status: 'DECLINED' };
    }
    if (join.fromUserId === actorId) throw conflict('Quem chamou já aprovou');
    const approvedBy = [...new Set([...(join.approvedBy ?? []), actorId])];
    const needed = meetMembers(meet).filter((id) => id !== join.fromUserId);
    if (!needed.every((id) => approvedBy.includes(id))) {
      await flash.saveInvite({ ...join, approvedBy });
      return { status: 'WAITING' };
    }
    return (await this.releaseJoin(meet, { ...join, approvedBy }, now)) ? { status: 'SENT' } : { status: 'DECLINED' };
  }

  /** Todos aprovaram: o convite sai para a pessoa (vale 15 minutos a partir de agora, ou até o NOW dela acabar). */
  private async releaseJoin(meet: Meet, join: FlashInviteRecord, now: Date): Promise<boolean> {
    const { flash, users, notifier } = this.deps;
    const theirs = await flash.findActiveSession(join.toUserId, now);
    if (!theirs) {
      await flash.saveInvite({ ...join, status: 'CANCELED', endedAt: now });
      return false;
    }
    const expiresAt = new Date(Math.min(now.getTime() + INVITE_TTL_MINUTES * MINUTE_MS, theirs.expiresAt.getTime(), meet.root.expiresAt.getTime()));
    await flash.saveInvite({ ...join, awaitingApproval: false, expiresAt });
    const members = meetMembers(meet);
    const profiles = new Map((await users.findProfilesByIds(members)).map((p) => [p.userId, p.username] as const));
    const who = profiles.get(join.fromUserId) ?? 'Alguém';
    const withNames = joinNames(members.filter((id) => id !== join.fromUserId).map((id) => profiles.get(id) ?? 'alguém'));
    await notifier.notify({ userId: join.toUserId, type: 'FLASH_INVITE', title: `${who} chamou você para o encontro com ${withNames}`, body: 'Vale por poucos minutos', url: '/now', dedupeKey: `flash-invite:${join.fromUserId}`, actorId: join.fromUserId }).catch(() => undefined);
    return true;
  }

  /** Quem começou o encontro liga ou desliga "Pedir aprovação para entrar" (vem desligado). */
  async setRequireApproval(actorId: string, meetId: string, on: unknown): Promise<{ requireApproval: boolean }> {
    if (typeof on !== 'boolean') throw validationError('Escolha inválida', { requireApproval: 'Use true ou false' });
    const now = this.deps.clock.now();
    const meet = await this.requireMeet(actorId, meetId, now);
    if (meet.root.fromUserId !== actorId) throw forbidden('Só quem começou o encontro muda isso');
    await this.deps.flash.saveInvite({ ...meet.root, requireApproval: on });
    // Desligou: quem ainda esperava aprovação recebe o convite agora.
    if (!on) for (const p of meet.pending) if (p.awaitingApproval) await this.releaseJoin(meet, p, now);
    return { requireApproval: on };
  }

  /**
   * Cancela um convite que você enviou, recusa um que recebeu ou encerra um encontro. A posição some. Idempotente.
   * Com `album`, quem encerra um encontro que aconteceu cria o álbum dele (os dois entram); sem isso, o encontro não
   * ganha álbum. Pedir o álbum num encontro já encerrado também cria.
   * Com `cancel`, o encontro combinado não aconteceu: fica CANCELED (não conta como encontro, sem álbum) e o outro
   * recebe "cancelou o encontro" em vez de "encerrou".
   */
  async end(actorId: string, inviteId: string, options: { album?: boolean; cancel?: boolean } = {}): Promise<{ ended: boolean; albumId?: string }> {
    const { flash, clock } = this.deps;
    const now = clock.now();
    let invite = await flash.getInvite(inviteId);
    // Quem entrou depois abre o encontro pelo próprio convite: encerrar vale para o encontro.
    if (invite?.meetId && invite.status === 'ACCEPTED' && invite.toUserId === actorId) invite = await flash.getInvite(invite.meetId);
    if (invite && !invite.meetId && invite.status === 'ACCEPTED' && invite.expiresAt > now) {
      const meet = await this.loadMeet(invite, now);
      if (isGroupMeet(meet) && meetMembers(meet).includes(actorId)) return this.leaveMeet(actorId, meet, options, now);
    }
    if (!invite || (invite.fromUserId !== actorId && invite.toUserId !== actorId)) throw notFound('Convite não encontrado');
    if (invite.status !== 'PENDING' && invite.status !== 'ACCEPTED') {
      // Já encerrado pelo outro: quem pede o álbum ainda pode criar.
      if (options.album === true && invite.status === 'ENDED') {
        const albumId = await openFlashAlbum(this.deps, invite, invite.respondedAt ?? invite.endedAt ?? now);
        if (albumId) return { ended: false, albumId };
      }
      return { ended: false };
    }
    if (invite.status === 'ACCEPTED' && ((invite.fromUserId === actorId && invite.fromLeft) || (invite.toUserId === actorId && invite.toLeft))) return { ended: false };

    const canceledMatch = invite.status === 'ACCEPTED' && options.cancel === true;
    const status = canceledMatch ? 'CANCELED' : invite.status === 'ACCEPTED' ? 'ENDED' : invite.fromUserId === actorId ? 'CANCELED' : 'DECLINED';
    await flash.saveInvite({ ...invite, status, endedAt: now, respondedAt: invite.respondedAt ?? (status === 'DECLINED' ? now : null) });
    // Encontro de dois que acaba leva junto os convites para entrar que ainda não tiveram resposta.
    if (invite.status === 'ACCEPTED') await this.closeMeetInvites(invite.id, now);
    const meet: Meet = { root: invite, joins: [], pending: [] };
    // Quem acompanhava a chegada de alguém tem o aviso fixo trocado por "encerrado" (ou "cancelado").
    for (const sharer of [invite.fromUserId, invite.toUserId]) {
      if (arrivalFor(invite, sharer)) await this.stopArrival(meet, sharer, canceledMatch ? 'O encontro foi cancelado' : 'O encontro foi encerrado').catch(() => undefined);
    }
    // Encontro em andamento encerrado ou cancelado por um dos dois: o outro fica sabendo (e para de procurar a pessoa no mapa).
    if (status === 'ENDED' || canceledMatch) {
      const otherId = invite.fromUserId === actorId ? invite.toUserId : invite.fromUserId;
      const who = (await this.deps.users.findProfilesByIds([actorId]))[0]?.username ?? 'Alguém';
      const note = canceledMatch
        ? { title: `${who} cancelou o encontro`, body: 'O encontro não vai mais acontecer. A localização de vocês dois deixou de ser compartilhada', dedupeKey: `flash-canceled:${inviteId}` }
        : { title: `${who} encerrou o encontro`, body: 'A localização de vocês dois deixou de ser compartilhada', dedupeKey: `flash-ended:${inviteId}` };
      await this.deps.notifier.notify({ userId: otherId, type: 'FLASH_INVITE', url: '/now', actorId, ...note }).catch(() => undefined);
      if (options.album === true && !canceledMatch) {
        const albumId = await openFlashAlbum(this.deps, invite, invite.respondedAt ?? now);
        if (albumId) return { ended: true, albumId };
      }
    }
    return { ended: true };
  }

  /** Convites para entrar num encontro que acabou: os sem resposta são cancelados e os aceitos, encerrados. */
  private async closeMeetInvites(meetId: string, now: Date): Promise<void> {
    for (const row of await this.deps.flash.listMeetInvites(meetId)) {
      await this.deps.flash.saveInvite({ ...row, status: row.status === 'ACCEPTED' ? 'ENDED' : 'CANCELED', endedAt: now });
    }
  }

  /**
   * Sair de um encontro em grupo: a sua posição some e os outros continuam. Se sobrar uma pessoa só, o encontro acaba.
   * Com `album`, quem sai cria (ou abre) o álbum do encontro, com todo mundo que participou.
   */
  private async leaveMeet(actorId: string, meet: Meet, options: { album?: boolean; cancel?: boolean }, now: Date): Promise<{ ended: boolean; albumId?: string }> {
    const everyone = meetMembers(meet);
    const ended = await this.removeMember(meet, actorId, now);
    const who = (await this.deps.users.findProfilesByIds([actorId]))[0]?.username ?? 'Alguém';
    for (const id of everyone) {
      if (id === actorId) continue;
      const note = ended
        ? { title: `${who} saiu e o encontro acabou`, body: 'A localização deixou de ser compartilhada', url: '/now' }
        : { title: `${who} saiu do encontro`, body: 'O encontro continua com vocês', url: `/now/encontro/${meet.root.id}` };
      await this.deps.notifier.notify({ userId: id, type: 'FLASH_INVITE', actorId, dedupeKey: `flash-left:${meet.root.id}:${actorId}`, ...note }).catch(() => undefined);
    }
    if (options.album === true && options.cancel !== true) {
      const albumId = await openFlashAlbum(this.deps, meet.root, meet.root.respondedAt ?? now, everyone);
      if (albumId) return { ended: true, albumId };
    }
    return { ended: true };
  }

  /** Tira a pessoa do encontro. Devolve true se, sem ela, o encontro acabou (sobrou uma pessoa só). */
  private async removeMember(meet: Meet, userId: string, now: Date): Promise<boolean> {
    const { flash, conversations } = this.deps;
    const { root } = meet;
    const remaining = meetMembers(meet).filter((id) => id !== userId);
    if (meetArrival(meet, userId)) await this.stopArrival(meet, userId, 'Você saiu do encontro').catch(() => undefined);
    if (remaining.length < 2) {
      for (const id of remaining) if (meetArrival(meet, id)) await this.stopArrival(meet, id, 'O encontro foi encerrado').catch(() => undefined);
      await flash.saveInvite({ ...root, status: 'ENDED', endedAt: now });
      await this.closeMeetInvites(root.id, now);
      return true;
    }
    if ((root.fromUserId === userId && !root.fromLeft) || (root.toUserId === userId && !root.toLeft)) {
      await flash.saveInvite(root.fromUserId === userId ? { ...root, fromLeft: true, fromArrival: false } : { ...root, toLeft: true, toArrival: false });
    } else {
      const join = meet.joins.find((j) => j.toUserId === userId);
      if (join) await flash.saveInvite({ ...join, status: 'ENDED', endedAt: now });
    }
    await flash.deletePosition(root.id, userId);
    if (root.groupConversationId) {
      const body = `${(await this.deps.users.findProfilesByIds([userId]))[0]?.username ?? 'Alguém'} saiu do encontro`;
      await conversations.addMessage({ id: this.deps.ids.next(), conversationId: root.groupConversationId, senderId: userId, kind: 'SYSTEM', body, suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: now }).catch(() => undefined);
    }
    return false;
  }

  /**
   * Libera (ou para) a outra pessoa de acompanhar a sua chegada nas notificações do celular, como o carro chegando
   * no Uber. Só vale neste encontro e só com a posição exata (a aproximada daria um tempo de chegada sem sentido).
   */
  async setArrival(actorId: string, inviteId: string, share: unknown): Promise<{ share: boolean }> {
    if (typeof share !== 'boolean') throw validationError('Escolha inválida', { share: 'Use true ou false' });
    const { flash, clock } = this.deps;
    const now = clock.now();
    const meet = await this.requireMeet(actorId, inviteId, now);
    const row = rowOf(meet, actorId)!;
    if (share && approxFor(row, actorId)) throw validationError('Para mostrar sua chegada, use a localização exata', { share: 'Use a localização exata para mostrar sua chegada' });
    if (arrivalFor(row, actorId) === share) return { share };
    const saved = withArrival(row, actorId, share);
    await flash.saveInvite(saved);
    const next = withRow(meet, saved);
    if (share) {
      const mine = (await flash.listPositions(meet.root.id)).find((p) => p.userId === actorId);
      if (mine) await this.pushArrival(next, mine, now).catch(() => undefined);
    } else {
      await this.stopArrival(next, actorId, 'Parou de mostrar a chegada').catch(() => undefined);
    }
    return { share };
  }

  /** Manda a atualização da chegada de `position.userId` para a outra pessoa, se for a hora (ver ArrivalTracker). */
  private async pushArrival(meet: Meet, position: FlashPositionRecord, now: Date, retarget = false): Promise<void> {
    const notifier = this.deps.notifier;
    if (!notifier.live) return;
    const invite = meet.root;
    const sharerId = position.userId;
    const others = meetMembers(meet).filter((id) => id !== sharerId);
    const dest = invite.destination;
    let target: { lat: number; lng: number } | undefined = dest ? { lat: dest.lat, lng: dest.lng } : undefined;
    // Sem lugar combinado, a chegada é medida até a outra pessoa; com mais gente, só até um lugar combinado.
    if (!target && others.length === 1) {
      const theirs = (await this.deps.flash.listPositions(invite.id)).find((p) => p.userId === others[0]);
      if (theirs) target = { lat: theirs.lat, lng: theirs.lng };
    }
    if (!target) return;
    const estimate = estimateArrival(position, target);
    const step = this.arrivals.next(arrivalTag(invite.id, sharerId), estimate, now.getTime());
    if (!step) return;
    const profile = (await this.deps.users.findProfilesByIds([sharerId]))[0];
    const who = profile?.username ?? 'Seu amigo';
    const title = estimate.arrived ? `${who} chegou` : `${who} está a caminho`;
    const body = estimate.arrived
      ? dest
        ? `Chegou em ${dest.name}`
        : 'Está bem perto de você'
      : `Chega em ~${estimate.minutes} min · ${formatArrivalDistance(estimate.distanceM)} até ${dest ? dest.name : 'você'}`;
    for (const otherId of others) {
      await notifier.live({
        userId: otherId,
        type: 'FLASH_INVITE',
        title,
        body,
        url: `/now/encontro/${invite.id}`,
        tag: arrivalTag(invite.id, sharerId),
        live: { state: estimate.arrived ? 'arrived' : 'moving', progress: step.progress, quiet: (!step.first || retarget) && !estimate.arrived, untilMs: arrivalUntil(invite, estimate.arrived, now) },
        who: { name: who, ...(profile?.avatarUrl ? { image: profile.avatarUrl } : {}) },
      });
    }
    await this.pushOwnArrival(invite, sharerId, others[0]!, estimate, now, retarget).catch(() => undefined);
  }

  /**
   * No iPhone, quem mostra a chegada também vê quanto falta na tela bloqueada (Live Activity ou aviso), como o aviso
   * fixo com a barra que o Android já mostra. As posições chegam pelo envio em segundo plano do app.
   */
  private async pushOwnArrival(invite: FlashInviteRecord, sharerId: string, otherId: string, estimate: ArrivalEstimate, now: Date, retarget: boolean): Promise<void> {
    const notifier = this.deps.notifier;
    if (!notifier.live) return;
    const tag = ownArrivalTag(invite.id, sharerId);
    const step = this.arrivals.next(tag, estimate, now.getTime());
    if (!step) return;
    const dest = invite.destination;
    const otherName = (await this.deps.users.findProfilesByIds([otherId]))[0]?.username ?? 'seu amigo';
    const place = dest ? dest.name : otherName;
    await notifier.live({
      userId: sharerId,
      type: 'FLASH_INVITE',
      title: estimate.arrived ? 'Você chegou' : `Indo para ${place}`,
      body: estimate.arrived
        ? dest
          ? `Você chegou em ${dest.name}`
          : `Você está bem perto de ${otherName}`
        : `Chega em ~${estimate.minutes} min · ${formatArrivalDistance(estimate.distanceM)} até ${place}`,
      url: `/now/encontro/${invite.id}`,
      tag,
      // Só a chegada toca: a pessoa sabe que saiu, não precisa de som no começo.
      live: { state: estimate.arrived ? 'arrived' : 'moving', progress: step.progress, quiet: !estimate.arrived || retarget, untilMs: arrivalUntil(invite, estimate.arrived, now) },
      who: { name: place },
      iphoneOnly: true,
    });
  }

  /**
   * Quem acompanha pediu para ver de novo a chegada do amigo (botão no NOW, ou voltou ao NOW com a Live Activity
   * fechada no iPhone): manda o aviso de novo, em silêncio, com o progresso de agora (Live Activity no iPhone, aviso fixo
   * no Android, mesmo se tinha ocultado). Nada acontece se o amigo não mostra a chegada, não tem posição ou já chegou.
   */
  async reopenArrival(actorId: string, inviteId: string): Promise<{ reopened: boolean }> {
    const now = this.deps.clock.now();
    const meet = await this.requireMeet(actorId, inviteId, now);
    const invite = meet.root;
    const notifier = this.deps.notifier;
    if (!notifier.live) return { reopened: false };
    const others = meetMembers(meet).filter((id) => id !== actorId);
    const positions = await this.deps.flash.listPositions(invite.id);
    const dest = invite.destination;
    const theirs = positions.find((p) => p.userId === actorId);
    // Sem lugar combinado, só no encontro de dois a chegada é medida até você.
    const target = dest ? { lat: dest.lat, lng: dest.lng } : theirs && others.length === 1 ? { lat: theirs.lat, lng: theirs.lng } : undefined;
    let reopened = false;
    for (const sharerId of others) {
      if (!meetArrival(meet, sharerId)) continue;
      const position = positions.find((p) => p.userId === sharerId);
      if (!position || !target) continue;
      const estimate = estimateArrival(position, target);
      if (estimate.arrived) continue;
      const profile = (await this.deps.users.findProfilesByIds([sharerId]))[0];
      const who = profile?.username ?? 'Seu amigo';
      await notifier.live({
        userId: actorId,
        type: 'FLASH_INVITE',
        title: `${who} está a caminho`,
        body: `Chega em ~${estimate.minutes} min · ${formatArrivalDistance(estimate.distanceM)} até ${dest ? dest.name : 'você'}`,
        url: `/now/encontro/${invite.id}`,
        tag: arrivalTag(invite.id, sharerId),
        live: { state: 'moving', progress: this.arrivals.current(arrivalTag(invite.id, sharerId), estimate), quiet: true, untilMs: invite.expiresAt.getTime(), reopen: true },
        who: { name: who, ...(profile?.avatarUrl ? { image: profile.avatarUrl } : {}) },
        reopen: true,
      });
      reopened = true;
    }
    return { reopened };
  }

  /** Troca o aviso fixo de quem acompanhava por um aviso final (o Android tira o fixo; o iPhone troca o texto). */
  private async stopArrival(meet: Meet, sharerId: string, body: string): Promise<void> {
    const invite = meet.root;
    this.arrivals.forget(arrivalTag(invite.id, sharerId));
    this.arrivals.forget(ownArrivalTag(invite.id, sharerId));
    const notifier = this.deps.notifier;
    if (!notifier.live) return;
    await notifier
      .live({
        userId: sharerId,
        type: 'FLASH_INVITE',
        title: 'Sua chegada',
        body,
        url: `/now/encontro/${invite.id}`,
        tag: ownArrivalTag(invite.id, sharerId),
        live: { state: 'stopped', progress: 0, quiet: true, untilMs: invite.expiresAt.getTime() },
        iphoneOnly: true,
      })
      .catch(() => undefined);
    const who = (await this.deps.users.findProfilesByIds([sharerId]))[0]?.username ?? 'Seu amigo';
    const watchers = [...new Set([invite.fromUserId, invite.toUserId, ...meet.joins.map((j) => j.toUserId)])].filter((id) => id !== sharerId);
    for (const otherId of watchers) {
      await notifier.live({
        userId: otherId,
        type: 'FLASH_INVITE',
        title: who,
        body,
        url: `/now/encontro/${invite.id}`,
        tag: arrivalTag(invite.id, sharerId),
        live: { state: 'stopped', progress: 0, quiet: true, untilMs: invite.expiresAt.getTime() },
      });
    }
  }

  async listInvites(actorId: string): Promise<InvitesOverview> {
    const { flash, users, clock } = this.deps;
    const now = clock.now();
    const all = await flash.listOpenInvitesFor(actorId, now);
    // Convite esperando aprovação ainda não chegou para quem foi chamado. Quem saiu de um encontro não o vê mais.
    // Quem chamou alguém para o encontro participa dele pelo próprio lugar no encontro, não pelo convite que mandou.
    const open = all.filter(
      (i) =>
        !(i.awaitingApproval && i.toUserId === actorId) &&
        !(i.status === 'ACCEPTED' && i.meetId && i.fromUserId === actorId) &&
        !(i.status === 'ACCEPTED' && !i.meetId && ((i.fromUserId === actorId && i.fromLeft) || (i.toUserId === actorId && i.toLeft))),
    );
    // Encontros em grupo: o de quem entrou depois aparece pelo encontro (o convite que o começou).
    const meets = new Map<string, Meet>();
    for (const invite of open) {
      const rootId = invite.meetId ?? (invite.status === 'ACCEPTED' ? invite.id : undefined);
      if (!rootId || meets.has(rootId)) continue;
      if (invite.meetId && invite.status === 'PENDING' && invite.toUserId !== actorId) continue;
      const root = invite.meetId ? await flash.getInvite(invite.meetId) : invite;
      if (root && root.status === 'ACCEPTED' && root.expiresAt > now) meets.set(rootId, await this.loadMeet(root, now));
    }
    const memberIds = [...meets.values()].flatMap((m) => meetMembers(m));
    const otherIds = open.map((i) => (i.fromUserId === actorId ? i.toUserId : i.fromUserId));
    const profiles = new Map((await users.findProfilesByIds([...new Set([...otherIds, ...memberIds])])).map((p) => [p.userId, p] as const));
    const meetOf = (meet: Meet) => ({ id: meet.root.id, members: meetMembers(meet).filter((id) => id !== actorId).flatMap((id) => { const p = profiles.get(id); return p ? [toPublicProfile({ ...p, bio: null })] : []; }) });

    const overview: InvitesOverview = { received: [], sent: [], matches: [] };
    const seenMeets = new Set<string>();
    for (const invite of open) {
      const profile = profiles.get(invite.fromUserId === actorId ? invite.toUserId : invite.fromUserId);
      if (!profile) continue;
      if (invite.status === 'ACCEPTED') {
        const meet = meets.get(invite.meetId ?? invite.id);
        if (!meet) continue;
        if (seenMeets.has(meet.root.id)) continue;
        seenMeets.add(meet.root.id);
        if (!isGroupMeet(meet)) {
          overview.matches.push(this.inviteView(invite, actorId, profile));
          continue;
        }
        const group = meetOf(meet);
        const first = meetMembers(meet).find((id) => id !== actorId);
        const firstProfile = first ? profiles.get(first) : undefined;
        if (!firstProfile) continue;
        overview.matches.push({ ...this.inviteView({ ...meet.root, status: 'ACCEPTED' }, actorId, firstProfile), id: meet.root.id, expiresAt: meet.root.expiresAt.toISOString(), meet: group });
        continue;
      }
      const view = this.inviteView(invite, actorId, profile);
      if (invite.toUserId === actorId) {
        const meet = invite.meetId ? meets.get(invite.meetId) : undefined;
        if (invite.meetId && !meet) continue;
        overview.received.push(meet ? { ...view, meet: meetOf(meet) } : view);
      } else overview.sent.push(view);
    }
    if (overview.received.length > 0) {
      const busy = await this.acceptedCommitments(actorId, open, profiles);
      for (const view of overview.received) view.conflicts = busy.filter((c) => !(c.kind === 'NOW' && c.withName === view.other.username));
    }
    return overview;
  }

  /**
   * O que você já aceitou e acontece durante o seu "agora" (até o NOW acabar): encontros do NOW em andamento com
   * outras pessoas e encontros de evento confirmados. Serve para avisar, no convite recebido, dia e horário do choque.
   */
  private async acceptedCommitments(actorId: string, open: FlashInviteRecord[], profiles: Map<string, { username: string }>): Promise<InviteConflict[]> {
    const { flash, meetups, users, clock } = this.deps;
    const now = clock.now();
    const session = await flash.findActiveSession(actorId, now);
    const windowEnd = session ? session.expiresAt.getTime() : now.getTime() + CONFLICT_WINDOW_FALLBACK_MS;
    const out: InviteConflict[] = [];
    for (const match of open) {
      if (match.status !== 'ACCEPTED') continue;
      const otherId = match.fromUserId === actorId ? match.toUserId : match.fromUserId;
      out.push({ kind: 'NOW', title: match.destination?.name ?? null, withName: profiles.get(otherId)?.username ?? null, startsAt: (match.respondedAt ?? match.createdAt).toISOString(), endsAt: match.expiresAt.toISOString() });
    }
    const confirmed = (await meetups.listForUser(actorId, 50)).filter((m) => {
      if (m.status !== 'ACTIVE' || m.endsAt.getTime() <= now.getTime() || m.startsAt.getTime() >= windowEnd) return false;
      return m.organizerId === actorId || m.participants.some((p) => p.userId === actorId && p.status === 'CONFIRMED');
    });
    const organizers = new Map((await users.findProfilesByIds([...new Set(confirmed.map((m) => m.organizerId))])).map((p) => [p.userId, p.username] as const));
    for (const m of confirmed) {
      out.push({ kind: 'MEETUP', title: m.title, withName: m.organizerId === actorId ? null : (organizers.get(m.organizerId) ?? null), startsAt: m.startsAt.toISOString(), endsAt: m.endsAt.toISOString() });
    }
    return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  /** Atualiza a sua posição num encontro aceito. Só a última posição é guardada, sem histórico. */
  async shareLocation(actorId: string, inviteId: string, input: { lat?: unknown; lng?: unknown; accuracyM?: unknown }): Promise<{ ok: true }> {
    const lat = parseCoordinate(input.lat, 'lat', 90);
    const lng = parseCoordinate(input.lng, 'lng', 180);
    let accuracyM: number | null = null;
    if (input.accuracyM !== undefined && input.accuracyM !== null) {
      if (typeof input.accuracyM !== 'number' || !Number.isFinite(input.accuracyM) || input.accuracyM < 0 || input.accuracyM > 100_000) {
        throw validationError('Precisão inválida', { accuracyM: 'Precisão inválida' });
      }
      accuracyM = input.accuracyM;
    }
    const now = this.deps.clock.now();
    const meet = await this.requireMeet(actorId, inviteId, now);
    const invite = meet.root;
    const position = fuzzIfApprox({ inviteId: invite.id, userId: actorId, lat, lng, accuracyM, updatedAt: now }, meetApprox(meet, actorId));
    await this.deps.flash.upsertPosition(position);
    // Falha no aviso de chegada nunca atrapalha o envio da posição.
    if (meetArrival(meet, actorId)) await this.pushArrival(meet, position, now).catch(() => undefined);
    // Sem lugar combinado (só no encontro de dois), a chegada do outro é medida até você: quando você se move, a dele muda junto.
    const others = meetMembers(meet).filter((id) => id !== actorId);
    const otherId = others[0];
    if (!invite.destination && others.length === 1 && otherId && meetArrival(meet, otherId)) {
      const theirs = (await this.deps.flash.listPositions(invite.id)).find((p) => p.userId === otherId);
      if (theirs) await this.pushArrival(meet, theirs, now).catch(() => undefined);
    }
    return { ok: true };
  }

  /** Troca, durante o encontro, entre mostrar a posição exata ou só a aproximada. A já guardada é ajustada na hora. */
  async setPrecision(actorId: string, inviteId: string, approx: unknown): Promise<{ approx: boolean }> {
    if (typeof approx !== 'boolean') throw validationError('Escolha inválida', { approx: 'Use true ou false' });
    const { flash, clock } = this.deps;
    const now = clock.now();
    const meet = await this.requireMeet(actorId, inviteId, now);
    const row = rowOf(meet, actorId)!;
    // Posição aproximada não combina com a chegada ao vivo: ela é desligada junto.
    const changed: FlashInviteRecord = row.fromUserId === actorId ? { ...row, fromApprox: approx } : { ...row, toApprox: approx };
    const stopsArrival = approx && arrivalFor(row, actorId);
    const saved = stopsArrival ? withArrival(changed, actorId, false) : changed;
    await flash.saveInvite(saved);
    if (stopsArrival) await this.stopArrival(withRow(meet, saved), actorId, 'Parou de mostrar a chegada').catch(() => undefined);
    if (approx) {
      const mine = (await flash.listPositions(meet.root.id)).find((p) => p.userId === actorId);
      if (mine) await flash.upsertPosition(fuzzIfApprox(mine, true));
    }
    return { approx };
  }

  /** O encontro: quem é a outra pessoa e a última posição de cada um (a dela só aparece porque ela aceitou). */
  async getMatch(actorId: string, inviteId: string): Promise<MatchView> {
    const { flash, users, clock } = this.deps;
    const now = clock.now();
    const meet = await this.requireMeet(actorId, inviteId, now);
    let invite = meet.root;
    const group = isGroupMeet(meet);
    const others = meetMembers(meet).filter((id) => id !== actorId);
    const otherId = others[0]!;
    const profiles = new Map((await users.findProfilesByIds([...others, ...meet.pending.flatMap((p) => [p.toUserId, p.fromUserId])])).map((p) => [p.userId, p] as const));
    const profile = profiles.get(otherId);
    if (!profile) throw notFound('Encontro não encontrado ou encerrado');
    const conversationId = group && invite.groupConversationId ? invite.groupConversationId : (await this.deps.conversations.getOrCreateDirect(actorId, otherId, this.deps.ids.next(), now)).id;
    if (!invite.destination && !group) {
      invite = await this.destinationFromChat(invite, conversationId, now);
      meet.root = invite;
    }

    const positions = await flash.listPositions(invite.id);
    const view = (p: FlashPositionRecord | undefined): PositionView | null =>
      p
        ? {
            lat: p.lat,
            lng: p.lng,
            accuracyM: p.accuracyM,
            updatedAt: p.updatedAt.toISOString(),
            stale: now.getTime() - p.updatedAt.getTime() > POSITION_STALE_SECONDS * 1000,
          }
        : null;
    const members: MeetMemberView[] = others.flatMap((id) => {
      const p = profiles.get(id);
      return p ? [{ profile: toPublicProfile(p), position: view(positions.find((x) => x.userId === id)), approx: meetApprox(meet, id), arrival: meetArrival(meet, id) }] : [];
    });
    const pending: MeetPendingView[] = meet.pending.flatMap((p) => {
      const guest = profiles.get(p.toUserId);
      if (!guest) return [];
      return [
        {
          inviteId: p.id,
          profile: toPublicProfile(guest),
          invitedByMe: p.fromUserId === actorId,
          invitedByName: profiles.get(p.fromUserId)?.username ?? '',
          expiresAt: p.expiresAt.toISOString(),
          awaitingApproval: p.awaitingApproval === true,
          needsMyApproval: p.awaitingApproval === true && p.fromUserId !== actorId && !(p.approvedBy ?? []).includes(actorId),
        },
      ];
    });
    return {
      inviteId: invite.id,
      other: toPublicProfile(profile),
      expiresAt: invite.expiresAt.toISOString(),
      startedAt: (invite.respondedAt ?? invite.createdAt).toISOString(),
      now: now.toISOString(),
      me: view(positions.find((p) => p.userId === actorId)),
      them: view(positions.find((p) => p.userId === otherId)),
      conversationId,
      destination: invite.destination
        ? { name: invite.destination.name, lat: invite.destination.lat, lng: invite.destination.lng, chosenByMe: invite.destination.chosenById === actorId, chosenAt: invite.destination.chosenAt.toISOString() }
        : null,
      meApprox: meetApprox(meet, actorId),
      themApprox: meetApprox(meet, otherId),
      meArrival: meetArrival(meet, actorId),
      themArrival: meetArrival(meet, otherId),
      meetAt: invite.meetAt ? { at: invite.meetAt.at.toISOString(), byMe: invite.meetAt.by === actorId, confirmed: invite.meetAt.confirmedAt !== null } : null,
      members,
      pending,
      startedByMe: invite.fromUserId === actorId,
      requireApproval: invite.requireApproval === true,
      canInvite: others.length + 1 + meet.pending.length < MEET_MAX_PEOPLE,
    };
  }

  /**
   * "Consigo chegar às 19:30": um dos dois marca (ou troca) a hora do encontro. O outro é avisado e pode aceitar ou
   * propor outra; sem resposta, a hora vale. Se a hora fica perto ou depois do fim, o encontro estica para durar até
   * {@link MEET_AT_GRACE_MINUTES} minutos depois dela. `at` nulo tira a hora (o encontro volta a ser "agora").
   */
  async proposeMeetAt(actorId: string, inviteId: string, input: { at?: unknown }): Promise<{ ok: true }> {
    const { notifier, users, clock } = this.deps;
    const now = clock.now();
    const meet = await this.requireMeet(actorId, inviteId, now);
    const invite = meet.root;
    if (input.at === null) {
      await this.saveRoot(meet, { ...invite, meetAt: null });
      return { ok: true };
    }
    const at = typeof input.at === 'string' ? new Date(input.at) : undefined;
    if (!at || Number.isNaN(at.getTime())) throw validationError('Hora inválida', { at: 'Escolha a hora do encontro' });
    if (at.getTime() < now.getTime() - MINUTE_MS) throw validationError('Hora inválida', { at: 'Escolha uma hora que ainda não passou' });
    if (at.getTime() > now.getTime() + MEET_AT_MAX_AHEAD_MINUTES * MINUTE_MS) throw validationError('Hora inválida', { at: `Dá para marcar até ${MEET_AT_MAX_AHEAD_MINUTES / 60} horas para frente` });
    const minEnd = new Date(at.getTime() + MEET_AT_GRACE_MINUTES * MINUTE_MS);
    const saved: FlashInviteRecord = { ...invite, meetAt: { at, by: actorId, confirmedAt: null }, expiresAt: invite.expiresAt < minEnd ? minEnd : invite.expiresAt };
    await this.saveRoot(meet, saved);
    const who = (await users.findProfilesByIds([actorId]))[0]?.username ?? 'Alguém';
    for (const otherId of meetMembers(meet).filter((id) => id !== actorId)) {
      await notifier.notify({ userId: otherId, type: 'FLASH_INVITE', title: `${who} consegue chegar às ${clockLabel(at)}`, body: 'Toque para aceitar a hora ou propor outra', url: `/now/encontro/${invite.id}`, dedupeKey: `flash-meet-at:${invite.id}`, actorId });
    }
    return { ok: true };
  }

  /** Grava o encontro; se o fim mudou, quem entrou depois acompanha (o convite de entrada acaba junto com o encontro). */
  private async saveRoot(meet: Meet, root: FlashInviteRecord): Promise<void> {
    await this.deps.flash.saveInvite(root);
    if (root.expiresAt.getTime() !== meet.root.expiresAt.getTime()) {
      for (const j of meet.joins) await this.deps.flash.saveInvite({ ...j, expiresAt: root.expiresAt });
    }
    meet.root = root;
  }

  /** O outro aceita a hora proposta: a partir dela o encontro começa a contar. Quem propôs é avisado. */
  async confirmMeetAt(actorId: string, inviteId: string): Promise<{ ok: true }> {
    const { flash, notifier, users, clock } = this.deps;
    const now = clock.now();
    const invite = await this.requireAcceptedMatch(actorId, inviteId, now);
    const meet = invite.meetAt;
    if (!meet) throw conflict('Ninguém marcou hora para este encontro');
    if (meet.by === actorId) throw conflict('Quem aceita a hora é a outra pessoa');
    if (meet.confirmedAt) return { ok: true };
    await flash.saveInvite({ ...invite, meetAt: { ...meet, confirmedAt: now } });
    const who = (await users.findProfilesByIds([actorId]))[0]?.username ?? 'Alguém';
    await notifier.notify({ userId: meet.by, type: 'FLASH_INVITE', title: `${who} topou às ${clockLabel(meet.at)}`, body: 'O encontro está marcado', url: `/now/encontro/${invite.id}`, dedupeKey: `flash-meet-at-ok:${invite.id}`, actorId });
    return { ok: true };
  }

  /** Um dos dois escolhe (ou troca) o lugar do encontro. O outro é avisado e pode escolher outro. */
  async chooseDestination(actorId: string, inviteId: string, input: { name?: unknown; lat?: unknown; lng?: unknown }): Promise<{ ok: true }> {
    const { flash, notifier, users, clock } = this.deps;
    const now = clock.now();
    const meet = await this.requireMeet(actorId, inviteId, now);
    const invite = meet.root;
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name === '' || name.length > DESTINATION_NAME_MAX || CONTROL_CHARS_RE.test(name)) throw validationError('Nome do lugar inválido', { name: `Informe o nome do lugar (até ${DESTINATION_NAME_MAX} letras)` });
    const lat = parseCoordinate(input.lat, 'lat', 90);
    const lng = parseCoordinate(input.lng, 'lng', 180);
    // Só lugares perto de quem está no encontro: impede mandar os outros para qualquer ponto do mapa.
    const positions = await flash.listPositions(invite.id);
    const known = positions.map((p) => ({ lat: p.lat, lng: p.lng }));
    if (known.length === 2) {
      const mid = midpoint(known[0]!, known[1]!);
      if (distanceMeters(mid, { lat, lng }) > DESTINATION_MAX_FROM_MID_M + distanceMeters(known[0]!, known[1]!) / 2) throw validationError('Lugar longe demais', { lat: 'Escolha um lugar perto dos dois' });
    } else if (known.length === 1 && distanceMeters(known[0]!, { lat, lng }) > DESTINATION_MAX_FROM_MID_M) {
      throw validationError('Lugar longe demais', { lat: 'Escolha um lugar perto dos dois' });
    } else if (known.length > 2) {
      const center = { lat: known.reduce((s, p) => s + p.lat, 0) / known.length, lng: known.reduce((s, p) => s + p.lng, 0) / known.length };
      const spread = Math.max(...known.map((p) => distanceMeters(center, p)));
      if (distanceMeters(center, { lat, lng }) > DESTINATION_MAX_FROM_MID_M + spread) throw validationError('Lugar longe demais', { lat: 'Escolha um lugar perto de todos' });
    }
    const saved: FlashInviteRecord = { ...invite, destination: { name, lat, lng, chosenById: actorId, chosenAt: now } };
    await flash.saveInvite(saved);
    await this.retargetArrivals(withRow(meet, saved), now);
    const who = (await users.findProfilesByIds([actorId]))[0]?.username ?? 'Alguém';
    for (const otherId of meetMembers(meet).filter((id) => id !== actorId)) {
      await notifier.notify({ userId: otherId, type: 'FLASH_INVITE', title: `${who} escolheu um lugar`, body: name, url: `/now/encontro/${invite.id}`, dedupeKey: `flash-destination:${invite.id}:${name}`, actorId });
    }
    return { ok: true };
  }

  /**
   * Sugestão de local aceita no chat: vira o lugar do encontro NOW ativo entre os dois, se houver.
   * Os dois já concordaram na conversa, então não passa pela trava de distância nem manda outro aviso.
   */
  async destinationAgreedInChat(actorId: string, otherId: string, place: { name: string; lat: number; lng: number }): Promise<void> {
    const now = this.deps.clock.now();
    const invite = await this.activeMatchWith(actorId, otherId, now);
    if (!invite) return;
    const name = place.name.trim().slice(0, DESTINATION_NAME_MAX);
    if (name === '') return;
    const saved: FlashInviteRecord = { ...invite, destination: { name, lat: place.lat, lng: place.lng, chosenById: actorId, chosenAt: now } };
    await this.deps.flash.saveInvite(saved);
    await this.retargetArrivals({ root: saved, joins: [], pending: [] }, now);
  }

  /** O aceite foi cancelado no chat: se o lugar do encontro ainda for aquele, ele sai. */
  async destinationWithdrawnInChat(actorId: string, otherId: string, place: { lat: number; lng: number }): Promise<void> {
    const now = this.deps.clock.now();
    const invite = await this.activeMatchWith(actorId, otherId, now);
    const dest = invite?.destination;
    if (!invite || !dest || Math.abs(dest.lat - place.lat) > 1e-6 || Math.abs(dest.lng - place.lng) > 1e-6) return;
    const saved: FlashInviteRecord = { ...invite, destination: null };
    await this.deps.flash.saveInvite(saved);
    await this.retargetArrivals({ root: saved, joins: [], pending: [] }, now);
  }

  /**
   * Encontro sem lugar, mas com uma sugestão aceita no chat depois do aceite do convite (ex.: aceita antes de o
   * aceite no chat passar a gravar o lugar): o lugar aceito vira o do encontro, e fica gravado.
   */
  private async destinationFromChat(invite: FlashInviteRecord, conversationId: string, now: Date): Promise<FlashInviteRecord> {
    const since = invite.respondedAt ?? invite.createdAt;
    const recent = await this.deps.conversations.listMessages(conversationId, 100, undefined, [], since);
    const agreed = [...recent].reverse().find((m) => m.kind === 'SUGGESTION' && m.response === 'ACCEPTED' && !m.deletedAt && m.suggestion);
    if (!agreed?.suggestion) return invite;
    const name = agreed.suggestion.venueName.trim().slice(0, DESTINATION_NAME_MAX);
    const responder = agreed.senderId === invite.fromUserId ? invite.toUserId : invite.fromUserId;
    const saved: FlashInviteRecord = { ...invite, destination: { name, lat: agreed.suggestion.lat, lng: agreed.suggestion.lng, chosenById: responder, chosenAt: agreed.respondedAt ?? now } };
    await this.deps.flash.saveInvite(saved);
    await this.retargetArrivals({ root: saved, joins: [], pending: [] }, now);
    return saved;
  }

  /** Tirar o lugar do encontro também desfaz o aceite no chat, para o lugar não voltar sozinho. */
  private async withdrawChatAgreement(invite: FlashInviteRecord, actorId: string, now: Date): Promise<void> {
    const dest = invite.destination;
    if (!dest) return;
    const otherId = invite.fromUserId === actorId ? invite.toUserId : invite.fromUserId;
    const conversationId = (await this.deps.conversations.getOrCreateDirect(actorId, otherId, this.deps.ids.next(), now)).id;
    const recent = await this.deps.conversations.listMessages(conversationId, 100, undefined, [], invite.respondedAt ?? invite.createdAt);
    for (const m of recent) {
      if (m.kind === 'SUGGESTION' && m.response === 'ACCEPTED' && m.suggestion && Math.abs(m.suggestion.lat - dest.lat) < 1e-6 && Math.abs(m.suggestion.lng - dest.lng) < 1e-6) {
        await this.deps.conversations.clearSuggestionResponse(m.id, 'ACCEPTED');
      }
    }
  }

  /** Encontro de dois (nunca o em grupo) em andamento entre as duas pessoas: o lugar combinado na conversa direta vale para ele. */
  private async activeMatchWith(actorId: string, otherId: string, now: Date): Promise<FlashInviteRecord | undefined> {
    const open = await this.deps.flash.listOpenInvitesFor(actorId, now);
    const found = open.find((i) => !i.meetId && i.status === 'ACCEPTED' && i.expiresAt > now && (i.fromUserId === otherId || i.toUserId === otherId));
    if (!found || isGroupMeet(await this.loadMeet(found, now))) return undefined;
    return found;
  }

  /** Tira o lugar escolhido (qualquer um dos dois). */
  async clearDestination(actorId: string, inviteId: string): Promise<{ ok: true }> {
    const now = this.deps.clock.now();
    const meet = await this.requireMeet(actorId, inviteId, now);
    const invite = meet.root;
    if (!isGroupMeet(meet)) await this.withdrawChatAgreement(invite, actorId, now);
    const saved: FlashInviteRecord = { ...invite, destination: null };
    await this.deps.flash.saveInvite(saved);
    await this.retargetArrivals(withRow(meet, saved), now);
    return { ok: true };
  }

  /**
   * O lugar mudou (ou saiu): quem está mostrando a chegada passa a ir para o novo alvo (o lugar, ou a outra pessoa).
   * A barra recomeça do zero e o aviso do amigo troca na hora, em silêncio, sem esperar a próxima posição.
   */
  private async retargetArrivals(meet: Meet, now: Date): Promise<void> {
    const invite = meet.root;
    const sharers = meetMembers(meet).filter((id) => meetArrival(meet, id));
    if (sharers.length === 0) return;
    const positions = await this.deps.flash.listPositions(invite.id);
    for (const id of sharers) {
      this.arrivals.forget(arrivalTag(invite.id, id));
      const position = positions.find((p) => p.userId === id);
      if (position) await this.pushArrival(meet, position, now, true).catch(() => undefined);
    }
  }

  /** Rota de cada um (da última posição dele) até o lugar escolhido. Sem lugar escolhido, não há rota. */
  async routes(actorId: string, inviteId: string, mode: unknown): Promise<RoutesView> {
    const m: 'foot' | 'driving' = mode === 'driving' ? 'driving' : 'foot';
    const meet = await this.requireMeet(actorId, inviteId, this.deps.clock.now());
    const invite = meet.root;
    const dest = invite.destination;
    if (!dest) throw conflict('Escolham um lugar primeiro');
    const otherId = meetMembers(meet).find((id) => id !== actorId)!;
    const positions = await this.deps.flash.listPositions(invite.id);
    const one = async (userId: string): Promise<RoutesView['me']> => {
      const p = positions.find((x) => x.userId === userId);
      if (!p) return null;
      const from = { lat: p.lat, lng: p.lng };
      const to = { lat: dest.lat, lng: dest.lng };
      const found: RouteResult | undefined = await this.deps.routes?.route(from, to, m).catch(() => undefined);
      if (found) return { distanceM: Math.round(found.distanceM), durationS: Math.round(found.durationS), line: found.line };
      // Sem serviço de rotas: distância em linha reta e tempo estimado (4,8 km/h a pé; 30 km/h de carro).
      const straight = distanceMeters(from, to);
      return { distanceM: Math.round(straight), durationS: Math.round(straight / (m === 'foot' ? 1.33 : 8.33)), line: null };
    };
    return { mode: m, me: await one(actorId), them: await one(otherId) };
  }

  /** Para as sugestões: as duas últimas posições do encontro (uso interno do núcleo, nunca vai para a API). */
  async positionsForMatch(actorId: string, inviteId: string): Promise<{ me: FlashPositionRecord | undefined; them: FlashPositionRecord | undefined; otherId: string }> {
    const meet = await this.requireMeet(actorId, inviteId, this.deps.clock.now());
    const others = meetMembers(meet).filter((id) => id !== actorId);
    const positions = await this.deps.flash.listPositions(meet.root.id);
    // No grupo, "entre vocês" é entre você e quem já mandou a posição (o primeiro deles).
    const otherId = others.find((id) => positions.some((p) => p.userId === id)) ?? others[0]!;
    return { me: positions.find((p) => p.userId === actorId), them: positions.find((p) => p.userId === otherId), otherId };
  }

  /** Faxina periódica (chamada por um agendador na camada HTTP). */
  async purgeExpired(): Promise<{ invites: number; positions: number; removed: number }> {
    return this.deps.flash.purgeExpired(this.deps.clock.now());
  }

  private async requireActive(userId: string, now: Date): Promise<FlashSessionRecord> {
    const session = await this.deps.flash.findActiveSession(userId, now);
    if (!session) throw forbidden('Ligue seu NOW primeiro');
    return session;
  }

  private async requireAcceptedMatch(actorId: string, inviteId: string, now: Date): Promise<FlashInviteRecord> {
    return (await this.requireMeet(actorId, inviteId, now)).root;
  }

  /** Lê o encontro: o convite que o começou, quem entrou depois e quem foi chamado e ainda não respondeu. */
  private async loadMeet(root: FlashInviteRecord, now: Date): Promise<Meet> {
    const rows = root.status === 'ACCEPTED' ? await this.deps.flash.listMeetInvites(root.id) : [];
    return {
      root,
      joins: rows.filter((r) => r.status === 'ACCEPTED'),
      pending: rows.filter((r) => r.status === 'PENDING' && r.expiresAt > now),
    };
  }

  /**
   * O encontro em andamento de que você faz parte. Aceita o id do encontro ou o do seu convite de entrada. Um bloqueio
   * que escapou da limpeza encerra o encontro de dois; no grupo, tira quem entrou por último entre as duas pessoas.
   */
  private async requireMeet(actorId: string, inviteId: string, now: Date): Promise<Meet> {
    const { flash, blocks } = this.deps;
    const gone = () => notFound('Encontro não encontrado ou encerrado');
    let root = await flash.getInvite(inviteId);
    if (root?.meetId) root = root.toUserId === actorId || root.fromUserId === actorId ? await flash.getInvite(root.meetId) : undefined;
    if (!root || root.meetId || root.status !== 'ACCEPTED' || root.expiresAt <= now) throw gone();
    let meet = await this.loadMeet(root, now);
    if (!meetMembers(meet).includes(actorId)) throw gone();
    for (const otherId of meetMembers(meet).filter((id) => id !== actorId)) {
      if (!(await blocks.existsEitherWay(actorId, otherId))) continue;
      if (!isGroupMeet(meet)) {
        await flash.saveInvite({ ...root, status: 'ENDED', endedAt: now });
        await this.closeMeetInvites(root.id, now);
        throw gone();
      }
      const mine = meet.joins.find((j) => j.toUserId === actorId);
      const theirs = meet.joins.find((j) => j.toUserId === otherId);
      const later = mine && theirs ? ((mine.respondedAt?.getTime() ?? 0) >= (theirs.respondedAt?.getTime() ?? 0) ? actorId : otherId) : theirs ? otherId : actorId;
      await this.removeMember(meet, later, now);
      const fresh = await flash.getInvite(root.id);
      if (!fresh || fresh.status !== 'ACCEPTED') throw gone();
      meet = await this.loadMeet(fresh, now);
      if (!meetMembers(meet).includes(actorId)) throw gone();
    }
    return meet;
  }

  private directionOf(invite: FlashInviteRecord, actorId: string): InviteDirection {
    if (invite.status === 'ACCEPTED') return 'MATCHED';
    return invite.fromUserId === actorId ? 'SENT' : 'RECEIVED';
  }

  private inviteView(invite: FlashInviteRecord, actorId: string, other: { userId: string; username: string; displayName: string; avatarUrl: string | null; isPrivate: boolean }): InviteView {
    return {
      id: invite.id,
      direction: this.directionOf(invite, actorId),
      other: toPublicProfile({ ...other, bio: null }),
      createdAt: invite.createdAt.toISOString(),
      expiresAt: invite.expiresAt.toISOString(),
      ...(invite.place ? { place: invite.place } : {}),
    };
  }
}

/** Depois do "chegou", o aviso fica na tela só este tempo (como o "pedido entregue" dos apps de entrega). */
export const ARRIVED_LINGER_MS = 10 * 60_000;

/** Até quando o aviso da chegada vale: o fim do encontro, ou 10 minutos depois do "chegou" (o que vier antes). */
function arrivalUntil(invite: FlashInviteRecord, arrived: boolean, now: Date): number {
  const end = invite.expiresAt.getTime();
  return arrived ? Math.min(end, now.getTime() + ARRIVED_LINGER_MS) : end;
}

/** "19:30" no horário de Brasília (o aviso sai do servidor, sem o fuso do aparelho). */
function clockLabel(at: Date): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: DEFAULT_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
}
