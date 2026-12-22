import { useEffect, useRef, useState } from 'react';
import { createMapEngine, type EngineMarker, type MapEngine, type MapLine } from './map-engine.ts';
import { t } from '../lib/i18n/index.ts';
import { api } from '../client.ts';

// Mapa do encontro: Google Maps (ou MapLibre sem a chave, ver map-engine.ts). Carregado sob demanda, só na tela
// do encontro, porque a biblioteca é grande. Os pins só existem aqui, depois do aceite do convite.

export interface MapPin {
  lat: number;
  lng: number;
}

export interface OtherPin extends MapPin {
  /** Identifica o pin (o id do encontro), para atualizar em vez de recriar. */
  id: string;
  stale: boolean;
  /** Iniciais da pessoa, desenhadas dentro do pin. */
  initials: string;
  /** Foto de perfil: quando vem, o pin mostra a foto no lugar das iniciais. */
  photoUrl?: string | null | undefined;
}

/** Lugar sugerido entre os dois (bar, evento): um pin numerado que se toca para escolher. */
export interface PlacePin extends MapPin {
  key: string;
  name: string;
}

/** Trajeto de uma pessoa até o lugar: `line` nulo desenha uma linha reta tracejada. */
export interface RouteLine {
  from: MapPin;
  line: [number, number][] | null;
}

interface Props {
  me: MapPin | undefined;
  /** Sua foto de perfil, para o seu pin. */
  mePhoto?: string | null | undefined;
  others: readonly OtherPin[];
  places?: readonly PlacePin[];
  selectedKey?: string | undefined;
  onPick?: ((key: string) => void) | undefined;
  /** Lugar escolhido pelos dois. */
  destination?: (MapPin & { name: string }) | undefined;
  routes?: { me?: RouteLine | undefined; them?: RouteLine | undefined } | undefined;
  /** Enquadra também os lugares sugeridos junto com o destino (sugestões do grupo do evento). */
  framePlaces?: boolean;
  /** Muda a cada toque em "Centralizar": o mapa volta a enquadrar vocês, o lugar combinado e os lugares sugeridos. */
  recenter?: number;
  onFail: () => void;
}

function pinElement(className: string, text: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = className;
  el.textContent = text;
  return el;
}

/** Pin de pessoa com a foto de perfil; se a foto não carregar, volta às iniciais (ou ao ponto). */
function personPin(className: string, text: string, photo: string | null | undefined): HTMLDivElement {
  const el = pinElement(className, text);
  if (!photo) return el;
  const img = document.createElement('img');
  img.src = photo.startsWith('/') ? api.assetUrl(photo) : photo;
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => {
    img.remove();
    el.classList.remove('pin--photo');
    el.textContent = text;
  });
  el.textContent = '';
  el.classList.add('pin--photo');
  el.appendChild(img);
  return el;
}

