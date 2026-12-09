/**
 * De onde veio um evento, para a gestão. O banco não guarda a origem num campo: ela sai do que ficou gravado em volta do
 * evento (ligação do Hunter, rascunho da agenda do local, crédito da importação na descrição, dado de teste, grupo do post).
 */
export type EventOriginKind =
  /** Quem administra o local criou pelo app (ou pela página do local). */
  | 'VENUE'
  /** Subiu da agenda (iCal / Google Agenda) ligada ao local, depois de aprovado. */
  | 'CALENDAR'
  /** Publicado pelo Hunter (rodada da gestão ou envio direto do Hunter). */
  | 'HUNTER'
  /** Importado de uma fonte pública (Sesc, CCSP, Sympla...) pelo script de importação. */
  | 'IMPORT'
  /** Dado de teste (seed). */
  | 'SAMPLE'
  /** Criado por uma pessoa no app. */
  | 'PERSON'
  /** Criado por uma pessoa dentro de um grupo de amigos. */
  | 'GROUP';

export interface EventOrigin {
  kind: EventOriginKind;
  /** Complemento: a referência do Hunter ou o nome da fonte importada. */
  detail: string | null;
  /** Só no Hunter: o motor que achou o evento ("Instagram dos locais"). Null nos eventos antigos. */
  source?: string | null;
}

/** O crédito que a importação grava no fim da descrição: "Fonte: Sesc SP — https://...". */
const IMPORT_CREDIT = /(?:^|\n)Fonte: (.+?) — https?:\/\/\S+\s*$/;

export function placeEventOrigin(e: { hunterRef: string | null; hunterSource?: string | null; fromCalendar: boolean; isSample: boolean; description: string | null }): EventOrigin {
  if (e.hunterRef) return { kind: 'HUNTER', detail: e.hunterRef, ...(e.hunterSource ? { source: e.hunterSource } : {}) };
  if (e.fromCalendar) return { kind: 'CALENDAR', detail: null };
  const credit = e.description ? IMPORT_CREDIT.exec(e.description) : null;
  if (credit) return { kind: 'IMPORT', detail: credit[1]!.trim() };
  if (e.isSample) return { kind: 'SAMPLE', detail: null };
  return { kind: 'VENUE', detail: null };
}

export function userEventOrigin(p: { originGroupId: string | null; venueId: string | null }): EventOrigin {
  if (p.venueId) return { kind: 'VENUE', detail: null };
  if (p.originGroupId) return { kind: 'GROUP', detail: null };
  return { kind: 'PERSON', detail: null };
}
