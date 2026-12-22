import { useEffect, useRef, useState } from 'react';
import { Sheet } from './agenda.tsx';
import { Button } from './ui.tsx';
import { checkinPathFromScan, scanFrameSize } from '../lib/checkin.ts';
import { parseCheckinQr } from '../lib/discovery.ts';
import { isNativeApp } from '../lib/store-links.ts';
import { t } from '../lib/i18n/index.ts';
import { navigate } from '../router.tsx';
import { haptic } from '../lib/haptics.ts';

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

type Decode = (video: HTMLVideoElement) => Promise<string[]>;

/** Leitor nativo do navegador (Chrome no Android): rápido e sem baixar nada. */
async function nativeDecoder(): Promise<Decode | undefined> {
  const Ctor = (globalThis as { BarcodeDetector?: (new (o: { formats: string[] }) => BarcodeDetectorLike) & { getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (!Ctor) return undefined;
  try {
    const formats = (await Ctor.getSupportedFormats?.()) ?? ['qr_code'];
    if (!formats.includes('qr_code')) return undefined;
    const detector = new Ctor({ formats: ['qr_code'] });
    return async (video) => (await detector.detect(video)).map((c) => c.rawValue);
  } catch {
    return undefined;
  }
}

/** Reserva para iPhone, WebView e navegadores sem BarcodeDetector: lê o quadro do vídeo num canvas com o jsQR. */
async function fallbackDecoder(): Promise<Decode> {
  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const size = scanFrameSize(video.videoWidth, video.videoHeight);
    if (!ctx || size.width === 0) return [];
    if (canvas.width !== size.width) canvas.width = size.width;
    if (canvas.height !== size.height) canvas.height = size.height;
    ctx.drawImage(video, 0, 0, size.width, size.height);
    const frame = ctx.getImageData(0, 0, size.width, size.height);
    const found = jsQR(frame.data, size.width, size.height, { inversionAttempts: 'attemptBoth' });
    return found?.data ? [found.data] : [];
  };
}

type ScanState = 'starting' | 'scanning' | 'unsupported' | 'denied' | 'failed';

/** Folha com a câmera aberta: lê o QR do local e já abre o check-in (`onFound` troca o jeito de ir até lá). */
export function CheckinScanSheet({ onClose, onFound }: { onClose: () => void; onFound?: (path: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ScanState>('starting');
  const [foreign, setForeign] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** QR lido: a câmera fica verde com um check por um instante antes de abrir o check-in, para dar para ver de longe. */
  const [found, setFound] = useState(false);

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unsupported');
      return;
    }
    setState('starting');
    setForeign(false);
    let stream: MediaStream | undefined;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const loop = (decode: Decode) => {
      const tick = async () => {
        if (!alive || !video.current) return;
        try {
          const values = await decode(video.current);
          for (const value of values) {
            const qr = parseCheckinQr(value);
            if (qr) {
              alive = false;
              stream?.getTracks().forEach((tr) => tr.stop());
              const path = checkinPathFromScan(qr.venueId, qr.code);
              setFound(true);
              haptic('success');
              const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
              window.setTimeout(() => {
                if (onFound) onFound(path);
                else {
                  navigate(path);
                  onClose();
                }
              }, reduce ? 250 : 650);
              return;
            }
          }
          if (values.length > 0) setForeign(true);
        } catch {
          // quadro ruim ou vídeo ainda sem imagem: tenta o próximo
        }
        if (alive) timer = setTimeout(() => void tick(), 250);
      };
      void tick();
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
      } catch (error) {
        const name = typeof error === 'object' && error !== null && 'name' in error ? String((error as { name: unknown }).name) : '';
        if (alive) setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed');
        return;
      }
      if (!alive || !video.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      let decode: Decode;
      try {
        decode = (await nativeDecoder()) ?? (await fallbackDecoder());
      } catch {
        if (alive) setState('unsupported');
        return;
      }
      if (!alive) return;
      setState('scanning');
      loop(decode);
    })();

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
    // onClose e onFound mudam a cada render de quem abriu; a câmera só reinicia com "Tentar de novo".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const camera = state === 'starting' || state === 'scanning';
  return (
    <Sheet title={t('Fazer check-in')} onClose={onClose}>
      <div className="checkscan">
        {camera ? (
          <>
            <div className="checkscan__frame">
              <video ref={video} className="checkscan__video" playsInline muted autoPlay />
              <span className="checkscan__target" aria-hidden="true" />
              {found ? <CheckFlood label={t('QR lido')} /> : null}
            </div>
            <p className={foreign ? undefined : 'muted'} role="status">
              {state === 'starting' ? t('Abrindo a câmera…') : foreign ? t('Esse QR code não é de check-in do AskouT. Procure o QR do local, na mesa ou no balcão.') : t('Aponte para o QR code do local, na mesa ou no balcão.')}
            </p>
            <p className="muted checkscan__note">{t('Cada lugar diferente conta para o selo Explorador.')}</p>
          </>
        ) : (
          <>
            <p>
              {state === 'denied'
                ? isNativeApp()
                  ? t('O AskouT não tem acesso à câmera. Libere a câmera para o AskouT nos ajustes do celular e tente de novo.')
                  : t('Sem acesso à câmera. Libere a câmera para este site ou abra a câmera do celular e aponte para o QR code do local: o link abre o check-in no AskouT.')
                : state === 'failed'
                  ? t('Não foi possível abrir a câmera. Feche outros apps que estejam usando a câmera e tente de novo.')
                  : t('Abra a câmera do celular e aponte para o QR code do local (na mesa ou no balcão). O link abre o check-in no AskouT.')}
            </p>
            {state !== 'unsupported' ? (
              <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                {t('Tentar de novo')}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Verde que cresce do centro e cobre a câmera, com o check se desenhando por cima. */
export function CheckFlood({ label }: { label: string }) {
  return (
    <span className="checkflood" role="status">
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path d="M11 25l9 9 18-19" />
      </svg>
      <span>{label}</span>
    </span>
  );
}

/** Botão "Fazer check-in": abre a câmera para ler o QR do local. */
export function CheckinButton({ label, variant = 'secondary' }: { label?: string; variant?: 'primary' | 'secondary' | 'quiet' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        {label ?? t('Fazer check-in')}
      </Button>
      {open ? <CheckinScanSheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}