export default function MatchMap({ me, mePhoto, others, places = [], selectedKey, onPick, destination, routes, framePlaces = false, recenter = 0, onFail }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const live = useRef<{ map: MapEngine; me?: EngineMarker; others: Map<string, EngineMarker>; places: Map<string, EngineMarker>; dest?: EngineMarker; peopleKey: string; destKey: string } | undefined>(undefined);
  const destRef = useRef(destination);
  destRef.current = destination;
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const failRef = useRef(onFail);
  failRef.current = onFail;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!box.current) return;
        const map = await createMapEngine(box.current, { center: { lat: -23.5505, lng: -46.6333 }, zoom: 14, onFail: () => failRef.current() });
        if (cancelled) {
          map.destroy();
          return;
        }
        live.current = { map, others: new Map(), places: new Map(), peopleKey: '', destKey: '' };
        setReady(true);
      } catch {
        if (!cancelled) failRef.current();
      }
    })();
    return () => {
      cancelled = true;
      live.current?.map.destroy();
      live.current = undefined;
    };
  }, []);

  useEffect(() => {
    const state = live.current;
    if (!ready || !state) return;
    const { map } = state;

    // Seu pin.
    if (!me) {
      state.me?.remove();
      state.me = undefined;
    } else if (state.me) state.me.setPosition(me);
    else state.me = map.addMarker(personPin('pin pin--me', '', mePhoto), me, 'center');

    // Um pin por pessoa que aceitou sair com você; some quando o encontro acaba.
    const wanted = new Set(others.map((o) => o.id));
    for (const [id, marker] of state.others) {
      if (!wanted.has(id)) {
        marker.remove();
        state.others.delete(id);
      }
    }
    for (const other of others) {
      let marker = state.others.get(other.id);
      if (marker) marker.setPosition(other);
      else {
        marker = map.addMarker(personPin('pin pin--them', other.initials, other.photoUrl), other, 'center');
        state.others.set(other.id, marker);
      }
      marker.element.classList.toggle('pin--stale', other.stale);
    }

    // Reenquadra só quando aparece ou some um pin, para não tirar o mapa do lugar enquanto a pessoa o move.
    // A chave das pessoas é separada da do destino: antes as duas dividiam o mesmo texto, então cada nova posição
    // parecia "pin novo" e o mapa enquadrava só as pessoas e depois o destino, num vai e volta de zoom sem fim.
    const peopleKey = `${me ? 'm' : ''}|${[...wanted].sort().join(',')}`;
    if (peopleKey !== state.peopleKey && peopleKey !== '|') {
      state.peopleKey = peopleKey;
      const dest = destRef.current;
      const points: MapPin[] = [...(dest ? [dest] : []), ...(me ? [me] : []), ...others];
      const first = points[0] as MapPin;
      if (points.length === 1) map.moveTo(first, { zoom: 16 });
      else map.fit(points, 64, 17);
    }
  }, [ready, me, others]);

  // Lugares sugeridos: pins numerados; o selecionado fica em destaque.
  useEffect(() => {
    const state = live.current;
    if (!ready || !state) return;
    const { map } = state;
    const wanted = new Set(places.map((p) => p.key));
    for (const [key, marker] of state.places) {
      if (!wanted.has(key)) {
        marker.remove();
        state.places.delete(key);
      }
    }
    places.forEach((place, index) => {
      let marker = state.places.get(place.key);
      if (!marker) {
        const el = pinElement('pin pin--place', String(index + 1));
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', place.name);
        el.tabIndex = 0;
        el.addEventListener('click', (event) => {
          event.stopPropagation();
          pickRef.current?.(place.key);
        });
        marker = map.addMarker(el, place, 'center');
        state.places.set(place.key, marker);
      }
      marker.element.classList.toggle('pin--selected', place.key === selectedKey);
    });
  }, [ready, places, selectedKey]);

  // Lugar escolhido pelos dois.
  useEffect(() => {
    const state = live.current;
    if (!ready || !state) return;
    const { map } = state;
    if (!destination) {
      state.dest?.remove();
      state.dest = undefined;
      return;
    }
    if (state.dest) state.dest.setPosition(destination);
    else {
      const el = pinElement('pin pin--dest', '★');
      el.setAttribute('aria-label', destination.name);
      state.dest = map.addMarker(el, destination, 'center');
    }
  }, [ready, destination]);

  // Rota de cada um até o lugar: trajeto de verdade, ou linha reta tracejada se não houver.
  useEffect(() => {
    const state = live.current;
    if (!ready || !state) return;
    // As cores das rotas vêm dos mesmos tokens da legenda (você = marca, a outra pessoa = aviso).
    const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    const lines: MapLine[] = [];
    if (destination) {
      for (const [who, route] of [['me', routes?.me], ['them', routes?.them]] as const) {
        if (!route) continue;
        const points = route.line ? route.line.map(([lng, lat]) => ({ lat, lng })) : [route.from, destination];
        lines.push({ points, color: who === 'me' ? css('--brand', 'blue') : css('--warn', 'orange'), dashed: route.line === null });
      }
    }
    state.map.setLines(lines);
  }, [ready, destination, routes]);

  // Ao escolher o lugar, enquadra os dois e o destino.
  useEffect(() => {
    const state = live.current;
    if (!ready || !state || !destination) return;
    const framed = framePlaces ? places : [];
    const key = `${destination.lat},${destination.lng}|${framed.map((p) => p.key).join(',')}`;
    if (state.destKey === key) return;
    state.destKey = key;
    const points: MapPin[] = [destination, ...(me ? [me] : []), ...others, ...framed];
    state.map.fit(points, 64, 17, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, destination, framePlaces ? places : undefined]);

  // "Centralizar": reenquadra tudo o que está no mapa, só no toque do botão.
  useEffect(() => {
    const state = live.current;
    if (!ready || !state || recenter === 0) return;
    const points: MapPin[] = [...(destination ? [destination] : []), ...(me ? [me] : []), ...others, ...places];
    const first = points[0];
    if (!first) return;
    if (points.length === 1) state.map.moveTo(first, { zoom: 16, animate: true });
    else state.map.fit(points, 64, 17, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, recenter]);

  return <div ref={box} className="matchmap" role="region" aria-label={t('Mapa com a posição de vocês dois')} />;
}
