import { validationError } from './errors.ts';

/**
 * "Entrada até": horário máximo para entrar no evento (configuração a mais de quem cria). O app manda a data e hora
 * completas (calculadas no fuso do aparelho a partir do início); aqui só confere que cai entre o começo e o fim
 * (sem fim, até 24 h depois do começo).
 */
const DAY = 24 * 3_600_000;

export function parseEventEntryUntil(raw: unknown, startsAt: Date | null, endsAt: Date | null): Date | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || raw.length > 40) throw validationError('Evento inválido', { entryUntil: 'Horário de entrada inválido' });
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) throw validationError('Evento inválido', { entryUntil: 'Horário de entrada inválido' });
  if (!startsAt) throw validationError('Evento inválido', { entryUntil: 'Defina a data do evento antes do horário de entrada' });
  const last = endsAt ?? new Date(startsAt.getTime() + DAY);
  if (at < startsAt || at > last) throw validationError('Evento inválido', { entryUntil: 'A entrada tem que ser entre o começo e o fim do evento' });
  return at;
}

/** Mantém o horário guardado só se ainda cabe no evento (a data pode ter mudado). */
export function keptEntryUntil(saved: Date | null | undefined, startsAt: Date | null, endsAt: Date | null): Date | null {
  if (!saved || !startsAt) return null;
  const last = endsAt ?? new Date(startsAt.getTime() + DAY);
  return saved >= startsAt && saved <= last ? saved : null;
}
