import { conflict, forbidden, notFound, validationError } from './errors.ts';
import { distanceMeters, type LatLng } from './geo.ts';
import type { CoreDeps } from './ports.ts';
import type { PublicProfile, RaceRecord, RaceRunnerRecord, RaceRunnerStatus, RaceStatus } from './types.ts';
import { toPublicProfile } from './types.ts';

/**
 * Corrida até o evento, no chat do grupo de um evento particular.
 *
 * Como funciona: alguém do grupo propõe (liga a localização), os outros entram (também ligam a localização) e quem
 * propôs dá a largada assim que pelo menos uma pessoa entrou. Durante a corrida cada um vê a distância de todo mundo
 * até o lugar do evento numa barrinha; ganha quem chegar primeiro. Quando todo mundo chegou (ou desistiu), aparece o
 * ranking. As regras abaixo estão também no histórico de corridas do app; mudar um número aqui muda para todos.
 *
 *  - Só em evento criado por uma pessoa, particular, não cancelado, com lugar (local do AskouT ou endereço que dá para
 *    achar no mapa) e dentro da janela: de RACE_OPENS_BEFORE_MS antes do início até o fim do evento.
 *  - Só quem está no grupo do evento. Cada pessoa corre uma vez por grupo de evento por dia (horário de Brasília);
 *    o grupo pode ter várias corridas no mesmo dia.
 *  - Quem já está a menos de RACE_MIN_START_M do evento não propõe nem entra (já chegou).
 *  - Entrar só antes da largada. Proposta sem largada em RACE_PROPOSAL_TTL_MS é cancelada (e libera o dia de todos).
 *  - Chegou: a até RACE_ARRIVED_M do lugar, com a precisão do GPS de até RACE_MAX_ACCURACY_M. Posição que daria uma
 *    aproximação mais rápida que RACE_MAX_SPEED_MPS é ignorada (GPS falso ou salto do sinal).
 *  - Empate: quem chega no mesmo segundo divide a posição.
 *  - Desistir: conta como último lugar. Desclassificado (não chegou até encerrarem): não conta vitória nem derrota.
 *  - Encerrar antes de todos chegarem: passado o tempo esperado (a maior distância de largada de quem ainda corre,
 *    em tempo de trajeto, × RACE_END_FACTOR + RACE_END_GRACE_MS), quem propôs pode encerrar se já chegou. Se quem
 *    propôs ainda não chegou, qualquer um que já chegou pode encerrar RACE_END_GRACE_MS depois disso. Quem ainda
 *    corria fica desclassificado. Em RACE_MAX_MS depois da largada a corrida acaba sozinha.
 *  - Os outros veem só a distância e a barra, nunca a posição. O servidor também não guarda a posição, só a distância.
 *  - Troféus: RACE_WINS_GOAL vitórias ("Foguete") e último lugar em RACE_LAST_GOAL eventos diferentes ("Atrasadinho").
 *    Só contam corridas acabadas com pelo menos duas pessoas no resultado (chegou ou desistiu).
 */

export const RACE_OPENS_BEFORE_MS = 2 * 3_600_000;
/** Evento sem horário de fim: a janela fecha tantas horas depois do início. */
export const RACE_DEFAULT_EVENT_MS = 6 * 3_600_000;
export const RACE_MIN_START_M = 300;
export const RACE_ARRIVED_M = 80;
export const RACE_MAX_ACCURACY_M = 100;
/** 150 km/h: mais rápido que isso, chegando perto do evento, não é gente indo para uma festa. */
export const RACE_MAX_SPEED_MPS = 150 / 3.6;
export const RACE_PROPOSAL_TTL_MS = 30 * 60_000;
export const RACE_END_FACTOR = 1.5;
export const RACE_END_GRACE_MS = 15 * 60_000;
export const RACE_MAX_MS = 4 * 3_600_000;
export const RACE_WINS_GOAL = 5;
export const RACE_LAST_GOAL = 10;
/** Sem posição nova há este tempo: a barra mostra "sem sinal". */
export const RACE_STALE_MS = 2 * 60_000;
export const RACE_HISTORY_LIMIT = 100;
const RACE_TIME_ZONE = 'America/Sao_Paulo';
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: RACE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Dia (AAAA-MM-DD) no horário de Brasília. */
export function raceDay(at: Date): string {
  return dayFormat.format(at);
}

/** Minutos de trajeto esperados para uma distância em linha reta (as mesmas contas da chegada ao vivo do NOW). */
export function expectedMinutes(distanceM: number): number {
  if (distanceM <= RACE_ARRIVED_M) return 0;
  const path = distanceM * 1.3;
  return Math.max(1, Math.ceil(path / (distanceM <= 2000 ? 80 : 417)));
}

