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

/**
 * "1", "1.0", "1.0.14", "2.3.4.5": números separados por ponto (o que as lojas mostram), com o build opcional entre
 * parênteses, como o Google Play mostra: "1.0.18 (157)" (versionName e versionCode). O build serve para avisar quem tem a
 * mesma versão com um build mais antigo.
 */
const VERSION_RE = /^(\d{1,6}(?:\.\d{1,6}){0,3})\s*(?:\((\d{1,10})\))?$/;

export function isVersion(v: unknown): v is string {
  return typeof v === 'string' && VERSION_RE.test(v.trim());
}

/** Separa "1.0.18 (157)" em nome e build (sem build: `null`). */
export function splitVersion(v: string): { name: string; build: number | null } {
  const m = VERSION_RE.exec(v.trim());
  return { name: m?.[1] ?? v.trim(), build: m?.[2] ? Number(m[2]) : null };
}

/** Grava sempre no mesmo formato: "1.0.18" ou "1.0.18 (157)". */
export function normalizeVersion(v: string): string {
  const { name, build } = splitVersion(v);
  return build === null ? name : `${name} (${build})`;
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

function cleanStored(v: unknown): string | null {
  return isVersion(v) ? normalizeVersion(v) : null;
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
        fields[`${p}.${k}`] = 'Use números separados por ponto, com o build opcional entre parênteses (ex.: 1.0.14 ou 1.0.18 (157))';
        return null;
      }
      return normalizeVersion(s);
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

// ---------- Atualização automática da "mais recente" (GitHub Actions e App Store Connect) ----------

/** Versões do iPhone mandadas para revisão, à espera do aviso da Apple: id da versão na Apple → número (ex.: 1.0.15). */
export const IOS_PENDING_SETTING_KEY = 'app.version.ios-pending';
const IOS_PENDING_KEPT = 10;
/** Estados da Apple que querem dizer "já está na App Store" (o novo e o antigo nome). */
const APPLE_LIVE_STATES = new Set(['READY_FOR_DISTRIBUTION', 'READY_FOR_SALE']);

export type ReleaseResult = { updated: boolean; reason: string };

/**
 * Quem chama aqui são as automações, não a gestão:
 * - Action do Android com faixa produção: `published` → a versão vira a mais recente do Android.
 * - Action da Apple ao mandar para revisão: `pendingIos` → guarda o id da versão na Apple.
 * - Aviso da Apple (webhook) de que a versão foi publicada: `appleStateChanged` → a versão guardada vira a mais recente do iPhone.
 * A mais recente nunca volta para trás, e a mínima continua só pela gestão. Cada mudança fica na Auditoria como "Sistema".
 */
export class AppReleaseService {
  private readonly deps: Pick<CoreDeps, 'settings' | 'clock' | 'ids' | 'admin'>;

  constructor(deps: Pick<CoreDeps, 'settings' | 'clock' | 'ids' | 'admin'>) {
    this.deps = deps;
  }

  async published(platform: unknown, rawVersion: unknown, source: string): Promise<ReleaseResult> {
    if (platform !== 'ios' && platform !== 'android') throw validationError('Plataforma inválida', { platform: 'Use ios ou android' });
    if (!isVersion(rawVersion)) throw validationError('Versão inválida', { version: 'Use números separados por ponto, com o build opcional (ex.: 1.0.14 ou 1.0.18 (157))' });
    const version = normalizeVersion(rawVersion);
    const config = await loadAppVersion(this.deps);
    const before = config[platform].latest;
    if (before && compareVersions(version, before) <= 0) return { updated: false, reason: `A mais recente já é ${before}` };
    config[platform] = { ...config[platform], latest: version };
    await saveAppVersion(this.deps, config, 'system');
    await this.deps.admin.addAudit({
      id: this.deps.ids.next(), adminId: null, actorKind: 'SYSTEM', action: 'APP_VERSION_UPDATED', targetType: 'SETTING', targetId: APP_VERSION_SETTING_KEY,
      targetLabel: 'Versão do app', note: `${PLATFORM_LABEL[platform]}: ${version} publicada (${source})`.slice(0, 300), createdAt: this.deps.clock.now(),
      changes: [{ field: `${PLATFORM_LABEL[platform]}: mais recente`, before, after: version }],
    });
    return { updated: true, reason: `${PLATFORM_LABEL[platform]}: mais recente agora é ${version}` };
  }

  private async pending(): Promise<{ id: string; version: string }[]> {
    const raw = (await this.deps.settings.get(IOS_PENDING_SETTING_KEY))?.value;
    if (!raw) return [];
    try {
      const v = JSON.parse(raw) as unknown;
      return Array.isArray(v) ? v.filter((p): p is { id: string; version: string } => !!p && typeof p.id === 'string' && isVersion(p.version)) : [];
    } catch {
      return [];
    }
  }

  async pendingIos(appStoreVersionId: unknown, version: unknown): Promise<ReleaseResult> {
    if (typeof appStoreVersionId !== 'string' || !/^[\w-]{1,80}$/.test(appStoreVersionId)) throw validationError('Id inválido', { appStoreVersionId: 'Informe o id da versão no App Store Connect' });
    if (!isVersion(version)) throw validationError('Versão inválida', { version: 'Use números separados por ponto (ex.: 1.0.14)' });
    const list = [{ id: appStoreVersionId, version }, ...(await this.pending()).filter((p) => p.id !== appStoreVersionId)].slice(0, IOS_PENDING_KEPT);
    await this.deps.settings.set({ key: IOS_PENDING_SETTING_KEY, value: JSON.stringify(list), updatedAt: this.deps.clock.now(), updatedBy: null });
    return { updated: false, reason: `iPhone ${version} aguardando a Apple publicar` };
  }

  /** Corpo do aviso da Apple (APP_STORE_VERSION_APP_VERSION_STATE_UPDATED), já com a assinatura conferida. */
  async appleStateChanged(payload: unknown): Promise<ReleaseResult> {
    const data = (payload as { data?: { type?: unknown; attributes?: { newValue?: unknown }; relationships?: { instance?: { data?: { id?: unknown } } } } } | null)?.data;
    if (data?.type !== 'appStoreVersionAppVersionStateUpdated') return { updated: false, reason: 'Aviso ignorado' };
    const state = data.attributes?.newValue;
    if (typeof state !== 'string' || !APPLE_LIVE_STATES.has(state)) return { updated: false, reason: `Estado ${String(state)}: nada a fazer` };
    const id = data.relationships?.instance?.data?.id;
    const match = (await this.pending()).find((p) => p.id === id);
    if (!match) return { updated: false, reason: 'Versão desconhecida (não foi enviada pela Action)' };
    return this.published('ios', match.version, 'App Store');
  }
}
