import { randomUUID } from 'node:crypto';
import { notFound, forbidden, validationError } from './errors.ts';
import { baseMime } from './media.ts';
import type { CoreDeps } from './ports.ts';
import { canManageVenue } from './venue-access.ts';

/** Texto do cardápio: até 8.000 caracteres (um bloco de notas de um bar cabe com folga). */
export const MENU_TEXT_MAX = 8000;
/** Arquivos por cardápio (PDFs e fotos somados). */
export const MENU_FILES_MAX = 12;
export const MENU_PDF_MAX_BYTES = 10 * 1024 * 1024;
export const MENU_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const MENU_SECTIONS_MAX = 60;
const MENU_ITEMS_MAX = 400;
const MENU_LINE_MAX = 160;

export interface MenuItem {
  name: string;
  /** Preço como o dono escreveu ("25", "25,90"), sem o "R$". */
  price: string | null;
}

export interface MenuSection {
  /** Nome da seção ("Drinks"); null quando o bloco é só uma lista. */
  title: string | null;
  items: MenuItem[];
}

export interface MenuFileView {
  id: string;
  kind: 'PDF' | 'IMAGE';
  url: string;
  size: number;
}

export interface MenuView {
  text: string | null;
  sections: MenuSection[];
  files: MenuFileView[];
  updatedAt: string;
}

export function menuFilePath(id: string): string {
  return `/venue-menu-files/${id}`;
}

const BULLET_RE = /^\s*(?:[-*•·–]|\d{1,3}[.)])\s+/;
// Preço no fim da linha, depois de espaço, pontos, traço ou dois-pontos: "Caipirinha ..... R$ 25,90".
const PRICE_RE = /(?:\s|\.{2,}|[-–:|])\s*(?:R\$\s*)?(\d{1,5}(?:[.,]\d{1,2})?)\s*$/i;

function splitPrice(line: string): MenuItem {
  const clean = line.replace(BULLET_RE, '').trim();
  const m = PRICE_RE.exec(clean);
  if (m && m.index > 0) {
    const name = clean.slice(0, m.index).replace(/[\s.\-–:|]+$/, '').trim();
    if (name) return { name, price: m[1] as string };
  }
  return { name: clean, price: null };
}

const indentOf = (line: string) => (/^[\t ]*/.exec(line)?.[0] ?? '').replace(/\t/g, '    ').length;

/**
 * Lê o cardápio escrito como num bloco de notas. Cada bloco (separado por linha em branco) é uma seção: a primeira
 * linha é o nome e as outras, os itens. Com recuo, a linha sem recuo é a seção e as recuadas são os itens. Um bloco
 * de uma linha só, sem preço, vira o título da seção seguinte. Preço no fim da linha é opcional.
 */
export function parseMenuText(text: string): MenuSection[] {
  const sections: MenuSection[] = [];
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n[\t ]*\n+/);
  let pendingTitle: string | null = null;
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '').map((l) => Array.from(l).slice(0, MENU_LINE_MAX).join(''));
    if (lines.length === 0) continue;
    const base = Math.min(...lines.map(indentOf));
    const indented = lines.some((l) => indentOf(l) > base);
    if (indented) {
      let current: MenuSection | null = null;
      for (const line of lines) {
        if (indentOf(line) === base) {
          current = { title: line.trim().replace(/:$/, ''), items: [] };
          sections.push(current);
        } else {
          if (!current) sections.push((current = { title: pendingTitle, items: [] }));
          current.items.push(splitPrice(line));
        }
      }
      pendingTitle = null;
      continue;
    }
    if (lines.length === 1) {
      const only = splitPrice(lines[0] as string);
      if (only.price === null && !BULLET_RE.test(lines[0] as string)) {
        if (pendingTitle !== null) sections.push({ title: pendingTitle, items: [] });
        pendingTitle = only.name.replace(/:$/, '');
        continue;
      }
      sections.push({ title: pendingTitle, items: [only] });
      pendingTitle = null;
      continue;
    }
    const first = lines[0] as string;
    const head = splitPrice(first);
    const firstIsTitle = pendingTitle === null && head.price === null && !BULLET_RE.test(first);
    const title = firstIsTitle ? head.name.replace(/:$/, '') : pendingTitle;
    sections.push({ title, items: (firstIsTitle ? lines.slice(1) : lines).map(splitPrice) });
    pendingTitle = null;
  }
  if (pendingTitle !== null) sections.push({ title: pendingTitle, items: [] });
  // Teto para um texto colado errado não virar uma página sem fim.
  let budget = MENU_ITEMS_MAX;
  return sections.slice(0, MENU_SECTIONS_MAX).map((s) => {
    const items = s.items.slice(0, Math.max(0, budget));
    budget -= items.length;
    return { title: s.title, items };
  });
}