/** 0 na largada, 100 na chegada. */
export function raceProgress(startM: number, nowM: number): number {
  if (startM <= RACE_ARRIVED_M || nowM <= RACE_ARRIVED_M) return 100;
  const p = 1 - (nowM - RACE_ARRIVED_M) / (startM - RACE_ARRIVED_M);
  return Math.round(Math.min(1, Math.max(0, p)) * 100);
}

/**
 * Posições do resultado: quem chegou, pela hora (mesmo segundo divide a posição: 1, 1, 3); depois quem desistiu,
 * todos na posição seguinte. Desclassificado fica sem posição.
 */
export function rankRunners(runners: Pick<RaceRunnerRecord, 'userId' | 'status' | 'arrivedAt'>[]): Map<string, number> {
  const places = new Map<string, number>();
  const arrived = runners.filter((r) => r.status === 'ARRIVED' && r.arrivedAt).sort((a, b) => (a.arrivedAt as Date).getTime() - (b.arrivedAt as Date).getTime());
  let lastSecond: number | undefined;
  let lastPlace = 0;
  arrived.forEach((r, index) => {
    const second = Math.floor((r.arrivedAt as Date).getTime() / 1000);
    const place = second === lastSecond ? lastPlace : index + 1;
    places.set(r.userId, place);
    lastSecond = second;
    lastPlace = place;
  });
  const gaveUpPlace = arrived.length + 1;
  for (const r of runners) if (r.status === 'GAVE_UP') places.set(r.userId, gaveUpPlace);
  return places;
}

/** Quando dá para encerrar a corrida (antes disso, só se todo mundo chegar). */
export function raceEndableAt(race: Pick<RaceRecord, 'startedAt'>, runners: Pick<RaceRunnerRecord, 'status' | 'startDistanceM'>[]): Date | null {
  if (!race.startedAt) return null;
  const running = runners.filter((r) => r.status === 'RUNNING');
  if (running.length === 0) return null;
  const longest = Math.max(...running.map((r) => expectedMinutes(r.startDistanceM)));
  return new Date(race.startedAt.getTime() + Math.ceil(longest * RACE_END_FACTOR) * 60_000 + RACE_END_GRACE_MS);
}

/**
 * Contas dos troféus a partir do histórico da pessoa: vitórias e eventos diferentes em que ficou em último. Só corridas
 * acabadas com pelo menos duas pessoas no resultado; último só quando houve alguém na frente (empate geral não conta).
 */
export function raceTrophyCounts(userId: string, items: { race: RaceRecord; runners: RaceRunnerRecord[] }[]): { wins: number; lastEvents: number } {
  let wins = 0;
  const lastEvents = new Set<string>();
  for (const { race, runners } of items) {
    if (race.status !== 'FINISHED') continue;
    const classified = runners.filter((r) => r.place !== null && (r.status === 'ARRIVED' || r.status === 'GAVE_UP'));
    if (classified.length < 2) continue;
    const me = classified.find((r) => r.userId === userId);
    if (!me || me.place === null) continue;
    if (me.place === 1 && me.status === 'ARRIVED') wins += 1;
    const worst = Math.max(...classified.map((r) => r.place as number));
    if (me.place === worst && worst > 1) lastEvents.add(race.eventPostId);
  }
  return { wins, lastEvents: lastEvents.size };
}

export interface RaceFixInput {
  lat?: unknown;
  lng?: unknown;
  accuracyM?: unknown;
}

interface Fix {
  lat: number;
  lng: number;
  accuracyM: number | null;
}

function parseFix(input: RaceFixInput): Fix {
  const { lat, lng, accuracyM } = input;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90 || typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw validationError('Ligue a localização para participar da corrida', { location: 'Envie lat e lng válidos' });
  }
  const acc = typeof accuracyM === 'number' && Number.isFinite(accuracyM) && accuracyM >= 0 ? Math.round(accuracyM) : null;
  return { lat, lng, accuracyM: acc };
}

export type RaceUnavailableReason = 'NOT_EVENT_GROUP' | 'NOT_PRIVATE' | 'CANCELLED' | 'NO_DATE' | 'TOO_EARLY' | 'ENDED' | 'NO_LOCATION';

