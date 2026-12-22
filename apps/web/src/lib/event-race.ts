/**
 * Corrida até o evento (no chat do grupo de um evento particular). Os tipos espelham apps/api core/event-race-service.ts,
 * onde estão as regras. Aqui ficam só contas e textos da tela.
 */
import type { PublicProfile } from './types.ts';
import { intlLocale, t } from './i18n/index.ts';

export type RaceStatus = 'PROPOSED' | 'RUNNING' | 'FINISHED' | 'CANCELLED';
export type RaceRunnerStatus = 'RUNNING' | 'ARRIVED' | 'GAVE_UP' | 'DISQUALIFIED';
export type RaceUnavailableReason = 'NOT_EVENT_GROUP' | 'NOT_PRIVATE' | 'CANCELLED' | 'NO_DATE' | 'TOO_EARLY' | 'ENDED' | 'NO_LOCATION';

export interface RaceRunnerView {
  user: PublicProfile;
  status: RaceRunnerStatus;
  isMe: boolean;
  distanceM: number;
  progress: number;
  stale: boolean;
  arrivedAt: string | null;
  place: number | null;
}

export interface RaceView {
  id: string;
  status: RaceStatus;
  createdBy: PublicProfile;
  isCreator: boolean;
  joined: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string | null;
  endableAt: string | null;
  endedBy: PublicProfile | null;
  canJoin: boolean;
  canLeave: boolean;
  canStart: boolean;
  canGiveUp: boolean;
  canEnd: boolean;
  tracking: boolean;
  runners: RaceRunnerView[];
}

export interface RaceBoardView {
  available: boolean;
  reason: RaceUnavailableReason | null;
  event: { id: string; title: string; placeName: string | null } | null;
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

export interface RaceFix {
  lat: number;
  lng: number;
  accuracyM: number;
}

/** Distância curta: "850 m", "1,2 km", "12 km". */
export function raceDistance(m: number): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)} km`;
}

/** Linha de cada corredor na barra. */
export function runnerLine(r: RaceRunnerView, raceStatus: RaceStatus): string {
  if (r.status === 'ARRIVED') {
    if (raceStatus === 'FINISHED' && r.arrivedAt) return t('Chegou às {time}', { time: new Date(r.arrivedAt).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) });
    return r.place ? t('Chegou em {place}º', { place: r.place }) : t('Chegou');
  }
  if (r.status === 'GAVE_UP') return t('Desistiu');
  if (r.status === 'DISQUALIFIED') return t('Desclassificado');
  if (raceStatus === 'PROPOSED') return t('Pronto · a {distance}', { distance: raceDistance(r.distanceM) });
  return r.stale ? t('Sem sinal · a {distance}', { distance: raceDistance(r.distanceM) }) : t('Faltam {distance}', { distance: raceDistance(r.distanceM) });
}

/** Resumo da corrida para o cartão fixado no topo da conversa. */
export function raceSummary(race: RaceView, now: Date): { title: string; status: string; action: string | null } {
  const name = race.isCreator ? t('Sua corrida') : t('Corrida de {name}', { name: race.createdBy.displayName });
  const count = race.runners.length;
  if (race.status === 'PROPOSED') {
    const left = race.expiresAt ? Math.max(0, Math.ceil((Date.parse(race.expiresAt) - now.getTime()) / 60_000)) : null;
    const who = count === 1 ? t('1 pessoa') : t('{n} pessoas', { n: count });
    const status = left !== null ? t('{who} · largada em até {min} min', { who, min: left }) : who;
    return { title: name, status, action: race.canStart ? t('Iniciar') : race.canJoin ? t('Entrar') : t('Ver') };
  }
  if (race.status === 'RUNNING') {
    const arrived = race.runners.filter((r) => r.status === 'ARRIVED').length;
    const me = race.runners.find((r) => r.isMe);
    const status = me && me.status === 'RUNNING' ? t('Correndo · faltam {distance}', { distance: raceDistance(me.distanceM) }) : t('{arrived} de {n} chegaram', { arrived, n: count });
    return { title: name, status, action: t('Ver') };
  }
  const winner = race.runners.find((r) => r.place === 1 && r.status === 'ARRIVED');
  return { title: name, status: winner ? t('Terminou · {name} ganhou', { name: winner.user.displayName }) : t('Terminou'), action: t('Ranking') };
}

export const RACE_UNAVAILABLE: Record<RaceUnavailableReason, string> = {
  NOT_EVENT_GROUP: 'A corrida só existe no grupo de um evento',
  NOT_PRIVATE: 'A corrida só existe em eventos particulares',
  CANCELLED: 'Este evento foi cancelado',
  NO_DATE: 'O evento ainda não tem data',
  TOO_EARLY: 'A corrida abre 2 horas antes do evento começar',
  ENDED: 'Este evento já acabou',
  NO_LOCATION: 'O evento não tem um lugar no mapa para a chegada',
};

/**
 * Posição agora, com o GPS (alta precisão). Nunca rejeita: devolve `denied` (sem permissão) ou `unavailable`.
 * No app do celular o `navigator.geolocation` já usa o GPS nativo (apps/mobile location-bridge).
 */
export function freshFix(timeoutMs = 15_000): Promise<{ status: 'ok'; fix: RaceFix } | { status: 'denied' | 'unavailable' }> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return Promise.resolve({ status: 'unavailable' });
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ status: 'ok', fix: { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy) } }),
      (err) => resolve({ status: err.code === 1 ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 10_000 },
    );
  });
}

/** Envio com a tela aberta: no máximo a cada tanto, ou antes se andou bastante. */
export const RACE_SEND_EVERY_MS = 15_000;
