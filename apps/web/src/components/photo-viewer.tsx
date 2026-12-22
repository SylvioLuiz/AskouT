import { flyHome, heroImageKey } from '../lib/hero.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { swipeAxis } from '../lib/media-gallery.ts';
import { createPortal } from 'react-dom';
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, XIcon } from './icons.tsx';
import { api } from '../client.ts';
import type { PostImage } from '../lib/types.ts';
import { rememberScroll } from '../router.tsx';
import { fetchImage, saveImages } from '../lib/save-file.ts';
import { showToast } from '../lib/toast.ts';
import { t } from '../lib/i18n/index.ts';
import { DISMISS_MS, exitAlong, exitInPlace, exitInto, exitTransform, pullScale } from '../lib/photo-dismiss.ts';
import type { Exit } from '../lib/photo-dismiss.ts';

/** Sem animação para quem pediu menos movimento no aparelho. */
function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/**
 * Anima a saída da foto (`el`) e escurece o fundo (`root`); depois chama `done`.
 * `root` ganha a classe `closing` para os botões e barras sumirem junto.
 */
export function playDismiss(el: HTMLElement | null, exit: Exit, root: HTMLElement | null, closingClass: string, done: () => void) {
  if (!el || reducedMotion()) return done();
  const ease = 'cubic-bezier(0.4, 0, 0.2, 1)';
  el.style.transition = `transform ${DISMISS_MS}ms ${ease}, opacity ${DISMISS_MS}ms ease-in`;
  el.style.transform = exitTransform(exit);
  el.style.opacity = '0';
  if (root) {
    root.classList.add(closingClass);
    // O fundo preto é uma camada à parte e só a opacidade dela muda (fica na GPU); animar o background-color da tela
    // inteira repintava tudo a cada quadro e a animação travava no celular.
    const bg = viewerBackdrop(root);
    if (bg) {
      bg.style.transition = `opacity ${DISMISS_MS}ms ease`;
      bg.style.opacity = '0';
    }
  }
  window.setTimeout(done, DISMISS_MS);
}

/** Camada do fundo preto do visualizador (o escurecido muda só a opacidade dela). */
export function viewerBackdrop(root: HTMLElement | null): HTMLElement | null {
  return root?.querySelector<HTMLElement>(':scope > .viewerbg') ?? null;
}

/** Centro da foto sem a transformação que ela tem agora (deslocamento `shift`; a escala é pelo centro e não o move). */
export function layoutCenter(el: HTMLElement, shift: { x: number; y: number }) {
  const rect = el.getBoundingClientRect();
  return { x: rect.left + rect.width / 2 - shift.x, y: rect.top + rect.height / 2 - shift.y };
}

/** Arrasto vertical a partir do qual a foto fecha. */
const CLOSE_DRAG = 120;

/**
 * O "voltar" do aparelho (e do navegador) fecha a tela cheia em vez de sair da página.
 * O React (StrictMode, em desenvolvimento) monta, desmonta e monta de novo na hora: por isso o "voltar" da saída
 * espera um instante e só acontece se a foto não reabriu, e a reabertura reaproveita a entrada do histórico.
 * `backFirst`: antes de fechar, o "voltar" desfaz outra coisa (ex.: tira o zoom); devolve true se desfez, e a foto fica aberta.
 */
export function useCloseOnBack(onClose: () => void, backFirst?: () => boolean) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const backFirstRef = useRef(backFirst);
  backFirstRef.current = backFirst;
  const mounts = useRef(0);
  useEffect(() => {
    mounts.current += 1;
    const mount = mounts.current;
    const onViewerEntry = () => (window.history.state as { photoViewer?: boolean } | null)?.photoViewer === true;
    rememberScroll();
    if (!onViewerEntry()) window.history.pushState({ photoViewer: true }, '');
    let closedByBack = false;
    const onPop = () => {
      if (onViewerEntry()) return;
      if (backFirstRef.current?.()) {
        // Desfez o zoom: a foto continua aberta, então volta a ter a entrada para o próximo "voltar" fechar.
        window.history.pushState({ photoViewer: true }, '');
        return;
      }
      closedByBack = true;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onPop);
      document.body.style.overflow = overflow;
      // Cada camada devolve o `overflow` que viu ao abrir. Fechando junto com uma folha aberta por cima (menu ⋯,
      // curtidas, marcar), a folha desmonta depois e devolve o `hidden` dela: a página de trás ficava sem rolar.
      // Depois que tudo desmontou, sem nenhuma camada aberta, a página volta a rolar.
      window.setTimeout(() => {
        if (document.body.style.overflow === 'hidden' && !document.querySelector('.sheet, [aria-modal="true"]')) document.body.style.overflow = '';
      }, 0);
      if (closedByBack) return;
      window.setTimeout(() => {
        if (mounts.current === mount && onViewerEntry()) window.history.back();
      }, 0);
    };
  }, []);
}