export interface RaceRunnerView {
  user: PublicProfile;
  status: RaceRunnerStatus;
  isMe: boolean;
  /** Distância até o evento (a última recebida). */
  distanceM: number;
  /** 0 na largada, 100 na chegada (antes da largada, 0). */
  progress: number;
  /** Sem posição nova há mais de RACE_STALE_MS (durante a corrida). */
  stale: boolean;
  arrivedAt: string | null;
  /** Posição: no resultado, ou a de chegada durante a corrida. */
  place: number | null;
}

export interface RaceView {
  id: string;
  status: RaceStatus;
  createdBy: PublicProfile;
  isCreator: boolean;
  /** Estou nesta corrida. */
  joined: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** Proposta: até quando espera a largada. */
  expiresAt: string | null;
  /** Correndo: a partir de quando dá para encerrar (para quem pode). */
  endableAt: string | null;
  endedBy: PublicProfile | null;
  canJoin: boolean;
  canLeave: boolean;
  canStart: boolean;
  canGiveUp: boolean;
  canEnd: boolean;
  /** Preciso mandar minha posição (estou correndo e ainda não cheguei). */
  tracking: boolean;
  runners: RaceRunnerView[];
}

export interface RaceBoardView {
  available: boolean;
  reason: RaceUnavailableReason | null;
  event: { id: string; title: string; placeName: string | null } | null;
  /** Já entrei numa corrida deste grupo hoje (a de agora ou uma que já acabou). */
  usedToday: boolean;
  canPropose: boolean;
  races: RaceView[];
  rules: { arrivedM: number; minStartM: number; winsGoal: number; lastGoal: number };
}

export interface RaceHistoryItem {
  id: string;
  event: { id: string; title: string };
  day: string;
  status: RaceStatus;
  startedAt: string | null;
  finishedAt: string | null;
  myStatus: RaceRunnerStatus;
  myPlace: number | null;
  runners: { user: PublicProfile; status: RaceRunnerStatus; place: number | null; isMe: boolean }[];
}

export interface RaceHistoryView {
  items: RaceHistoryItem[];
  trophies: { wins: number; winsGoal: number; lastEvents: number; lastGoal: number };
}

interface EventInfo {
  id: string;
  title: string;
  placeName: string | null;
  point: LatLng | null;
  reason: RaceUnavailableReason | null;
}

/** Acha o ponto de um endereço digitado (o mesmo da previsão do tempo). */
export type RaceLocator = (text: string | null) => Promise<LatLng | null>;

export class EventRaceService {
  private readonly deps: CoreDeps;
  private readonly locate: RaceLocator;

  constructor(deps: CoreDeps, locate: RaceLocator) {
    this.deps = deps;
    this.locate = locate;
  }

  // ---------- Leitura ----------

  /** As corridas do grupo (de hoje e as que ainda não acabaram) e se dá para propor uma. */
  async board(viewerId: string, conversationId: unknown): Promise<RaceBoardView> {
    const groupId = await this.member(viewerId, conversationId);
    const event = await this.eventOf(groupId);
    const now = this.deps.clock.now();
    const races = await this.racesOf(groupId, now);
    const today = raceDay(now);
    const views = await this.views(viewerId, races);
    const usedToday = views.some((r) => r.race.day === today && r.runners.some((x) => x.userId === viewerId));
    const available = event !== undefined && event.reason === null;
    return {
      available,
      reason: event ? event.reason : 'NOT_EVENT_GROUP',
      event: event ? { id: event.id, title: event.title, placeName: event.placeName } : null,
      usedToday,
      canPropose: available && !usedToday,
      races: views.map((v) => v.view),
      rules: { arrivedM: RACE_ARRIVED_M, minStartM: RACE_MIN_START_M, winsGoal: RACE_WINS_GOAL, lastGoal: RACE_LAST_GOAL },
    };
  }

