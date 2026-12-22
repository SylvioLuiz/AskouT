import { api, apiBaseUrl, session } from '../client.ts';
import { backgroundLocationBridge, shouldSendFix, type BackgroundFix } from '../lib/background-arrival.ts';
import { RACE_SEND_EVERY_MS } from '../lib/event-race.ts';
import { t } from '../lib/i18n/index.ts';

/**
 * Manda a posição de quem está numa corrida até o evento. Um só para o app inteiro: continua mandando ao sair da
 * conversa e, no app do celular, com a tela bloqueada (a mesma ponte da chegada do NOW, que já existe nas versões
 * publicadas: serviço com aviso fixo no Android e "localização em uso" no iPhone, sem permissão nova).
 * No navegador, só manda com a página aberta.
 * Para sozinho quando o servidor responde 404 (chegou, desistiu ou a corrida acabou).
 */

type Listener = (state: { raceId: string | undefined; problem: 'denied' | undefined }) => void;

let current: { raceId: string; stop: () => void } | undefined;
let problem: 'denied' | undefined;
const listeners = new Set<Listener>();

function emit(): void {
  for (const l of listeners) l({ raceId: current?.raceId, problem });
}

export function onRaceTracker(listener: Listener): () => void {
  listeners.add(listener);
  listener({ raceId: current?.raceId, problem });
  return () => listeners.delete(listener);
}

export function trackingRaceId(): string | undefined {
  return current?.raceId;
}

export function stopRaceTracking(raceId?: string): void {
  if (!current || (raceId !== undefined && current.raceId !== raceId)) return;
  const { stop } = current;
  current = undefined;
  problem = undefined;
  stop();
  emit();
}

/** Começa (ou continua) a mandar a posição para esta corrida. `onUpdate` recebe cada resposta do servidor. */
export function startRaceTracking(raceId: string, eventTitle: string, onUpdate?: () => void): void {
  if (current?.raceId === raceId) return;
  stopRaceTracking();
  let last: { at: number; lat: number; lng: number } | undefined;
  let stopped = false;
  const ended = () => {
    if (!stopped) stopRaceTracking(raceId);
  };
  const send = (fix: BackgroundFix, via: 'native' | 'web') => {
    const now = Date.now();
    if (last && now - last.at < RACE_SEND_EVERY_MS && !shouldSendFix(last, fix, now)) return;
    last = { at: now, lat: fix.lat, lng: fix.lng };
    const body = { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM };
    const bridge = backgroundLocationBridge();
    if (via === 'native' && bridge) {
      const token = session.get();
      void bridge.put(`${apiBaseUrl}/races/${encodeURIComponent(raceId)}/position`, token !== undefined ? { Authorization: `Bearer ${token}` } : {}, body).then((status) => {
        if (status === 404) ended();
        else onUpdate?.();
      });
      return;
    }
    api
      .racePosition(raceId, body)
      .then((r) => {
        if (r.arrived) ended();
        onUpdate?.();
      })
      .catch((error: { status?: number }) => {
        if (error?.status === 404) ended();
      });
  };

  const bridge = backgroundLocationBridge();
  let stopNative: (() => Promise<void>) | undefined;
  let watchId: number | undefined;
  if (bridge) {
    bridge
      .start({
        title: t('Corrida até {event}', { event: eventTitle }),
        message: t('O AskouT manda só a sua distância até o evento, até você chegar ou desistir.'),
        onFix: (fix) => send(fix, 'native'),
        onError: () => {
          problem = 'denied';
          emit();
        },
      })
      .then((s) => {
        if (stopped) void s();
        else stopNative = s;
      })
      .catch(() => {
        problem = 'denied';
        emit();
      });
  } else if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    watchId = navigator.geolocation.watchPosition(
      (p) => send({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy), time: p.timestamp }, 'web'),
      (err) => {
        if (err.code === 1) {
          problem = 'denied';
          emit();
        }
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
    );
  }
  current = {
    raceId,
    stop: () => {
      stopped = true;
      void stopNative?.();
      if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
    },
  };
  problem = undefined;
  emit();
}
