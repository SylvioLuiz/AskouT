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
  /** Build instalado (versionCode no Android, CFBundleVersion no iPhone). Ausente em app antigo. */
  build?: string;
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

/** "1.0.14" ou, com o build que o Google Play mostra, "1.0.18 (157)" (versionName e versionCode). */
const VERSION_RE = /^(\d{1,6}(?:\.\d{1,6}){0,3})\s*(?:\((\d{1,10})\))?$/;
const BUILD_RE = /^\d{1,10}$/;

function splitVersion(v: string): { name: string; build: number | null } {
  const m = VERSION_RE.exec(v.trim());
  return { name: m?.[1] ?? v.trim(), build: m?.[2] ? Number(m[2]) : null };
}

/**
 * Compara "1.0.9" com "1.0.10" número a número (partes que faltam contam como 0) e, com o mesmo nome, pelo build.
 * Com o mesmo nome, quem informa o build conta como mais nova que quem não informa. Negativo se `a` é mais antiga.
 */
export function compareVersions(a: string, b: string): number {
  const va = splitVersion(a);
  const vb = splitVersion(b);
  const pa = va.name.split('.').map(Number);
  const pb = vb.name.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  if (va.build === vb.build) return 0;
  if (vb.build === null) return 1;
  if (va.build === null) return -1;
  return va.build < vb.build ? -1 : 1;
}

export function storeUrlFor(platform: AppPlatform): string {
  return platform === 'ios' ? APP_STORE_DEFAULT : PLAY_STORE_DEFAULT;
}

/** O que mostrar para a versão instalada, ou `null` se está em dia (ou não dá para saber). */
export function updateNeeded(installed: InstalledApp, config: AppVersionConfig): UpdateNeeded | null {
  const platform: AppPlatform | undefined = installed.platform === 'ios' || installed.platform === 'android' ? installed.platform : undefined;
  const name = installed.version.trim();
  if (!platform || !/^\d{1,6}(\.\d{1,6}){0,3}$/.test(name)) return null;
  const target = config[platform];
  if (!target) return null;
  const build = installed.build?.trim();
  const hasBuild = !!build && BUILD_RE.test(build);
  // Sem o build instalado não dá para comparar builds: compara só o nome (ex.: "1.0.18 (157)" vira "1.0.18").
  const version = hasBuild ? `${name} (${build})` : name;
  const against = (v: string) => (hasBuild ? v : splitVersion(v).name);
  const older = (v: string | null) => !!v && VERSION_RE.test(v.trim()) && compareVersions(version, against(v)) < 0;
  const shownInstalled = hasBuild && target.latest && splitVersion(target.latest).build !== null ? version : name;
  const base = { platform, installed: shownInstalled, latest: target.latest, storeUrl: storeUrlFor(platform) };
  if (older(target.minimum)) return { kind: 'required', ...base };
  if (older(target.latest)) return { kind: 'optional', ...base };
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
    if (typeof info?.version !== 'string' || typeof info.platform !== 'string') return null;
    return typeof info.build === 'string' && info.build ? { version: info.version, build: info.build, platform: info.platform } : { version: info.version, platform: info.platform };
  } catch {
    return null;
  }
}
