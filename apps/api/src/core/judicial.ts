import { createHash } from 'node:crypto';

/**
 * Atendimento a ordens judiciais: retenção legal (legal hold), registros de acesso (Marco Civil, art. 15) e o pacote de
 * exportação (relatório PDF, JSON, CSV e manifesto com SHA-256), montado aqui sem biblioteca externa.
 */

/** Mínimo legal: 6 meses (Marco Civil, art. 15). A margem cobre pedidos que chegam perto do prazo. */
export const ACCESS_LOG_RETENTION_DAYS = 210;
/** Um registro por pessoa, IP e superfície a cada janela (não um por requisição). */
export const ACCESS_LOG_WINDOW_MS = 10 * 60_000;
export const JUDICIAL_TIME_ZONE = 'America/Sao_Paulo';

export type JudicialScope = 'PROFILE' | 'MESSAGES' | 'CONTENT' | 'ACCESS_LOGS';
export const JUDICIAL_SCOPES: readonly JudicialScope[] = ['PROFILE', 'MESSAGES', 'CONTENT', 'ACCESS_LOGS'];
export const JUDICIAL_SCOPE_LABEL: Record<JudicialScope, string> = {
  PROFILE: 'Dados cadastrais',
  MESSAGES: 'Conversas e mensagens',
  CONTENT: 'Publicações e comentários',
  ACCESS_LOGS: 'Registros de acesso (IP, data e hora)',
};

export type AccessSurface = 'APP' | 'ADMIN';

export interface AccessLogRecord {
  id: string;
  userId: string;
  ip: string;
  /** Porta lógica de origem, quando a infraestrutura informa. Atrás de proxy normalmente fica nula. */
  port: number | null;
  userAgent: string | null;
  surface: AccessSurface;
  at: Date;
}

export interface LegalHoldRecord {
  userId: string;
  /** @usuário no momento (continua legível se a conta for apagada). */
  label: string | null;
  reason: string;
  since: Date;
  /** Quem ligou (admin). */
  by: string | null;
}

export type PreservedKind = 'ACCOUNT_DELETED' | 'MESSAGE_DELETED' | 'COUNTERPART_DELETED';

/** Cópia guardada por causa de uma retenção legal: conta apagada, mensagem apagada ou mensagens de quem apagou a conta. */
export interface PreservedRecord {
  id: string;
  /** Pessoa sob retenção a quem a cópia serve. */
  userId: string;
  kind: PreservedKind;
  /** Mensagem ou conta de origem. */
  refId: string | null;
  data: unknown;
  createdAt: Date;
}

export interface JudicialMessage {
  id: string;
  at: string;
  senderId: string;
  senderUsername: string | null;
  kind: string;
  body: string | null;
  deleted: boolean;
  deletedAt: string | null;
  /** O texto veio da cópia guardada pela retenção legal (a pessoa apagou depois). */
  preservedOriginal?: boolean;
  attachment: string | null;
}

export interface JudicialConversation {
  id: string;
  type: string;
  name: string | null;
  createdAt: string;
  participants: { id: string; username: string | null }[];
  messages: JudicialMessage[];
}

export interface JudicialContentItem {
  type: 'POST' | 'POST_COMMENT' | 'FEED_POST' | 'FEED_COMMENT' | 'STORY';
  id: string;
  at: string;
  text: string | null;
  ref: string | null;
}

export interface JudicialProfile {
  id: string;
  email: string;
  username: string | null;
  displayName: string | null;
  bio: string | null;
  phone: string | null;
  phoneVerifiedAt: string | null;
  birthDate: string | null;
  status: string;
  role: string;
  createdAt: string;
  termsAcceptedAt: string | null;
  termsVersion: string | null;
  loginProviders: { provider: string; linkedAt: string }[];
}

export interface JudicialAccessLog {
  at: string;
  ip: string;
  port: number | null;
  userAgent: string | null;
  surface: AccessSurface;
}

/** Tudo o que existe sobre a pessoa (já em texto ISO), antes de recortar por período e escopo. */
export interface JudicialDataset {
  profile: JudicialProfile | null;
  conversations: JudicialConversation[];
  content: JudicialContentItem[];
  accessLogs: JudicialAccessLog[];
}

