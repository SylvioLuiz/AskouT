import type { ApproxTrip, SuggestionCard, SuggestionItem } from './types.ts';
import { decimal, t } from '../lib/i18n/index.ts';
// Contas do Flash que não dependem de tela: distância, tempo restante e rótulos.

const EARTH_RADIUS_M = 6_371_000;

export interface Point {
  lat: number;
  lng: number;
}

const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** Distância em metros entre dois pontos (fórmula de haversine). */
export function distanceMeters(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 80 -> "80 m"; 1240 -> "1,2 km"; 15000 -> "15 km". Arredonda para não fingir precisão que o GPS não tem. */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 100) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  if (meters < 1000) return `${Math.round(meters / 50) * 50} m`;
  const km = meters / 1000;
  return `${km < 10 ? decimal(km.toFixed(1)) : Math.round(km)} km`;
}

/** Sempre em km, como na lista de amigos livres: 800 -> "0,8 km"; 2000 -> "2 km"; 2600 -> "2,6 km"; 15000 -> "15 km". */
export function formatKm(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  const km = meters / 1000;
  if (km >= 10) return `${Math.round(km)} km`;
  const text = (Math.max(0.1, Math.round(km * 10) / 10)).toFixed(1);
  return `${decimal(text.endsWith('.0') ? text.slice(0, -2) : text)} km`;
}

/** Só a distância, sempre deixando claro que é aproximada: "aprox. 12 km", "menos de 1 km".
 *  Curto (`short`) para caber embaixo da foto: "~12 km", "<1 km". */
export function formatApprox(a: ApproxTrip, short = false): string {
  if (short) return a.km < 1 ? '<1 km' : `~${a.km} km`;
  return a.km < 1 ? t('menos de 1 km') : t('aprox. {km} km', { km: a.km });
}

/** Minutos restantes até `iso`: 0 quando já passou, arredondando para cima. */
export function minutesLeft(iso: string, nowMs: number): number {
  const target = Date.parse(iso);
  if (Number.isNaN(target)) return 0;
  return Math.max(0, Math.ceil((target - nowMs) / 60_000));
}

/** 5 -> "5 min"; 90 -> "1 h 30 min"; 120 -> "2 h". */
export function formatRemaining(minutes: number): string {
  if (minutes <= 0) return t('acabou');
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Tempo de deslocamento: 40 s -> "1 min"; 700 s -> "12 min"; 4000 s -> "1 h 7 min". */
export function formatTravel(seconds: number): string {
  return formatRemaining(Math.max(1, Math.round(seconds / 60)));
}

/** "há 30 s", "há 3 min". Usa o relógio do servidor para não depender da hora do aparelho. */
export function formatAge(updatedAtIso: string, serverNowIso: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(serverNowIso) - Date.parse(updatedAtIso)) / 1000));
  if (Number.isNaN(seconds)) return '';
  if (seconds < 10) return t('agora');
  if (seconds < 60) return t('há {seconds} s', { seconds });
  return t('há {min} min', { min: Math.floor(seconds / 60) });
}

/** Avisa o resto do app (o raio do topo, por exemplo) que o Flash ligou, desligou ou mudou de estado. */
/** Mensagem de sistema que a API posta ao casar um Flash (mesmo texto de `FLASH_MATCH_MESSAGE` na API). */
export const FLASH_MATCH_MESSAGE = t('NOW combinado! Vocês dois estão disponíveis agora.');
export const FLASH_CHANGED_EVENT = 'askout:flash-changed';
export function announceFlashChange(): void {
  window.dispatchEvent(new Event(FLASH_CHANGED_EVENT));
}

export const FLASH_DURATIONS: readonly number[] = [1, 2, 3];
export const FLASH_MIN_MINUTES = 5;
export const FLASH_MAX_MINUTES = 180;
export const FLASH_DEFAULT_MINUTES = 120;

/** Mantém a duração dentro do que a API aceita (5 min a 3 h, de 5 em 5). */
export function clampFlashMinutes(minutes: number): number {
  const rounded = Math.round(minutes / 5) * 5;
  return Math.min(FLASH_MAX_MINUTES, Math.max(FLASH_MIN_MINUTES, rounded));
}

/** "1 h 30 min", "45 min", "2 h". */
export function formatFlashDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
export const FLASH_NOTE_MAX = 60;

export function flashNoteProblem(note: string): string | undefined {
  return Array.from(note.trim()).length > FLASH_NOTE_MAX ? t('Use no máximo {FLASH_NOTE_MAX} caracteres', { FLASH_NOTE_MAX }) : undefined;
}

/** Mensagem para cada motivo de falha do navegador ao pegar a localização (códigos de GeolocationPositionError). */
/** O app do celular avisa assim quando a localização do aparelho (GPS) está desligada (apps/mobile/src/location-bridge.ts). */
export const LOCATION_SERVICES_OFF = 'askout:services-off';

export function geolocationMessage(code: number | undefined, secure: boolean, detail?: string): string {
  if (!secure) return t('O navegador só libera a localização em conexão segura (https).');
  if (detail === LOCATION_SERVICES_OFF) return t('A localização do celular está desligada. Ligue em Ajustes (ou no atalho "Localização" da barra de cima do celular) e toque em ligar de novo.');
  if (code === 1) return t('A localização está bloqueada, e o aparelho não deixa perguntar de novo. No computador, clique no ícone ao lado do endereço e permita a localização. No celular, vá em Ajustes, no AskouT ou no navegador, e permita a localização. Assim que liberar, ela liga sozinha.');
  if (code === 2) return t('Não foi possível descobrir onde você está agora. Vá para um lugar com melhor sinal.');
  if (code === 3) return t('A localização demorou demais. Toque em compartilhar para tentar de novo.');
  return t('Este aparelho não consegue informar a localização.');
}

