import { validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';

/**
 * Aviso de atualização do app ao abrir. A gestão informa, para iPhone e Android, a versão mais recente nas lojas e a
 * versão mínima aceita. O app compara com a versão instalada:
 * - abaixo da mínima: tela que pede para atualizar, sem fechar (só sai atualizando);
 * - abaixo da mais recente: aviso com "Atualizar" e "Agora não", a cada vez que o app é aberto.
 * Guardado numa chave do AppSetting (JSON), lido a cada pedido: o que a gestão muda vale na hora.
 */
export const APP_VERSION_SETTING_KEY = 'app.version';

export const APP_PLATFORMS = ['ios', 'android'] as const;
export type AppPlatform = (typeof APP_PLATFORMS)[number];

export interface PlatformVersion {
  /** Versão mais recente publicada na loja (ex.: 1.0.14). Nulo: não avisa. */
  latest: string | null;
  /** Abaixo dela o app pede para atualizar sem deixar seguir. Nulo: ninguém é obrigado. */
  minimum: string | null;
}

export type AppVersionConfig = Record<AppPlatform, PlatformVersion>;

const EMPTY: AppVersionConfig = { ios: { latest: null, minimum: null }, android: { latest: null, minimum: null } };

/** "1", "1.0", "1.0.14", "2.3.4.5": números separados por ponto (o que as lojas mostram). */
const VERSION_RE = /^\d{1,6}(\.\d{1,6}){0,3}$/;

export function isVersion(v: unknown): v is string {
  return typeof v === 'string' && VERSION_RE.test(v);
}

/** Compara "1.0.9" com "1.0.10" número a número (partes que faltam contam como 0). Negativo se `a` é mais antiga. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

function cleanStored(v: unknown): string | null {
  return isVersion(v) ? v : null;
}

/** Lê o que está guardado. Linha ausente ou estragada vira "sem aviso" (nunca trava o app). */
export async function loadAppVersion(deps: Pick<CoreDeps, 'settings'>): Promise<AppVersionConfig> {
  const row = await deps.settings.get(APP_VERSION_SETTING_KEY);
  if (!row) return structuredClone(EMPTY);
  try {
    const parsed = JSON.parse(row.value) as Record<string, Record<string, unknown> | undefined>;
    const out = structuredClone(EMPTY);
    for (const p of APP_PLATFORMS) {
      const v = parsed?.[p];
      out[p] = { latest: cleanStored(v?.['latest']), minimum: cleanStored(v?.['minimum']) };
    }
    return out;
  } catch {
    return structuredClone(EMPTY);
  }
}

const PLATFORM_LABEL: Record<AppPlatform, string> = { ios: 'iPhone', android: 'Android' };

/** Confere o que a gestão mandou: `{ios: {latest, minimum}, android: {latest, minimum}}`, vazio = sem aviso. */
export function parseAppVersionInput(raw: unknown): AppVersionConfig {
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  const out = structuredClone(EMPTY);
  for (const p of APP_PLATFORMS) {
    const v = (typeof body[p] === 'object' && body[p] !== null ? body[p] : {}) as Record<string, unknown>;
    const read = (k: 'latest' | 'minimum'): string | null => {
      const value = v[k];
      if (value === undefined || value === null) return null;
      const s = typeof value === 'string' ? value.trim() : '';
      if (s === '' && typeof value === 'string') return null;
      if (!isVersion(s)) {
        fields[`${p}.${k}`] = 'Use números separados por ponto (ex.: 1.0.14)';
        return null;
      }
      return s;
    };
    const latest = read('latest');
    const minimum = read('minimum');
    if (latest && minimum && compareVersions(minimum, latest) > 0) fields[`${p}.minimum`] = `A mínima não pode passar da mais recente do ${PLATFORM_LABEL[p]}`;
    out[p] = { latest, minimum };
  }
  if (Object.keys(fields).length > 0) throw validationError('Confira as versões', fields);
  return out;
}

export async function saveAppVersion(deps: Pick<CoreDeps, 'settings' | 'clock'>, config: AppVersionConfig, adminId: string): Promise<void> {
  await deps.settings.set({ key: APP_VERSION_SETTING_KEY, value: JSON.stringify(config), updatedAt: deps.clock.now(), updatedBy: adminId });
}
