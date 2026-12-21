import { useEffect, useRef, useState } from 'react';
import { Sheet } from './agenda.tsx';
import { CalendarPlusIcon, CameraIcon, ChevronRightIcon, LocationIcon, PartyIcon, UsersIcon, PhotoIcon, QrIcon } from './icons.tsx';
import { CheckinScanSheet } from './checkin-scanner.tsx';
import { navigate, rememberScroll } from '../router.tsx';
import { api } from '../client.ts';
import { liveFlashTargets } from '../lib/flash-targets.ts';
import type { GoingEvent } from '../lib/types.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';

/** Rotas de criar: postagem (sempre num evento ou local) ou evento (tela única do evento). */
export const CREATE_POST_PATH = '/criar';
export const CREATE_EVENT_PATH = '/criar?tipo=evento';
export const CREATE_GROUP_PATH = '/grupos?criar=1';
/** Para donos e organizadores: abrem direto a folha certa em Meus locais (o pedido continua indo para análise). */
export const CREATE_VENUE_PATH = '/locais?criar=local';
export const CREATE_ORG_PATH = '/locais?criar=organizacao';

/** "22:00–03:00 · Bar do Zé", na hora do aparelho. */
function liveLabel(event: GoingEvent): string {
  const hm = (iso: string) => new Date(iso).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' });
  const when = `${hm(event.startsAt)}–${hm(event.endsAt)}`;
  return event.venueName ? `${when} · ${event.venueName}` : when;
}

/**
 * Folha do botão +: no topo, local e organização (pouco usados); no meio, postagem e grupo; depois, check-in pelo QR de um local; embaixo, perto do polegar, criar evento.
 * Se algum evento que você vai está acontecendo agora, aparece também "Flash", logo acima de criar evento: com um evento só, já abre a câmera dele;
 * com mais de um, pergunta em qual primeiro.
 */