  /** Só a própria pessoa vê: as corridas em que entrou e quanto falta para os troféus. */
  async history(viewerId: string): Promise<RaceHistoryView> {
    const items = await this.deps.eventRaces.listForUser(viewerId, RACE_HISTORY_LIMIT);
    const now = this.deps.clock.now();
    const fresh: typeof items = [];
    for (const item of items) fresh.push(await this.settle(item.race, item.runners, now));
    const ids = [...new Set(fresh.flatMap((i) => i.runners.map((r) => r.userId)))];
    const profiles = await this.profiles(ids);
    const titles = new Map<string, string>();
    for (const id of new Set(fresh.map((i) => i.race.eventPostId))) titles.set(id, (await this.deps.posts.findById(id))?.post.eventTitle ?? 'Evento');
    const out: RaceHistoryItem[] = [];
    for (const { race, runners } of fresh) {
      if (race.status === 'CANCELLED') continue;
      const me = runners.find((r) => r.userId === viewerId);
      if (!me) continue;
      const ordered = [...runners].sort((a, b) => (a.place ?? 999) - (b.place ?? 999) || a.joinedAt.getTime() - b.joinedAt.getTime());
      out.push({
        id: race.id,
        event: { id: race.eventPostId, title: titles.get(race.eventPostId) ?? 'Evento' },
        day: race.day,
        status: race.status,
        startedAt: race.startedAt?.toISOString() ?? null,
        finishedAt: race.finishedAt?.toISOString() ?? null,
        myStatus: me.status,
        myPlace: me.place,
        runners: ordered.map((r) => ({ user: profiles(r.userId), status: r.status, place: r.place, isMe: r.userId === viewerId })),
      });
    }
    const trophies = raceTrophyCounts(viewerId, fresh);
    return { items: out, trophies: { ...trophies, winsGoal: RACE_WINS_GOAL, lastGoal: RACE_LAST_GOAL } };
  }

  /** Para os selos do perfil. */
  async trophyCounts(userId: string): Promise<{ wins: number; lastEvents: number }> {
    return raceTrophyCounts(userId, await this.deps.eventRaces.listForUser(userId, 300));
  }

  // ---------- Ações ----------

  /** Propõe uma corrida no grupo. A posição prova que a localização está ligada (e mede a distância de quem propôs). */
  async propose(viewerId: string, conversationId: unknown, input: RaceFixInput): Promise<RaceBoardView> {
    const groupId = await this.member(viewerId, conversationId);
    const fix = parseFix(input);
    const event = await this.eventOf(groupId);
    if (!event) throw notFound('A corrida só existe no grupo de um evento');
    if (event.reason !== null || !event.point) throw conflict(UNAVAILABLE_TEXT[event.reason ?? 'NO_LOCATION']);
    const distanceM = Math.round(distanceMeters(fix, event.point));
    if (distanceM < RACE_MIN_START_M) throw conflict('Você já está no evento: a corrida é para quem ainda está a caminho');
    const now = this.deps.clock.now();
    await this.racesOf(groupId, now); // cancela propostas vencidas antes de conferir o dia
    const day = raceDay(now);
    const race: RaceRecord = { id: this.deps.ids.next(), conversationId: groupId, eventPostId: event.id, createdById: viewerId, day, status: 'PROPOSED', endedById: null, createdAt: now, startedAt: null, finishedAt: null };
    const runner: RaceRunnerRecord = { raceId: race.id, userId: viewerId, conversationId: groupId, day, status: 'RUNNING', joinedAt: now, startDistanceM: distanceM, lastDistanceM: distanceM, lastFixAt: now, arrivedAt: null, place: null };
    if (!(await this.deps.eventRaces.create(race, runner))) throw conflict('Você já participou de uma corrida neste grupo hoje');
    await this.system(groupId, viewerId, `${await this.nameOf(viewerId)} propôs uma corrida até o evento. Quem chegar primeiro ganha! Entre pelo topo da conversa.`, now);
    return this.board(viewerId, groupId);
  }

  async join(viewerId: string, raceId: unknown, input: RaceFixInput): Promise<RaceBoardView> {
    const { race } = await this.raceFor(viewerId, raceId);
    const fix = parseFix(input);
    if (race.status !== 'PROPOSED') throw conflict('Essa corrida já começou: só dá para entrar antes da largada');
    const event = await this.eventOf(race.conversationId);
    if (!event?.point || event.reason !== null) throw conflict(UNAVAILABLE_TEXT[event?.reason ?? 'NO_LOCATION']);
    const distanceM = Math.round(distanceMeters(fix, event.point));
    if (distanceM < RACE_MIN_START_M) throw conflict('Você já está no evento: a corrida é para quem ainda está a caminho');
    const now = this.deps.clock.now();
    const added = await this.deps.eventRaces.addRunner({ raceId: race.id, userId: viewerId, conversationId: race.conversationId, day: race.day, status: 'RUNNING', joinedAt: now, startDistanceM: distanceM, lastDistanceM: distanceM, lastFixAt: now, arrivedAt: null, place: null });
    if (!added) throw conflict('Você já participou de uma corrida neste grupo hoje');
    return this.board(viewerId, race.conversationId);
  }

