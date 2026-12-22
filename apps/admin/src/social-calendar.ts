/** Contas da agenda de posts (Gestão > Redes sociais), no fuso do navegador. */

export interface MonthGrid {
  /** Primeiro dia do mês (meia-noite local). */
  month: Date;
  /** 35 ou 42 dias, de domingo a sábado, cobrindo o mês inteiro. */
  days: Date[];
  /** Período para pedir à API: [from, to). */
  from: Date;
  to: Date;
}

export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "2026-12-23": chave do dia, local. */
export function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthGrid(anyDayInMonth: Date): MonthGrid {
  const month = new Date(anyDayInMonth.getFullYear(), anyDayInMonth.getMonth(), 1);
  const first = addDays(month, -month.getDay());
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const end = addDays(last, 6 - last.getDay());
  const days: Date[] = [];
  for (let d = first; d.getTime() <= end.getTime(); d = addDays(d, 1)) days.push(d);
  return { month, days, from: first, to: addDays(end, 1) };
}

export function shiftMonth(month: Date, n: number): Date {
  return new Date(month.getFullYear(), month.getMonth() + n, 1);
}

/** "dezembro de 2026" */
export function monthLabel(month: Date): string {
  return `${MONTHS[month.getMonth()]} de ${month.getFullYear()}`;
}

/** "terça, 23 de dezembro" */
export function dayLabel(d: Date): string {
  const wd = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][d.getDay()];
  return `${wd}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

/** "19:30" */
export function timeLabel(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** O dia em que o post aparece na agenda: quando saiu ou, se ainda não saiu, quando está marcado. */
export function postDate(p: { publishedAt: string | null; scheduledAt: string | null }): Date | null {
  const iso = p.publishedAt ?? p.scheduledAt;
  return iso ? new Date(iso) : null;
}

/** Mesmo horário, outro dia (arrastar na agenda). */
export function moveToDay(when: Date, day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), when.getHours(), when.getMinutes());
}

/**
 * Horário sugerido para um post novo no dia escolhido: 12:00, ou a próxima hora cheia se hoje já passou do meio-dia.
 * `null` se o dia já passou (ou não sobra hora hoje).
 */
export function suggestedTime(day: Date, now: Date): Date | null {
  if (startOfDay(day).getTime() < startOfDay(now).getTime()) return null;
  const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12, 0);
  if (noon.getTime() > now.getTime() + 15 * 60_000) return noon;
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0);
  if (next.getTime() < now.getTime() + 15 * 60_000) next.setHours(next.getHours() + 1);
  return sameDay(next, day) ? next : null;
}
