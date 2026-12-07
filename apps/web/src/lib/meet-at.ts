import { intlLocale } from './i18n/index.ts';

/** "19:30" na hora do aparelho. */
export function meetClock(iso: string): string {
  return new Date(iso).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' });
}

/** Minutos até a hora marcada (0 quando já chegou). */
export function minutesUntil(iso: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 60_000));
}

/** "HH:MM" do campo de hora → ISO de hoje (ou de amanhã, se a hora já passou há mais de 1 h: "01:00" de madrugada). */
export function timeInputToIso(value: string, now = new Date()): string | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() < now.getTime() - 3_600_000) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export function defaultInput(now = new Date()): string {
  const d = new Date(now.getTime() + 30 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

