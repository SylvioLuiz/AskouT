// Histórico dos seus flashes (aba "Flashes" de Suas interações): tipos da API e as regras que não dependem de tela.
import { intlLocale, t } from './i18n/index.ts';

export interface PastFlashItem {
  id: string;
  kind: 'IMAGE' | 'VIDEO';
  caption: string | null;
  createdAt: string;
}

export interface PastFlashGroup {
  eventId: string;
  /** null: o evento não abre mais para você (foi fechado ou ficou privado). Os flashes continuam seus. */
  event: { id: string; title: string; startsAt: string | null; endsAt: string | null; place: string | null } | null;
  items: PastFlashItem[];
}

export interface PastFlashPage {
  groups: PastFlashGroup[];
  nextCursor: string | null;
}

/**
 * Junta a página nova na lista: o mesmo evento pode continuar na página seguinte e fica num grupo só
 * (o primeiro lugar em que apareceu), sem repetir flashes.
 */
export function mergePastFlashes(current: readonly PastFlashGroup[], next: readonly PastFlashGroup[]): PastFlashGroup[] {
  const out = current.map((g) => ({ ...g, items: [...g.items] }));
  const seen = new Set(out.flatMap((g) => g.items.map((i) => i.id)));
  for (const group of next) {
    const items = group.items.filter((i) => !seen.has(i.id));
    for (const i of items) seen.add(i.id);
    const existing = out.find((g) => g.eventId === group.eventId);
    if (existing) existing.items.push(...items);
    else if (items.length > 0) out.push({ ...group, items });
  }
  return out;
}

/** Nome do arquivo baixado, sem extensão: "askout-piquenique-12-03-2026-2". */
export function pastFlashFileName(group: Pick<PastFlashGroup, 'event'>, item: Pick<PastFlashItem, 'createdAt'>, index: number): string {
  const d = new Date(item.createdAt);
  const day = Number.isNaN(d.getTime()) ? '' : `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  return ['askout', group.event?.title ?? 'flash', day, String(index + 1)].filter(Boolean).join(' ');
}

/** Extensão do vídeo pelo tipo, para o arquivo abrir no aparelho. */
export function videoExtension(type: string): string {
  const mime = type.split(';')[0]!.trim().toLowerCase();
  return mime === 'video/quicktime' ? 'mov' : mime === 'video/webm' ? 'webm' : 'mp4';
}

/** "Publicado em 12 de março" (com o ano só se for de outro ano). */
export function postedOn(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const date = d.toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  return t('Publicado em {date}', { date });
}