  /** Sai antes da largada (libera o dia). Se quem propôs sai, a corrida é cancelada. */
  async leave(viewerId: string, raceId: unknown): Promise<RaceBoardView> {
    const { race, runners } = await this.raceFor(viewerId, raceId);
    if (race.status !== 'PROPOSED') throw conflict('A corrida já começou: use Desistir');
    if (!runners.some((r) => r.userId === viewerId)) throw conflict('Você não está nessa corrida');
    if (race.createdById === viewerId) await this.cancel(race, runners, this.deps.clock.now(), `${await this.nameOf(viewerId)} cancelou a corrida.`);
    else await this.deps.eventRaces.removeRunner(race.id, viewerId);
    return this.board(viewerId, race.conversationId);
  }

  /** Largada: só quem propôs, com pelo menos mais uma pessoa inscrita. */
  async start(viewerId: string, raceId: unknown): Promise<RaceBoardView> {
    const { race, runners } = await this.raceFor(viewerId, raceId);
    if (race.createdById !== viewerId) throw forbidden('Só quem propôs a corrida dá a largada');
    if (race.status !== 'PROPOSED') throw conflict('Essa corrida não está esperando a largada');
    if (runners.length < 2) throw conflict('Espere pelo menos mais uma pessoa entrar na corrida');
    const now = this.deps.clock.now();
    if (!(await this.deps.eventRaces.updateStatus(race.id, 'PROPOSED', { status: 'RUNNING', startedAt: now }))) throw conflict('Essa corrida não está esperando a largada');
    // A barra começa na distância de agora (a última recebida de cada um).
    for (const r of runners) await this.deps.eventRaces.updateRunner(race.id, r.userId, { startDistanceM: r.lastDistanceM });
    const names = await Promise.all(runners.map((r) => this.nameOf(r.userId)));
    await this.system(race.conversationId, viewerId, `Largada! ${joinNames(names)} estão correndo até o evento. Vale chegar primeiro, não correr no trânsito.`, now);
    return this.board(viewerId, race.conversationId);
  }

  /**
   * Posição de quem corre (também pelo app em segundo plano). Devolve a distância e se chegou. Corrida que acabou ou
   * pessoa que já chegou: NOT_FOUND, para o app parar de mandar.
   */
  async position(viewerId: string, raceId: unknown, input: RaceFixInput): Promise<{ distanceM: number; arrived: boolean; ignored: boolean; place: number | null }> {
    const { race, runners } = await this.raceFor(viewerId, raceId, true);
    const me = runners.find((r) => r.userId === viewerId);
    if (!me || me.status !== 'RUNNING' || (race.status !== 'RUNNING' && race.status !== 'PROPOSED')) throw notFound('Você não está correndo agora');
    const fix = parseFix(input);
    const event = await this.eventOf(race.conversationId);
    if (!event?.point) throw notFound('O evento não tem lugar');
    const now = this.deps.clock.now();
    const distanceM = Math.round(distanceMeters(fix, event.point));
    const elapsedS = Math.max(1, (now.getTime() - me.lastFixAt.getTime()) / 1000);
    const approached = me.lastDistanceM - distanceM;
    const tooFast = approached > 200 && approached / elapsedS > RACE_MAX_SPEED_MPS;
    const vague = fix.accuracyM !== null && fix.accuracyM > RACE_MAX_ACCURACY_M;
    if (tooFast || (vague && distanceM <= RACE_ARRIVED_M)) return { distanceM: me.lastDistanceM, arrived: false, ignored: true, place: null };
    if (race.status === 'PROPOSED') {
      // Antes da largada só atualiza a distância (vira o começo da barra).
      await this.deps.eventRaces.updateRunner(race.id, viewerId, { lastDistanceM: distanceM, lastFixAt: now });
      return { distanceM, arrived: false, ignored: false, place: null };
    }
    const arrived = distanceM <= RACE_ARRIVED_M;
    await this.deps.eventRaces.updateRunner(race.id, viewerId, { lastDistanceM: arrived ? 0 : distanceM, lastFixAt: now, ...(arrived ? { status: 'ARRIVED' as const, arrivedAt: now } : {}) });
    if (!arrived) return { distanceM, arrived: false, ignored: false, place: null };
    const after = await this.deps.eventRaces.listRunners(race.id);
    const place = rankRunners(after).get(viewerId) ?? null;
    await this.finishIfDone(race, after, now);
    return { distanceM: 0, arrived: true, ignored: false, place };
  }

  /** Desiste no meio da corrida: conta como último lugar. */
  async giveUp(viewerId: string, raceId: unknown): Promise<RaceBoardView> {
    const { race, runners } = await this.raceFor(viewerId, raceId);
    const me = runners.find((r) => r.userId === viewerId);
    if (race.status !== 'RUNNING' || me?.status !== 'RUNNING') throw conflict('Você não está correndo agora');
    const now = this.deps.clock.now();
    await this.deps.eventRaces.updateRunner(race.id, viewerId, { status: 'GAVE_UP' });
    await this.finishIfDone(race, await this.deps.eventRaces.listRunners(race.id), now);
    return this.board(viewerId, race.conversationId);
  }