/** Contagem regressiva: "1h 58min" (de uma hora para cima) ou "42min 07s". */
export function formatCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return t('acabou');
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}h ${two(m)}min` : `${m}min ${two(sec)}s`;
}

/** Quanto do tempo do Flash ainda resta, de 0 a 1. */
/** Relógio do NOW: 2398 s -> "39:58"; 5400 s -> "1:30:00". */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

export function flashRemainingShare(startsAt: string | null, expiresAt: string, nowMs: number): number {
  const end = Date.parse(expiresAt);
  const start = startsAt ? Date.parse(startsAt) : Number.NaN;
  if (Number.isNaN(end) || Number.isNaN(start) || end <= start) return 0;
  return Math.min(1, Math.max(0, (end - nowMs) / (end - start)));
}

/** Mais perto dos dois primeiro: quem fica mais longe de cada um perde posição. */
export function sortByFairness(items: readonly SuggestionItem[]): SuggestionItem[] {
  return [...items].sort((a, b) => Math.max(a.distanceFromMeM, a.distanceFromThemM) - Math.max(b.distanceFromMeM, b.distanceFromThemM));
}

/** Nome que vai para o lugar escolhido: o do local (bar), não o título do evento. */
export function placeName(item: Pick<SuggestionItem, 'venueName' | 'title'>): string {
  return item.venueName.trim() !== '' ? item.venueName : item.title;
}

/** Quantos lugares aparecem de uma vez no mapa. */
export const MAX_PLACES_ON_MAP = 8;

/**
 * Um lugar achado pelo nome fica bom para os dois? "No caminho" quando ir até ele é pouco mais longo que ir direto
 * de um ao outro (40% a mais, mais 1 km de folga). Fora disso, diz para quem ele fica mais longe.
 */
export function placeFit(me: Point, them: Point, place: Point): { fit: 'ON_WAY' | 'FAR_ME' | 'FAR_THEM'; meM: number; themM: number } {
  const meM = distanceMeters(me, place);
  const themM = distanceMeters(them, place);
  const direct = distanceMeters(me, them);
  if (meM + themM <= direct * 1.4 + 1000) return { fit: 'ON_WAY', meM, themM };
  return { fit: themM > meM ? 'FAR_THEM' : 'FAR_ME', meM, themM };
}

/** Etapa do encontro: combinar o lugar, a caminho (lugar combinado) e juntos (os dois a menos de 150 m). */
export type MeetupStep = 'PLAN' | 'GOING' | 'TOGETHER';

export function meetupStep(match: { me: Point | null; them: Point | null; destination: Point | null }): MeetupStep {
  if (match.me && match.them && distanceMeters(match.me, match.them) < 150) return 'TOGETHER';
  return match.destination ? 'GOING' : 'PLAN';
}

/** Sugestão de lugar ainda sem resposta no chat do encontro. */
export interface OpenSuggestion {
  card: SuggestionCard;
  mine: boolean;
}

/** Mesmo lugar: a mesma chave da busca ou o mesmo nome a menos de ~50 m (a chave pode mudar entre buscas). */
function sameSpot(card: SuggestionCard, item: SuggestionItem): boolean {
  if (card.externalId === item.key) return true;
  return card.venueName.trim().toLowerCase() === item.venueName.trim().toLowerCase() && Math.abs(card.lat - item.lat) < 0.0005 && Math.abs(card.lng - item.lng) < 0.0005;
}

/**
 * "Lugares entre vocês" com os já sugeridos no topo (o mais recente primeiro). Um lugar sugerido que não está na
 * lista (achado pela busca, por exemplo) entra mesmo assim. Devolve as chaves das suas sugestões e das do amigo.
 */
export function suggestedFirst(
  items: readonly SuggestionItem[],
  open: readonly OpenSuggestion[],
  me: Point | undefined,
  them: Point | undefined,
): { items: SuggestionItem[]; mine: Set<string>; theirs: Set<string> } {
  const top: SuggestionItem[] = [];
  const mine = new Set<string>();
  const theirs = new Set<string>();
  for (const s of open) {
    const found = items.find((i) => sameSpot(s.card, i));
    if (found && top.includes(found)) continue;
    const item: SuggestionItem = found ?? {
      key: s.card.externalId,
      source: s.card.source,
      title: s.card.title,
      venueName: s.card.venueName,
      category: null,
      startsAt: s.card.startsAt,
      endsAt: s.card.endsAt,
      sample: s.card.sample,
      lat: s.card.lat,
      lng: s.card.lng,
      rating: null,
      ratingCount: null,
      photoPath: null,
      photoAuthor: null,
      mapsUri: null,
      distanceFromMeM: me ? distanceMeters(me, s.card) : Number.NaN,
      distanceFromThemM: them ? distanceMeters(them, s.card) : Number.NaN,
      distanceFromMidM: me && them ? distanceMeters({ lat: (me.lat + them.lat) / 2, lng: (me.lng + them.lng) / 2 }, s.card) : Number.NaN,
    };
    if (top.some((i) => i.key === item.key)) continue;
    top.push(item);
    (s.mine ? mine : theirs).add(item.key);
  }
  return { items: [...top, ...items.filter((i) => !top.includes(i))], mine, theirs };
}