export interface JudicialRepository {
  getHold(userId: string): Promise<LegalHoldRecord | undefined>;
  /** Liga (registro) ou desliga (`null`). */
  setHold(userId: string, hold: LegalHoldRecord | null): Promise<void>;
  /** Quais destas pessoas estão sob retenção. */
  heldAmong(userIds: string[]): Promise<string[]>;
  /** Pessoas sob retenção que participam da conversa. */
  heldParticipants(conversationId: string): Promise<string[]>;
  addAccessLog(record: AccessLogRecord): Promise<void>;
  accessLogSummary(userId: string): Promise<{ count: number; oldest: Date | null; newest: Date | null }>;
  /** Apaga registros anteriores a `before`, menos os de quem está sob retenção. */
  purgeAccessLogs(before: Date): Promise<number>;
  /** Tudo sobre a pessoa no período (mensagens de todas as conversas dela, nos dois sentidos). */
  collect(userId: string, from: Date, to: Date): Promise<JudicialDataset>;
  preserve(record: PreservedRecord): Promise<void>;
  listPreserved(userId: string): Promise<PreservedRecord[]>;
  /** Contas apagadas que ficaram guardadas pela retenção. */
  listPreservedAccounts(): Promise<{ userId: string; label: string | null; createdAt: Date }[]>;
  /** Mensagens que esta pessoa (prestes a apagar a conta) mandou em conversas com alguém sob retenção, por conversa. */
  messagesToHeld(userId: string): Promise<{ heldUserId: string; conversationId: string; messages: JudicialMessage[] }[]>;
}

// ---------- Recorte ----------

const inRange = (iso: string, from: Date, to: Date): boolean => {
  const t = Date.parse(iso);
  return t >= from.getTime() && t <= to.getTime();
};

/** Junta as cópias guardadas pela retenção (mensagens apagadas) e recorta por período e escopo. */
export function shapeDataset(base: JudicialDataset, preserved: readonly PreservedRecord[], scopes: readonly JudicialScope[], from: Date, to: Date): JudicialDataset {
  const originals = new Map<string, string | null>();
  const conversations = new Map(base.conversations.map((c) => [c.id, { ...c, messages: [...c.messages] }]));
  for (const p of preserved) {
    if (p.kind === 'MESSAGE_DELETED' && p.refId) {
      const d = p.data as { body?: unknown };
      originals.set(p.refId, typeof d.body === 'string' ? d.body : null);
    } else if (p.kind === 'COUNTERPART_DELETED') {
      const d = p.data as { conversationId?: string; messages?: JudicialMessage[] };
      if (!d.conversationId || !Array.isArray(d.messages)) continue;
      const conv = conversations.get(d.conversationId) ?? { id: d.conversationId, type: 'DIRECT', name: null, createdAt: p.createdAt.toISOString(), participants: [], messages: [] };
      const known = new Set(conv.messages.map((m) => m.id));
      conv.messages.push(...d.messages.filter((m) => !known.has(m.id)).map((m) => ({ ...m, preservedOriginal: true })));
      conversations.set(conv.id, conv);
    }
  }
  const has = (s: JudicialScope) => scopes.includes(s);
  return {
    profile: has('PROFILE') ? base.profile : null,
    conversations: has('MESSAGES')
      ? [...conversations.values()]
          .map((c) => ({
            ...c,
            messages: c.messages
              .filter((m) => inRange(m.at, from, to))
              .map((m) => (m.deleted && originals.has(m.id) ? { ...m, body: originals.get(m.id) ?? null, preservedOriginal: true } : m))
              .sort((a, b) => a.at.localeCompare(b.at)),
          }))
          .filter((c) => c.messages.length > 0)
      : [],
    content: has('CONTENT') ? base.content.filter((c) => inRange(c.at, from, to)).sort((a, b) => a.at.localeCompare(b.at)) : [],
    accessLogs: has('ACCESS_LOGS') ? base.accessLogs.filter((a) => inRange(a.at, from, to)).sort((a, b) => a.at.localeCompare(b.at)) : [],
  };
}

// ---------- Pacote ----------

export interface JudicialCase {
  caseNumber: string;
  court: string;
  authority: string | null;
  documentRef: string | null;
  legalBasis: string | null;
  reason: string;
  from: Date;
  to: Date;
  scopes: JudicialScope[];
}

export interface PackageMeta {
  packageId: string;
  generatedAt: Date;
  generatedBy: { id: string; username: string | null };
  subject: { id: string; username: string | null; email: string | null; accountDeleted: boolean };
  legalHold: boolean;
}

export interface PackageFile {
  name: string;
  data: Uint8Array;
  sha256: string;
}

export interface JudicialPackage {
  filename: string;
  zip: Uint8Array;
  sha256: string;
  files: PackageFile[];
}

export const sha256Hex = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