  /** Encerra antes de todo mundo chegar (regras em `canEnd`). Quem ainda corria fica desclassificado. */
  async end(viewerId: string, raceId: unknown): Promise<RaceBoardView> {
    const { race, runners } = await this.raceFor(viewerId, raceId);
    const now = this.deps.clock.now();
    if (!EventRaceService.canEnd(race, runners, viewerId, now)) throw conflict('Ainda não dá para encerrar: espere o tempo de todo mundo chegar');
    await this.finish(race, runners, now, viewerId);
    return this.board(viewerId, race.conversationId);
  }

  /** Limpeza periódica: cancela propostas vencidas e encerra corridas longas demais. */
  async sweep(): Promise<{ cancelled: number; finished: number }> {
    const now = this.deps.clock.now();
    let cancelled = 0;
    let finished = 0;
    for (const race of await this.deps.eventRaces.listOpen(500)) {
      const runners = await this.deps.eventRaces.listRunners(race.id);
      const after = (await this.settle(race, runners, now)).race;
      if (after.status === 'CANCELLED' && race.status !== 'CANCELLED') cancelled += 1;
      if (after.status === 'FINISHED' && race.status !== 'FINISHED') finished += 1;
    }
    return { cancelled, finished };
  }

  // ---------- Regras ----------

  static canEnd(race: RaceRecord, runners: RaceRunnerRecord[], viewerId: string, now: Date): boolean {
    if (race.status !== 'RUNNING') return false;
    const at = raceEndableAt(race, runners);
    if (!at) return false;
    const me = runners.find((r) => r.userId === viewerId);
    if (me?.status !== 'ARRIVED') return false;
    const creator = runners.find((r) => r.userId === race.createdById);
    if (viewerId === race.createdById) return now >= at;
    // Quem propôs ainda não chegou (ou saiu): qualquer um que já chegou encerra, com um tempo a mais.
    return creator?.status !== 'ARRIVED' && now.getTime() >= at.getTime() + RACE_END_GRACE_MS;
  }

  // ---------- Internos ----------

  /** Id do grupo, se a pessoa está nele. */
  private async member(viewerId: string, rawId: unknown): Promise<string> {
    if (typeof rawId !== 'string' || rawId === '') throw notFound('Conversa não encontrada');
    const conversation = await this.deps.conversations.findById(rawId);
    if (!conversation || conversation.type !== 'GROUP') throw notFound('Conversa não encontrada');
    const members = (await this.deps.conversations.participantIds(rawId)) ?? [];
    if (!members.includes(viewerId)) throw notFound('Conversa não encontrada');
    return rawId;
  }

  private async raceFor(viewerId: string, rawId: unknown, quiet = false): Promise<{ race: RaceRecord; runners: RaceRunnerRecord[] }> {
    if (typeof rawId !== 'string' || rawId === '') throw notFound('Corrida não encontrada');
    const found = await this.deps.eventRaces.find(rawId);
    if (!found) throw notFound('Corrida não encontrada');
    try {
      await this.member(viewerId, found.conversationId);
    } catch (failure) {
      if (quiet) throw notFound('Você não está correndo agora');
      throw failure;
    }
    return this.settle(found, await this.deps.eventRaces.listRunners(found.id), this.deps.clock.now());
  }

  /** O evento do grupo: o do grupo criado pelo evento ou o da votação de data que abriu o grupo. */
  private async eventOf(conversationId: string): Promise<EventInfo | undefined> {
    const { conversations, scheduling, posts, places, clock } = this.deps;
    let eventId = (await conversations.findById(conversationId))?.eventPostId ?? null;
    if (!eventId) eventId = (await scheduling.listForConversation(conversationId)).find((p) => p.status !== 'CANCELLED' && p.eventPostId)?.eventPostId ?? null;
    if (!eventId) return undefined;
    const post = (await posts.findById(eventId))?.post;
    if (!post || post.eventTitle === null || post.archivedAt !== null || post.venueId) return undefined;
    const base = { id: post.id, title: post.eventTitle, placeName: post.placeName };
    const now = clock.now().getTime();
    const reason = (): RaceUnavailableReason | null => {
      if (post.eventPrivate !== true) return 'NOT_PRIVATE';
      if (post.eventCancelledAt) return 'CANCELLED';
      if (!post.eventStartsAt || (post.eventPostponedAt && !post.eventPostponedFrom)) return 'NO_DATE';
      const starts = post.eventStartsAt.getTime();
      const ends = post.eventEndsAt?.getTime() ?? starts + RACE_DEFAULT_EVENT_MS;
      if (now < starts - RACE_OPENS_BEFORE_MS) return 'TOO_EARLY';
      if (now > ends) return 'ENDED';
      return null;
    };
    const why = reason();
    if (why) return { ...base, point: null, reason: why };
    const venue = post.placeVenueId ? await places.findVenue(post.placeVenueId) : undefined;
    const point = venue ? { lat: venue.lat, lng: venue.lng } : await this.locate(post.placeAddress || post.placeName).catch(() => null);
    return { ...base, point, reason: point ? null : 'NO_LOCATION' };
  }