export function CreateChooser({ onClose, onFlash }: { onClose: () => void; onFlash?: (eventId: string) => void }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [live, setLive] = useState<GoingEvent[]>([]);
  const [picking, setPicking] = useState(false);
  const [scanning, setScanning] = useState(false);

  // Eventos acontecendo agora; se a busca falhar, a folha segue sem a opção de flash.
  useEffect(() => {
    if (!onFlash) return;
    let alive = true;
    api.myGoingEvents().then(
      (r) => alive && setLive(liveFlashTargets(r.items, Date.now())),
      () => undefined,
    );
    return () => {
      alive = false;
    };
    // Busca uma vez, ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A folha ganha uma entrada no histórico: o "voltar" (do celular ou do navegador) fecha a folha em vez de sair da tela.
  useEffect(() => {
    const onEntry = () => (window.history.state as { createChooser?: boolean } | null)?.createChooser === true;
    rememberScroll();
    if (!onEntry()) {
      const state = (window.history.state as Record<string, unknown> | null) ?? {};
      const idx = typeof state.askoutIdx === 'number' ? state.askoutIdx : 0;
      window.history.pushState({ askoutIdx: idx + 1, createChooser: true }, '');
    }
    let closedByBack = false;
    const onPop = () => {
      if (onEntry()) return;
      closedByBack = true;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (closedByBack) return;
      // Fechou pelo X, arrastando ou tocando fora: tira a entrada da folha do histórico.
      window.setTimeout(() => {
        if (onEntry()) window.history.back();
      }, 0);
    };
  }, []);

  const go = (to: string) => {
    // Troca a entrada da folha pela tela escolhida: voltar dela leva direto para onde o + foi tocado.
    navigate(to, { replace: true });
    onClose();
  };
  const flash = (eventId: string) => {
    onFlash?.(eventId);
    onClose();
  };
  const startFlash = () => {
    const only = live.length === 1 ? live[0] : undefined;
    if (only) flash(only.id);
    else setPicking(true);
  };

  // Check-in: a câmera abre por cima; achando o QR, a tela do check-in toma o lugar da folha no histórico.
  if (scanning) return <CheckinScanSheet onClose={() => setScanning(false)} onFound={go} />;

  if (picking) {
    return (
      <Sheet title={t('Flash em qual evento?')} onClose={() => setPicking(false)}>
        <ul className="createpick">
          {live.map((e) => (
            <li key={e.id}>
              <button type="button" className="createpick__item" onClick={() => flash(e.id)}>
                <span className="createpick__icon" aria-hidden="true">
                  <CameraIcon />
                </span>
                <span className="createpick__text">
                  <strong>{e.title}</strong>
                  <span className="muted">{liveLabel(e)}</span>
                </span>
                <span className="createpick__chev" aria-hidden="true">
                  <ChevronRightIcon />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    );
  }

  const secondary = [
    { to: CREATE_POST_PATH, icon: <PhotoIcon />, title: t('Postagem'), text: t('Fotos ou vídeo de onde você foi.') },
    { to: CREATE_GROUP_PATH, icon: <UsersIcon />, title: t('Grupo'), text: t('Sua turma recebe os eventos juntos.') },
  ];
  const business = [
    { to: CREATE_VENUE_PATH, icon: <LocationIcon />, title: t('Local') },
    { to: CREATE_ORG_PATH, icon: <PartyIcon />, title: t('Atlética ou organização') },
  ];
  // De cima para baixo, do menos ao mais usado: o que se cria toda hora (evento e, quando há, flash) fica embaixo, perto do polegar.
  return (
    <Sheet title={t('O que você quer criar?')} onClose={onClose}>
      <div className="createpick__biz">
        <p className="createpick__lead muted">{t('Tem um bar ou organiza rolês? Crie a página:')}</p>
        <div className="createpick__chips">
          {business.map((o) => (
            <button key={o.to} type="button" className="createpick__chip" onClick={() => go(o.to)}>
              <span className="createpick__chipicon" aria-hidden="true">
                {o.icon}
              </span>
              {o.title}
            </button>
          ))}
        </div>
        <p className="createpick__note muted">{t('Um administrador do AskouT analisa cada pedido antes de a página ir ao ar.')}</p>
      </div>
      <ul className="createpick createpick--tiles">
        {secondary.map((o) => (
          <li key={o.to}>
            <button type="button" className="createpick__tile" onClick={() => go(o.to)}>
              <span className="createpick__icon" aria-hidden="true">
                {o.icon}
              </span>
              <span className="createpick__text">
                <strong>{o.title}</strong>
                <span className="muted">{o.text}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ul className="createpick">
        <li>
          <button type="button" className="createpick__item" onClick={() => setScanning(true)}>
            <span className="createpick__icon" aria-hidden="true">
              <QrIcon />
            </span>
            <span className="createpick__text">
              <strong>{t('Check-in')}</strong>
              <span className="muted">{t('Leia o QR code do lugar onde você está. Cada lugar diferente conta para o selo Explorador.')}</span>
            </span>
            <span className="createpick__chev" aria-hidden="true">
              <ChevronRightIcon />
            </span>
          </button>
        </li>
        {live.length > 0 ? (
          <li>
            <button type="button" className="createpick__item" onClick={startFlash}>
              <span className="createpick__icon createpick__icon--live" aria-hidden="true">
                <CameraIcon />
              </span>
              <span className="createpick__text">
                <strong>{t('Flash')}</strong>
                <span className="muted">{live.length === 1 && live[0] ? t('Foto ou vídeo agora em {title}.', { title: live[0].title }) : t('Foto ou vídeo agora num dos {count} eventos acontecendo.', { count: live.length })}</span>
              </span>
              <span className="createpick__chev" aria-hidden="true">
                <ChevronRightIcon />
              </span>
            </button>
          </li>
        ) : null}
        <li>
          <button type="button" className="createpick__item createpick__item--main" onClick={() => go(CREATE_EVENT_PATH)}>
            <span className="createpick__icon" aria-hidden="true">
              <CalendarPlusIcon />
            </span>
            <span className="createpick__text">
              <strong>{t('Criar evento')}</strong>
              <span className="muted">{t('Marque um rolê com dia e hora e chame a galera.')}</span>
            </span>
            <span className="createpick__chev" aria-hidden="true">
              <ChevronRightIcon />
            </span>
          </button>
        </li>
      </ul>
    </Sheet>
  );
}