/**
 * Fotos do post em tela cheia: arrasta para o lado entre as fotos, pinça para dar zoom,
 * fecha no X, no Esc, arrastando para baixo ou no "voltar" do aparelho.
 */
export function PhotoViewer({
  images,
  start,
  onClose,
  downloadName,
  onIndex,
  footer,
  brand = false,
  actions,
  onTap,
  overlay,
}: {
  images: PostImage[];
  start: number;
  onClose: () => void;
  /** Com nome: mostra o botão de baixar (só fotos enviadas, nunca as do Google). */
  downloadName?: string;
  /** Avisa qual foto está na tela (o álbum mostra as curtidas e marcações dela). */
  onIndex?: (index: number) => void;
  /** Barra embaixo da foto (curtidas, marcados, menu). */
  footer?: ReactNode;
  /** Botões de baixar e fechar na cor do app. */
  brand?: boolean;
  /** Botões a mais no topo, antes de baixar e fechar (ex.: menu ⋯). */
  actions?: ReactNode;
  /** Toque rápido na foto (não o duplo): ponto tocado na foto, de 0 a 1; nulo se caiu fora dela. */
  onTap?: (index: number, point: { x: number; y: number } | null) => void;
  /** Por cima da foto, no tamanho dela (marcações). */
  overlay?: (index: number) => ReactNode;
}) {
  const photos = images.filter((image) => image.path && !image.videoPath);
  const first = Math.max(0, photos.findIndex((p) => p.id === images[start]?.id));
  const [index, setIndex] = useState(first);
  const track = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const closeBtn = useRef<HTMLButtonElement>(null);
  const closing = useRef(false);

  /**
   * Fecha animando: a foto volta para o lugar dela na tela de trás. Quando esse lugar não está à vista: pelo X ela
   * encolhe para dentro do botão; arrastada, sai na direção do arrasto; pelo Esc ou pelo "voltar", diminui no lugar.
   */
  function dismiss(how: 'x' | 'drag' | 'still', drag?: { x: number; y: number }) {
    if (closing.current) return;
    closing.current = true;
    const root = rootRef.current;
    const finish = () => closeRef.current();
    const open = photos[indexRef.current];
    const shown = currentImg();
    const home = open && shown ? flyHome(shown, heroImageKey(open.id)) : undefined;
    if (home !== undefined) {
      root?.classList.add('photoview--closing');
      const bg = viewerBackdrop(root);
      if (bg) {
        bg.style.transition = `opacity ${home}ms ease`;
        bg.style.opacity = '0';
      }
      window.setTimeout(finish, home);
      return;
    }
    if (how === 'drag' && track.current && drag) {
      return playDismiss(track.current, exitAlong(drag, drag, { width: window.innerWidth, height: window.innerHeight }), root, 'photoview--closing', finish);
    }
    const img = currentImg();
    if (!img) return finish();
    const z = zoom.current;
    const button = closeBtn.current?.getBoundingClientRect();
    const exit =
      how === 'x' && button
        ? exitInto(layoutCenter(img, z), { width: img.offsetWidth, height: img.offsetHeight }, button)
        : exitInPlace(z, z.scale);
    playDismiss(img, exit, root, 'photoview--closing', finish);
  }
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  // Começa na foto tocada, sem animação.
  useLayoutEffect(() => {
    const el = track.current;
    if (el) el.scrollLeft = first * el.clientWidth;
  }, [first]);

  // Com zoom, o "voltar" (e o Esc) primeiro tira o zoom; só o seguinte fecha a foto, como nos apps de galeria.
  const unzoom = () => {
    if (zoom.current.scale <= 1) return false;
    setZoom(1, 0, 0, true);
    return true;
  };
  useCloseOnBack(() => dismissRef.current('still'), unzoom);

  // Zoom de pinça (dois dedos) e toque duplo, feito aqui: no app a página não tem zoom do navegador.
  // Com zoom, um dedo anda pela foto e a troca de foto e o arrasto para fechar ficam parados.
  const zoom = useRef({ scale: 1, x: 0, y: 0 });
  const [zoomed, setZoomed] = useState(false);
  const indexRef = useRef(first);
  function currentImg(): HTMLImageElement | null {
    return (track.current?.children[indexRef.current] as HTMLElement | undefined)?.querySelector('img') ?? null;
  }
  function paintZoom(animate: boolean) {
    const img = currentImg();
    const z = zoom.current;
    if (!img) return;
    img.style.transition = animate ? 'transform 180ms ease' : 'none';
    img.style.transform = z.scale === 1 ? '' : `translate(${z.x}px, ${z.y}px) scale(${z.scale})`;
  }
  function clampPan() {
    const img = currentImg();
    const z = zoom.current;
    if (!img) return;
    const maxX = (img.clientWidth * (z.scale - 1)) / 2;
    const maxY = (img.clientHeight * (z.scale - 1)) / 2;
    z.x = Math.min(maxX, Math.max(-maxX, z.x));
    z.y = Math.min(maxY, Math.max(-maxY, z.y));
  }
  function setZoom(scale: number, x: number, y: number, animate: boolean) {
    zoom.current = { scale, x, y };
    if (scale <= 1.01) zoom.current = { scale: 1, x: 0, y: 0 };
    else clampPan();
    paintZoom(animate);
    setZoomed(zoom.current.scale > 1);
  }
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let pinch: { dist: number; scale: number; x: number; y: number; mx: number; my: number } | undefined;
    let pan: { x: number; y: number; zx: number; zy: number } | undefined;
    let lastTap = 0;
    let tapTimer: number | undefined;
    let tapStart: { x: number; y: number; t: number } | undefined;
    const dist = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const onStart = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      tapStart = a && !b ? { x: a.clientX, y: a.clientY, t: Date.now() } : undefined;
      if (a && b) {
        pan = undefined;
        pull.current = undefined;
        pinch = { dist: dist(a, b), scale: zoom.current.scale, x: zoom.current.x, y: zoom.current.y, mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2 };
      } else if (a && zoom.current.scale > 1) {
        pan = { x: a.clientX, y: a.clientY, zx: zoom.current.x, zy: zoom.current.y };
      }
    };
    const onMove = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      if (pinch && a && b) {
        e.preventDefault();
        const scale = Math.min(5, Math.max(1, (pinch.scale * dist(a, b)) / pinch.dist));
        const mx = (a.clientX + b.clientX) / 2;
        const my = (a.clientY + b.clientY) / 2;
        setZoom(scale, pinch.x + (mx - pinch.mx), pinch.y + (my - pinch.my), false);
      } else if (pan && a) {
        e.preventDefault();
        setZoom(zoom.current.scale, pan.zx + (a.clientX - pan.x), pan.zy + (a.clientY - pan.y), false);
      }
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = undefined;
      if (e.touches.length === 0) {
        pan = undefined;
        // Toque duplo: aproxima onde tocou; com zoom, volta ao normal.
        const touch = e.changedTouches[0];
        const now = Date.now();
        const quick = touch && tapStart && now - tapStart.t < 300 && Math.hypot(touch.clientX - tapStart.x, touch.clientY - tapStart.y) < 10;
        if (touch && e.changedTouches.length === 1 && now - lastTap < 280) {
          lastTap = 0;
          window.clearTimeout(tapTimer);
          if (zoom.current.scale > 1) setZoom(1, 0, 0, true);
          else {
            const rect = el.getBoundingClientRect();
            setZoom(2.5, (rect.left + rect.width / 2 - touch.clientX) * 1.5, (rect.top + rect.height / 2 - touch.clientY) * 1.5, true);
          }
        } else {
          lastTap = now;
          if (quick && touch && zoom.current.scale === 1) {
            const at = { x: touch.clientX, y: touch.clientY };
            window.clearTimeout(tapTimer);
            tapTimer = window.setTimeout(() => tapRef.current(at.x, at.y), 280);
          }
        }
      }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      window.clearTimeout(tapTimer);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Toque rápido: diz onde caiu na foto aberta. */
  const tapRef = useRef((x: number, y: number) => {});
  tapRef.current = (x: number, y: number) => {
    if (!onTap) return;
    const img = currentImg();
    const rect = img?.getBoundingClientRect();
    const inside = rect && rect.width > 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    onTap(indexRef.current, inside && rect ? { x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height } : null);
  };
  const mouseTap = useRef<number | undefined>(undefined);
  // Trocou de foto: a anterior volta ao normal.
  useEffect(() => {
    const prev = currentImg();
    indexRef.current = index;
    if (prev && prev !== currentImg()) prev.style.transform = '';
    zoom.current = { scale: 1, x: 0, y: 0 };
    setZoomed(false);
    onIndex?.(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // Arrastar para baixo (ou para cima) fecha, como nas fotos do chat. Com zoom de pinça, o arrasto é para andar na foto.
  const rootRef = useRef<HTMLDivElement>(null);
  const pull = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y' | undefined; dx: number; dy: number } | undefined>(undefined);
  // A foto acompanha o dedo (para qualquer lado, depois que o arrasto virou vertical) e vai diminuindo um pouco.
  function paintPull(dx: number, dy: number, animate: boolean) {
    const el = track.current;
    const root = rootRef.current;
    if (el) {
      el.style.transition = animate ? 'transform 200ms ease' : 'none';
      el.style.transform = dx || dy ? `translate(${dx}px, ${dy}px) scale(${pullScale(dx, dy)})` : '';
    }
    const bg = viewerBackdrop(root);
    if (bg) {
      bg.style.transition = animate ? 'opacity 200ms ease' : 'none';
      bg.style.opacity = String(Math.max(0.3, 1 - Math.hypot(dx, dy) / 400));
    }
  }
  function pullDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (pull.current) {
      // Segundo dedo: é pinça, não arrasto.
      pull.current = undefined;
      paintPull(0, 0, true);
      return;
    }
    if (closing.current) return;
    if ((window.visualViewport?.scale ?? 1) > 1.01 || zoom.current.scale > 1) return;
    if ((e.target as HTMLElement).closest('button, a, .photoview__foot')) return;
    pull.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: undefined, dx: 0, dy: 0 };
  }
  function pullMove(e: ReactPointerEvent<HTMLDivElement>) {
    const p = pull.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.axis) {
      p.axis = swipeAxis(e.clientX - p.x, e.clientY - p.y);
      if (p.axis === 'x') pull.current = undefined;
      if (p.axis !== 'y') return;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    p.dx = e.clientX - p.x;
    p.dy = e.clientY - p.y;
    paintPull(p.dx, p.dy, false);
  }
  function pullUp(e: ReactPointerEvent<HTMLDivElement>) {
    const p = pull.current;
    if (!p || p.id !== e.pointerId) return;
    pull.current = undefined;
    if (p.axis !== 'y') return;
    if (e.type === 'pointerup' && Math.abs(p.dy) > CLOSE_DRAG) return dismiss('drag', { x: p.dx, y: p.dy });
    paintPull(0, 0, true);
  }

  function go(to: number) {
    const el = track.current;
    if (!el) return;
    const next = Math.min(photos.length - 1, Math.max(0, to));
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !unzoom()) dismiss('still');
      if (event.key === 'ArrowRight') go(index + 1);
      if (event.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const [saving, setSaving] = useState(false);
  const current = photos[index];
  const canDownload = downloadName !== undefined && current?.kind === 'UPLOAD';
  async function download() {
    if (!current?.path || saving) return;
    setSaving(true);
    try {
      const src = /^(https?:|blob:|data:)/.test(current.path) ? current.path : api.assetUrl(current.path);
      const blob = await fetchImage(src);
      const name = photos.length > 1 ? `${downloadName}-${index + 1}` : downloadName!;
      if (await saveImages([{ blob, name }])) showToast(t('Foto salva'), 1400);
    } catch {
      showToast(t('Não foi possível baixar a foto.'), 2000);
    }
    setSaving(false);
  }

  if (photos.length === 0) return null;
  return createPortal(
    <div
      ref={rootRef}
      className={`photoview${brand ? ' photoview--brand' : ''}${zoomed ? ' photoview--zoomed' : ''}${footer ? ' photoview--foot' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('Foto em tela cheia')}
      onPointerDown={pullDown}
      onPointerMove={pullMove}
      onPointerUp={pullUp}
      onPointerCancel={pullUp}
    >
      <div className="viewerbg" aria-hidden="true" />
      <div
        className="photoview__track"
        ref={track}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (el.clientWidth > 0) setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
      >
        {photos.map((photo, i) => (
          <figure key={photo.id} className="photoview__slide" aria-label={t('Foto {index} de {total}', { index: i + 1, total: photos.length })}>
            <span className="photoview__imgbox">
              <img
                src={/^(https?:|blob:|data:)/.test(photo.path!) ? photo.path! : api.assetUrl(photo.path!)}
                data-hero={heroImageKey(photo.id)}
                alt=""
                decoding="async"
                referrerPolicy="no-referrer"
                draggable={false}
                onClick={(e) => {
                  // Mouse: um clique é toque rápido; dois, zoom (o toque do dedo é tratado acima).
                  if (!onTap || (e.nativeEvent as PointerEvent).pointerType === 'touch' || e.detail === 0) return;
                  window.clearTimeout(mouseTap.current);
                  if (e.detail !== 1) return;
                  const { clientX, clientY } = e;
                  mouseTap.current = window.setTimeout(() => tapRef.current(clientX, clientY), 250);
                }}
                onDoubleClick={(e) => {
                  window.clearTimeout(mouseTap.current);
                  if (e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === 'touch') return;
                  setZoom(zoom.current.scale > 1 ? 1 : 2.5, 0, 0, true);
                }}
              />
              {overlay && !zoomed ? overlay(i) : null}
            </span>
            {photo.kind === 'PLACE' ? <figcaption>{t('Foto:')} {photo.photoAuthor ? `${photo.photoAuthor} · ` : ''}Google</figcaption> : null}
          </figure>
        ))}
      </div>
      <header className="photoview__head">
        {photos.length > 1 ? (
          <span className="photoview__count" aria-live="polite">
            {index + 1} / {photos.length}
          </span>
        ) : (
          <span />
        )}
        <span className="photoview__actions">
          {actions}
          {canDownload ? (
            <button type="button" className="photoview__btn" onClick={() => void download()} disabled={saving} aria-label={t('Baixar foto')}>
              <DownloadIcon />
            </button>
          ) : null}
          <button ref={closeBtn} type="button" className="photoview__btn" onClick={() => dismiss('x')} aria-label={t('Fechar')}>
            <XIcon />
          </button>
        </span>
      </header>
      {photos.length > 1 ? (
        <>
          <button type="button" className="photoview__nav photoview__nav--prev" onClick={() => go(index - 1)} disabled={index === 0} aria-label={t('Foto anterior')}>
            <ChevronLeftIcon />
          </button>
          <button type="button" className="photoview__nav photoview__nav--next" onClick={() => go(index + 1)} disabled={index === photos.length - 1} aria-label={t('Próxima foto')}>
            <ChevronRightIcon />
          </button>
          <div className="photoview__dots" aria-hidden="true">
            {photos.map((photo, i) => (
              <span key={photo.id} className={`photoview__dot${i === index ? ' photoview__dot--on' : ''}`} />
            ))}
          </div>
        </>
      ) : null}
      {footer ? <div className="photoview__foot">{footer}</div> : null}
    </div>,
    document.body,
  );
}

/** Foto de perfil em tela cheia (mesmo visualizador das fotos de post). */
export function AvatarViewer({ url, onClose, downloadName }: { url: string; onClose: () => void; downloadName?: string }) {
  return <PhotoViewer images={[{ id: 'avatar', kind: 'UPLOAD', path: url, photoAuthor: null }]} start={0} onClose={onClose} downloadName={downloadName} />;
}