  private async racesOf(conversationId: string, now: Date): Promise<{ race: RaceRecord; runners: RaceRunnerRecord[] }[]> {
    const since = new Date(now.getTime() - 24 * 3_600_000);
    const out: { race: RaceRecord; runners: RaceRunnerRecord[] }[] = [];
    for (const race of await this.deps.eventRaces.listForConversation(conversationId, since)) {
      const settled = await this.settle(race, await this.deps.eventRaces.listRunners(race.id), now);
      if (settled.race.status !== 'CANCELLED') out.push(settled);
    }
    return out;
  }

  /** Aplica o que o tempo decide: proposta vencida é cancelada; corrida longa demais acaba. */
  private async settle(race: RaceRecord, runners: RaceRunnerRecord[], now: Date): Promise<{ race: RaceRecord; runners: RaceRunnerRecord[] }> {
    if (race.status === 'PROPOSED' && now.getTime() - race.createdAt.getTime() >= RACE_PROPOSAL_TTL_MS) {
      await this.cancel(race, runners, now, 'A corrida não teve largada e foi cancelada.');
      return { race: { ...race, status: 'CANCELLED', finishedAt: now }, runners: [] };
    }
    if (race.status === 'RUNNING' && race.startedAt && now.getTime() - race.startedAt.getTime() >= RACE_MAX_MS) {
      return this.finish(race, runners, now, null);
    }
    return { race, runners };
  }

  private async cancel(race: RaceRecord, runners: RaceRunnerRecord[], now: Date, message: string): Promise<void> {
    if (!(await this.deps.eventRaces.updateStatus(race.id, 'PROPOSED', { status: 'CANCELLED', finishedAt: now }))) return;
    // Cancelada não conta como corrida do dia: libera todo mundo para outra.
    for (const r of runners) await this.deps.eventRaces.removeRunner(race.id, r.userId);
    await this.system(race.conversationId, race.createdById, message, now);
  }

  private async finishIfDone(race: RaceRecord, runners: RaceRunnerRecord[], now: Date): Promise<void> {
    if (runners.some((r) => r.status === 'RUNNING')) return;
    await this.finish(race, runners, now, null);
  }

  /** Fecha o resultado: quem ainda corria fica desclassificado, as posições ficam guardadas e o grupo vê o pódio. */
  private async finish(race: RaceRecord, runners: RaceRunnerRecord[], now: Date, endedById: string | null): Promise<{ race: RaceRecord; runners: RaceRunnerRecord[] }> {
    if (!(await this.deps.eventRaces.updateStatus(race.id, 'RUNNING', { status: 'FINISHED', finishedAt: now, endedById }))) {
      const current = (await this.deps.eventRaces.find(race.id)) ?? race;
      return { race: current, runners: await this.deps.eventRaces.listRunners(race.id) };
    }
    const final = runners.map((r) => (r.status === 'RUNNING' ? { ...r, status: 'DISQUALIFIED' as const } : r));
    const places = rankRunners(final);
    const settled = final.map((r) => ({ ...r, place: places.get(r.userId) ?? null }));
    for (const r of settled) await this.deps.eventRaces.updateRunner(race.id, r.userId, { status: r.status, place: r.place });
    const podium = settled.filter((r) => r.status === 'ARRIVED' && r.place !== null).sort((a, b) => (a.place as number) - (b.place as number)).slice(0, 3);
    const lines = await Promise.all(podium.map(async (r) => `${r.place}º ${await this.nameOf(r.userId)}`));
    const body = lines.length > 0 ? `Fim da corrida! ${lines.join(' · ')}. Veja o ranking no topo da conversa.` : 'Fim da corrida: ninguém chegou a tempo.';
    await this.system(race.conversationId, endedById ?? race.createdById, body, now);
    return { race: { ...race, status: 'FINISHED', finishedAt: now, endedById }, runners: settled };
  }

