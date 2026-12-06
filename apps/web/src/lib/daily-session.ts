/** Mesma regra da API (apps/api/src/core/daily-session.ts): mantenha as duas iguais. */
const DAY = 86_400_000;
/** A janela de cada dia vai até isso; mais que isso é um evento corrido, não uma sessão diária. */
const MAX_WINDOW_MS = 18 * 3_600_000;
/** Horário de Brasília (sem horário de verão desde 2019): o "dia" de cada sessão é o dia no Brasil. */
const BRT_OFFSET_MS = -3 * 3_600_000;

/**
 * Evento de vários dias com horário de cada dia: exposição, mostra, temporada. O local cadastra o primeiro dia com o
 * horário de abertura e o último dia com o de fechamento ("18/11 14:00 até 18/12 20:00"), e isso quer dizer "todo dia
 * das 14:00 às 20:00 entre essas datas", não 726 horas seguidas.
 *
 * Vale quando o evento passa de um dia e o horário de fim, no relógio, cai depois do de início no mesmo dia (janela de
 * até 18 h). Um evento que vira a noite (22:00 até 06:00 do outro dia) não passa de 24 h e segue como sempre.
 */
export function isDailyEvent(startsAt: Date, endsAt: Date): boolean {
  const span = endsAt.getTime() - startsAt.getTime();
  if (span < DAY) return false;
  const window = span % DAY;
  if (window <= 0 || window > MAX_WINDOW_MS) return false;
  // A sessão de cada dia não vira a noite: 14:00–20:00 sim; 20:00 até 12:00 de dois dias depois é um evento corrido.
  const startOfDayMs = (((startsAt.getTime() + BRT_OFFSET_MS) % DAY) + DAY) % DAY;
  return startOfDayMs + window <= DAY;
}

/**
 * A sessão do dia que vale em `now`: a que está acontecendo, ou a próxima. Depois da última, a última. Para evento que
 * não é diário, o próprio evento.
 */
export function dailySession(startsAt: Date, endsAt: Date, now: Date): { startsAt: Date; endsAt: Date } {
  if (!isDailyEvent(startsAt, endsAt)) return { startsAt, endsAt };
  const span = endsAt.getTime() - startsAt.getTime();
  const window = span % DAY;
  const last = Math.floor(span / DAY);
  let k = Math.min(last, Math.max(0, Math.floor((now.getTime() - startsAt.getTime()) / DAY)));
  // A sessão de hoje já acabou: vale a de amanhã.
  if (now.getTime() >= startsAt.getTime() + k * DAY + window && k < last) k += 1;
  const start = new Date(startsAt.getTime() + k * DAY);
  return { startsAt: start, endsAt: new Date(start.getTime() + window) };
}
