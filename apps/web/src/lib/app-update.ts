import { APP_STORE_DEFAULT, PLAY_STORE_DEFAULT } from './store-links.ts';

/**
 * Aviso de atualização ao abrir o app (iPhone e Android). A gestão informa, por loja, a versão mais recente e a mínima
 * (apps/api/src/core/app-version.ts). A versão instalada vem da casca nativa (`window.AskouTAppInfo`, apps/mobile/src/main.ts).
 * No navegador, ou num app antigo sem a ponte, não há aviso.
 */

export type AppPlatform = 'ios' | 'android';

export interface PlatformVersion {
  latest: string | null;
  minimum: string | null;
}

export type AppVersionConfig = Record<AppPlatform, PlatformVersion>;

export interface InstalledApp {
  version: string;
  platform: string;
}

/** `required`: abaixo da mínima, não deixa seguir. `optional`: há versão mais nova, pergunta. */
export type UpdateKind = 'required' | 'optional';

export interface UpdateNeeded {
  kind: UpdateKind;
  platform: AppPlatform;
  installed: string;
  latest: string | null;
  storeUrl: string;
}

const VERSION_RE = /^\d{1,6}(\.\d{1,6}){0,3}$/;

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

export function storeUrlFor(platform: AppPlatform): string {
  return platform === 'ios' ? APP_STORE_DEFAULT : PLAY_STORE_DEFAULT;
}

/** O que mostrar para a versão instalada, ou `null` se está em dia (ou não dá para saber). */
export function updateNeeded(installed: InstalledApp, config: AppVersionConfig): UpdateNeeded | null {
  const platform: AppPlatform | undefined = installed.platform === 'ios' || installed.platform === 'android' ? installed.platform : undefined;
  const version = installed.version.trim();
  if (!platform || !VERSION_RE.test(version)) return null;
  const target = config[platform];
  if (!target) return null;
  const base = { platform, installed: version, latest: target.latest, storeUrl: storeUrlFor(platform) };
  if (target.minimum && VERSION_RE.test(target.minimum) && compareVersions(version, target.minimum) < 0) return { kind: 'required', ...base };
  if (target.latest && VERSION_RE.test(target.latest) && compareVersions(version, target.latest) < 0) return { kind: 'optional', ...base };
  return null;
}

interface AppInfoBridge {
  get(): Promise<{ version: string; build?: string; platform: string }>;
}

/** Versão instalada, pela ponte da casca nativa. `null` no navegador ou em app antigo. */
export async function installedApp(): Promise<InstalledApp | null> {
  const bridge = (globalThis as { AskouTAppInfo?: AppInfoBridge }).AskouTAppInfo;
  if (!bridge) return null;
  try {
    const info = await bridge.get();
    return typeof info?.version === 'string' && typeof info.platform === 'string' ? { version: info.version, platform: info.platform } : null;
  } catch {
    return null;
  }
}