  private async views(viewerId: string, races: { race: RaceRecord; runners: RaceRunnerRecord[] }[]): Promise<{ race: RaceRecord; runners: RaceRunnerRecord[]; view: RaceView }[]> {
    const ids = [...new Set(races.flatMap((r) => [r.race.createdById, ...(r.race.endedById ? [r.race.endedById] : []), ...r.runners.map((x) => x.userId)]))];
    const profile = await this.profiles(ids);
    const now = this.deps.clock.now();
    return races.map(({ race, runners }) => {
      const me = runners.find((r) => r.userId === viewerId);
      const live = race.status === 'RUNNING' ? rankRunners(runners) : new Map<string, number>();
      const endableAt = race.status === 'RUNNING' ? raceEndableAt(race, runners) : null;
      const ordered = [...runners].sort((a, b) => {
        const pa = a.place ?? live.get(a.userId) ?? null;
        const pb = b.place ?? live.get(b.userId) ?? null;
        if (pa !== null || pb !== null) return (pa ?? 999) - (pb ?? 999);
        return a.lastDistanceM - b.lastDistanceM || a.joinedAt.getTime() - b.joinedAt.getTime();
      });
      const view: RaceView = {
        id: race.id,
        status: race.status,
        createdBy: profile(race.createdById),
        isCreator: race.createdById === viewerId,
        joined: me !== undefined,
        createdAt: race.createdAt.toISOString(),
        startedAt: race.startedAt?.toISOString() ?? null,
        finishedAt: race.finishedAt?.toISOString() ?? null,
        expiresAt: race.status === 'PROPOSED' ? new Date(race.createdAt.getTime() + RACE_PROPOSAL_TTL_MS).toISOString() : null,
        endableAt: endableAt?.toISOString() ?? null,
        endedBy: race.endedById ? profile(race.endedById) : null,
        canJoin: race.status === 'PROPOSED' && me === undefined,
        canLeave: race.status === 'PROPOSED' && me !== undefined,
        canStart: race.status === 'PROPOSED' && race.createdById === viewerId && runners.length >= 2,
        canGiveUp: race.status === 'RUNNING' && me?.status === 'RUNNING',
        canEnd: EventRaceService.canEnd(race, runners, viewerId, now),
        tracking: (race.status === 'RUNNING' || race.status === 'PROPOSED') && me?.status === 'RUNNING',
        runners: ordered.map((r) => ({
          user: profile(r.userId),
          status: r.status,
          isMe: r.userId === viewerId,
          distanceM: r.lastDistanceM,
          progress: race.status === 'PROPOSED' ? 0 : r.status === 'ARRIVED' ? 100 : raceProgress(r.startDistanceM, r.lastDistanceM),
          stale: race.status === 'RUNNING' && r.status === 'RUNNING' && now.getTime() - r.lastFixAt.getTime() > RACE_STALE_MS,
          arrivedAt: r.arrivedAt?.toISOString() ?? null,
          place: r.place ?? live.get(r.userId) ?? null,
        })),
      };
      return { race, runners, view };
    });
  }

  private async profiles(ids: string[]): Promise<(id: string) => PublicProfile> {
    const found = new Map((await this.deps.users.findProfilesByIds(ids)).map((p) => [p.userId, toPublicProfile(p)] as const));
    return (id) => found.get(id) ?? { userId: id, username: '', displayName: 'Conta removida', avatarUrl: null, isPrivate: true };
  }

  private async nameOf(userId: string): Promise<string> {
    return (await this.deps.users.findProfilesByIds([userId]))[0]?.displayName ?? 'Alguém';
  }

  private async system(conversationId: string, senderId: string, body: string, now: Date): Promise<void> {
    await this.deps.conversations.addMessage({ id: this.deps.ids.next(), conversationId, senderId, kind: 'SYSTEM', body, suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: now });
  }
}

const UNAVAILABLE_TEXT: Record<RaceUnavailableReason, string> = {
  NOT_EVENT_GROUP: 'A corrida só existe no grupo de um evento',
  NOT_PRIVATE: 'A corrida só existe em eventos particulares',
  CANCELLED: 'Este evento foi cancelado',
  NO_DATE: 'O evento ainda não tem data',
  TOO_EARLY: 'A corrida abre 2 horas antes do evento começar',
  ENDED: 'Este evento já acabou',
  NO_LOCATION: 'O evento não tem um lugar no mapa para a chegada',
};

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}