/** Confere o arquivo pelo tipo e pelos primeiros bytes. */
export function parseMenuFile(mimeInput: unknown, bytes: unknown): { mime: string; data: Uint8Array } {
  const mime = baseMime(mimeInput);
  const fail = (message: string) => validationError(message, { file: message });
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw fail('Arquivo vazio');
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === 'application/pdf') {
    if (b.length > MENU_PDF_MAX_BYTES) throw fail('O PDF passa de 10 MB');
    if (b.subarray(0, 5).toString('latin1') !== '%PDF-') throw fail('O arquivo não parece ser um PDF');
    return { mime, data: new Uint8Array(b) };
  }
  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
    if (b.length > MENU_IMAGE_MAX_BYTES) throw fail('A foto passa de 2 MB');
    const ok =
      (mime === 'image/jpeg' && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
      (mime === 'image/png' && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
      (mime === 'image/webp' && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP');
    if (!ok) throw fail('O arquivo não parece ser do tipo informado');
    return { mime, data: new Uint8Array(b) };
  }
  throw fail('Envie um PDF ou uma foto (JPEG, PNG ou WebP)');
}

/** Cardápio do local: o dono ou gerente cadastra; qualquer pessoa vê na página do local. */
export class VenueMenuService {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  private async managed(actorId: string, venueId: string) {
    const venue = await this.deps.places.findVenue(venueId);
    if (!venue) throw notFound('Local não encontrado');
    if (!(await canManageVenue(this.deps.places, actorId, venue))) throw forbidden('Só quem administra o local muda o cardápio');
    return venue;
  }

  /** Cardápio para a página do local. null quando não tem nada cadastrado. */
  async view(venueId: string): Promise<MenuView | null> {
    const venue = await this.deps.places.findVenue(venueId);
    if (!venue) throw notFound('Local não encontrado');
    const menu = await this.deps.discovery.getMenu(venueId);
    if (!menu || (menu.text === null && menu.files.length === 0)) return null;
    return {
      text: menu.text,
      sections: menu.text ? parseMenuText(menu.text) : [],
      files: menu.files.map((f) => ({ id: f.id, kind: f.mime === 'application/pdf' ? 'PDF' : 'IMAGE', url: menuFilePath(f.id), size: f.size })),
      updatedAt: menu.updatedAt.toISOString(),
    };
  }

  /** Grava o texto do cardápio. Texto vazio apaga só o texto. */
  async setText(actorId: string, venueId: string, input: unknown): Promise<MenuView | null> {
    await this.managed(actorId, venueId);
    if (input !== null && typeof input !== 'string') throw validationError('Dados inválidos', { text: 'Envie o cardápio em texto' });
    const text = typeof input === 'string' ? input.replace(/\r\n?/g, '\n').replace(/\s+$/, '').replace(/^\n+/, '') : '';
    if (Array.from(text).length > MENU_TEXT_MAX) throw validationError('Dados inválidos', { text: `O cardápio pode ter até ${MENU_TEXT_MAX} caracteres` });
    await this.deps.discovery.setMenuText(venueId, text === '' ? null : text, this.deps.clock.now());
    return this.view(venueId);
  }

  /** Acrescenta um PDF ou uma foto no fim do cardápio. */
  async addFile(actorId: string, venueId: string, mime: unknown, bytes: unknown): Promise<MenuView | null> {
    await this.managed(actorId, venueId);
    const file = parseMenuFile(mime, bytes);
    const ok = await this.deps.discovery.addMenuFile({ id: randomUUID(), venueId, mime: file.mime, createdAt: this.deps.clock.now() }, file.data, MENU_FILES_MAX);
    if (!ok) throw validationError('Cardápio cheio', { file: `O cardápio pode ter até ${MENU_FILES_MAX} arquivos. Tire um antes de enviar outro.` });
    return this.view(venueId);
  }

  async removeFile(actorId: string, venueId: string, fileId: string): Promise<MenuView | null> {
    await this.managed(actorId, venueId);
    if (!(await this.deps.discovery.deleteMenuFile(venueId, fileId, this.deps.clock.now()))) throw notFound('Arquivo não encontrado');
    return this.view(venueId);
  }

  /** Bytes do arquivo para mostrar ou baixar. */
  async file(fileId: string): Promise<{ mime: string; data: Uint8Array }> {
    const file = await this.deps.discovery.findMenuFile(fileId);
    if (!file) throw notFound('Arquivo não encontrado');
    return { mime: file.mime, data: file.data };
  }
}