export function csv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  const cell = (v: string | number | null | undefined): string => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    // Evita que uma planilha interprete o texto como fórmula.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // BOM + ";" para abrir certo no Excel em português.
  return `﻿${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}

export function localTime(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('pt-BR', { timeZone: JUDICIAL_TIME_ZONE, dateStyle: 'short', timeStyle: 'medium' }).format(d);
}

const dayOf = (d: Date): string => d.toISOString().slice(0, 10);

export function buildPackage(meta: PackageMeta, kase: JudicialCase, data: JudicialDataset): JudicialPackage {
  const files: PackageFile[] = [];
  const add = (name: string, content: Uint8Array) => files.push({ name, data: content, sha256: sha256Hex(content) });

  const caseInfo = {
    numeroProcesso: kase.caseNumber, juizo: kase.court, autoridadeRequisitante: kase.authority, oficioOuReferencia: kase.documentRef,
    fundamentoLegal: kase.legalBasis, motivoRegistrado: kase.reason,
    periodoSolicitado: { de: kase.from.toISOString(), ate: kase.to.toISOString() }, escopo: kase.scopes,
  };
  const header = {
    pacote: meta.packageId, geradoEm: meta.generatedAt.toISOString(), fusoHorarioDosRegistros: 'UTC (ISO 8601); o relatório mostra também America/Sao_Paulo',
    geradoPor: meta.generatedBy, provedor: 'AskouT', pessoa: meta.subject, retencaoLegalAtiva: meta.legalHold, processo: caseInfo,
  };

  if (kase.scopes.includes('MESSAGES')) {
    const rows: (string | number | null)[][] = [['conversa', 'tipo_conversa', 'mensagem', 'data_hora_utc', 'data_hora_brasilia', 'remetente_id', 'remetente', 'tipo', 'texto', 'apagada', 'apagada_em_utc', 'texto_preservado', 'anexo']];
    for (const c of data.conversations) {
      for (const m of c.messages) rows.push([c.id, c.type, m.id, m.at, localTime(m.at), m.senderId, m.senderUsername ? `@${m.senderUsername}` : null, m.kind, m.body, m.deleted ? 'sim' : 'não', m.deletedAt, m.preservedOriginal ? 'sim' : 'não', m.attachment]);
    }
    add('mensagens.csv', utf8(csv(rows)));
  }
  if (kase.scopes.includes('ACCESS_LOGS')) {
    add('registros-de-acesso.csv', utf8(csv([['data_hora_utc', 'data_hora_brasilia', 'ip', 'porta_origem', 'superficie', 'navegador_app'], ...data.accessLogs.map((a) => [a.at, localTime(a.at), a.ip, a.port, a.surface, a.userAgent])])));
  }
  if (kase.scopes.includes('CONTENT')) {
    add('publicacoes.csv', utf8(csv([['tipo', 'id', 'data_hora_utc', 'data_hora_brasilia', 'texto', 'referencia'], ...data.content.map((c) => [c.type, c.id, c.at, localTime(c.at), c.text, c.ref])])));
  }
  add('dados.json', utf8(JSON.stringify({ ...header, dados: data }, null, 2)));

  add('relatorio.pdf', renderPdf(reportLines(meta, kase, data, files)));

  const manifest = { ...header, algoritmo: 'SHA-256', arquivos: files.map((f) => ({ nome: f.name, bytes: f.data.length, sha256: f.sha256 })) };
  add('manifesto.json', utf8(JSON.stringify(manifest, null, 2)));

  const zip = zipStore(files.map((f) => ({ name: f.name, data: f.data })), meta.generatedAt);
  const who = meta.subject.username ?? meta.subject.id.slice(0, 8);
  const safeCase = kase.caseNumber.replace(/[^0-9A-Za-z.-]+/g, '_').slice(0, 40);
  return { filename: `askout-judicial-${safeCase}-${who}-${dayOf(meta.generatedAt)}.zip`, zip, sha256: sha256Hex(zip), files };
}

type Line = { text: string; bold?: boolean; gap?: boolean };

function reportLines(meta: PackageMeta, kase: JudicialCase, data: JudicialDataset, files: readonly PackageFile[]): Line[] {
  const L: Line[] = [];
  const h = (text: string) => L.push({ text: '', gap: true }, { text, bold: true });
  const p = (text: string) => L.push({ text });
  const kv = (k: string, v: string | number | null | undefined) => p(`${k}: ${v === null || v === undefined || v === '' ? '-' : String(v)}`);

  L.push({ text: 'ASKOUT - RELATÓRIO DE DADOS EM ATENDIMENTO A ORDEM JUDICIAL', bold: true });
  p('Documento confidencial. Uso restrito ao processo indicado.');
  h('1. Processo');
  kv('Número do processo', kase.caseNumber);
  kv('Juízo / vara', kase.court);
  kv('Autoridade requisitante', kase.authority);
  kv('Ofício / referência', kase.documentRef);
  kv('Fundamento legal', kase.legalBasis);
  kv('Período solicitado', `${localTime(kase.from)} a ${localTime(kase.to)} (Brasília) | ${kase.from.toISOString()} a ${kase.to.toISOString()} (UTC)`);
  kv('Escopo', kase.scopes.map((s) => JUDICIAL_SCOPE_LABEL[s]).join('; '));
  h('2. Conta');
  kv('ID interno', meta.subject.id);
  kv('Usuário', meta.subject.username ? `@${meta.subject.username}` : null);
  kv('E-mail', meta.subject.email);
  kv('Conta apagada pela pessoa', meta.subject.accountDeleted ? 'sim (dados preservados por retenção legal)' : 'não');
  kv('Retenção legal ativa', meta.legalHold ? 'sim' : 'não');
  h('3. Emissão');
  kv('Pacote', meta.packageId);
  kv('Gerado em', `${localTime(meta.generatedAt)} (Brasília) | ${meta.generatedAt.toISOString()} (UTC)`);
  kv('Gerado por', `${meta.generatedBy.username ? `@${meta.generatedBy.username}` : '-'} (${meta.generatedBy.id})`);
  p('Todos os horários dos arquivos estão em UTC (ISO 8601). Este relatório mostra também o horário de Brasília (America/Sao_Paulo).');
  h('4. Integridade (SHA-256 dos arquivos anexos)');
  for (const f of files) p(`${f.name}  ${f.sha256}`);
  p('O manifesto.json lista o SHA-256 de todos os arquivos, inclusive deste relatório. O SHA-256 do pacote .zip fica registrado na auditoria da AskouT.');

  let n = 5;
  if (kase.scopes.includes('PROFILE')) {
    h(`${n++}. Dados cadastrais`);
    const pr = data.profile;
    if (!pr) p('Nenhum dado cadastral encontrado.');
    else {
      kv('Nome exibido', pr.displayName);
      kv('Usuário', pr.username ? `@${pr.username}` : null);
      kv('E-mail', pr.email);
      kv('Celular', pr.phone);
      kv('Celular confirmado em', pr.phoneVerifiedAt ? localTime(pr.phoneVerifiedAt) : null);
      kv('Data de nascimento', pr.birthDate);
      kv('Situação', pr.status);
      kv('Conta criada em', localTime(pr.createdAt));
      kv('Termos aceitos em', pr.termsAcceptedAt ? `${localTime(pr.termsAcceptedAt)} (versão ${pr.termsVersion ?? '-'})` : null);
      kv('Login vinculado', pr.loginProviders.length > 0 ? pr.loginProviders.map((l) => `${l.provider} desde ${localTime(l.linkedAt)}`).join('; ') : 'e-mail e senha');
      kv('Biografia', pr.bio);
    }
  }
  if (kase.scopes.includes('ACCESS_LOGS')) {
    h(`${n++}. Registros de acesso à aplicação (${data.accessLogs.length})`);
    if (data.accessLogs.length === 0) p('Nenhum registro de acesso no período.');
    for (const a of data.accessLogs) p(`${localTime(a.at)}  IP ${a.ip}${a.port ? `:${a.port}` : ''}  ${a.surface}  ${a.userAgent ?? ''}`.trim());
  }
  if (kase.scopes.includes('MESSAGES')) {
    const total = data.conversations.reduce((s, c) => s + c.messages.length, 0);
    h(`${n++}. Conversas (${data.conversations.length}) e mensagens (${total})`);
    if (data.conversations.length === 0) p('Nenhuma mensagem no período.');
    for (const c of data.conversations) {
      L.push({ text: '', gap: true }, { text: `Conversa ${c.id} (${c.type}${c.name ? `: ${c.name}` : ''})`, bold: true });
      p(`Participantes: ${c.participants.map((x) => (x.username ? `@${x.username}` : x.id)).join(', ') || '-'}`);
      for (const m of c.messages) {
        const flag = m.deleted ? (m.preservedOriginal ? ' [apagada pela pessoa; texto preservado]' : ' [apagada]') : m.preservedOriginal ? ' [preservada]' : '';
        const body = m.body ?? (m.attachment ? `(${m.attachment})` : `(${m.kind})`);
        p(`[${localTime(m.at)}] ${m.senderUsername ? `@${m.senderUsername}` : m.senderId}: ${body}${flag}`);
      }
    }
  }
  if (kase.scopes.includes('CONTENT')) {
    h(`${n++}. Publicações e comentários (${data.content.length})`);
    if (data.content.length === 0) p('Nenhuma publicação no período.');
    for (const c of data.content) p(`[${localTime(c.at)}] ${c.type} ${c.id}: ${c.text ?? '-'}`);
  }
  h('Observações');
  p('Caracteres que a fonte do PDF não tem (ex.: emoji) aparecem como "?" neste relatório; o texto exato está em dados.json e nos CSV.');
  p('Fotos, vídeos e áudios não acompanham o pacote; aparecem como anexos registrados. Podem ser fornecidos em separado, se determinado.');
  p('Mensagens de terceiros só aparecem por fazerem parte das conversas da conta indicada, no período solicitado.');
  return L;
}

// ---------- PDF (texto simples, Courier, A4) ----------

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 48;
const SIZE = 8.5;
const LEADING = 11;
const CHARS = Math.floor((PAGE_W - 2 * MARGIN) / (SIZE * 0.6));
const LINES_PER_PAGE = Math.floor((PAGE_H - 2 * MARGIN - LEADING) / LEADING);

/** Caracteres do WinAnsi fora do Latin-1 (travessão, aspas curvas, reticências, euro). */
const WIN_ANSI: Record<string, number> = { '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };

/** Texto para a fonte padrão do PDF (WinAnsi); o que não existe nela (ex.: emoji) vira "?". */
function pdfString(s: string): string {
  let out = '';
  for (const ch of s.normalize('NFC')) {
    const code = ch.codePointAt(0)!;
    const win = WIN_ANSI[ch];
    if (win !== undefined) out += `\\${win.toString(8)}`;
    else if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else if (code >= 32 && code < 127) out += ch;
    else if (code >= 160 && code <= 255) out += `\\${code.toString(8).padStart(3, '0')}`;
    else if (ch === '\t') out += ' ';
    else out += '?';
  }
  return out;
}

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    let rest = raw;
    if (rest === '') {
      out.push('');
      continue;
    }
    while (Array.from(rest).length > width) {
      const chars = Array.from(rest);
      let cut = chars.slice(0, width).join('').lastIndexOf(' ');
      if (cut < width * 0.5) cut = width;
      out.push(chars.slice(0, cut).join('').trimEnd());
      rest = chars.slice(cut).join('').trimStart();
    }
    out.push(rest);
  }
  return out;
}

export function renderPdf(lines: readonly Line[]): Uint8Array {
  const flat: { text: string; bold: boolean }[] = [];
  for (const l of lines) {
    if (l.gap) flat.push({ text: '', bold: false });
    else for (const w of wrap(l.text, CHARS)) flat.push({ text: w, bold: l.bold === true });
  }
  const pages: { text: string; bold: boolean }[][] = [];
  for (let i = 0; i < flat.length; i += LINES_PER_PAGE) pages.push(flat.slice(i, i + LINES_PER_PAGE));
  if (pages.length === 0) pages.push([]);

  const objects: string[] = [];
  // 1 catálogo, 2 páginas, 3 fonte, 4 fonte negrito, depois página + conteúdo para cada página.
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((page, i) => {
    const ops: string[] = ['BT', `${LEADING} TL`, `${MARGIN} ${PAGE_H - MARGIN} Td`];
    let bold: boolean | undefined;
    for (const line of page) {
      if (line.bold !== bold) {
        ops.push(`/${line.bold ? 'F2' : 'F1'} ${SIZE} Tf`);
        bold = line.bold;
      }
      ops.push(`(${pdfString(line.text)}) Tj T*`);
    }
    if (bold === undefined) ops.push(`/F1 ${SIZE} Tf`);
    ops.push(`/F1 7 Tf (${pdfString(`Página ${i + 1} de ${pages.length}`)}) Tj`, 'ET');
    const stream = ops.join('\n');
    objects[pageIds[i]!] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`;
    objects[pageIds[i]! + 1] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  });

  let body = '%PDF-1.4\n%âãÏÓ\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(body, 'latin1');
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) body += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, 'latin1'));
}

// ---------- Zip (sem compressão) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Zip "stored" determinístico: mesmo conteúdo e mesma data dão o mesmo arquivo (e o mesmo SHA-256). */
export function zipStore(entries: readonly { name: string; data: Uint8Array }[], at: Date): Uint8Array {
  const dosTime = ((at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2)) & 0xffff;
  const dosDate = (((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate()) & 0xffff;
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = utf8(e.name);
    const crc = crc32(e.data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, e.data.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, e.data.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    chunks.push(local, e.data);
    central.push(cd);
    offset += local.length + e.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of all) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}
