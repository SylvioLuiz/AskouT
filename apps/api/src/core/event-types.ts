import { conflict, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';

/**
 * Tipos de evento ("Show", "Festa", "Gastronomia"...) cadastrados pela gestão. Quem cria ou edita um evento escolhe um
 * tipo ativo; o tipo decide o ícone da capa e o filtro do Explorar. O catálogo fica numa chave do AppSetting (JSON), lido
 * a cada pedido: o que a gestão muda vale na hora. Sem nada gravado vale `DEFAULT_EVENT_TYPES` (os tipos que o app já
 * tinha, mais Festa), e a primeira edição grava a lista inteira.
 *
 * O evento guarda só o id do tipo (`Post.eventKind`, `PlaceEvent.kind`). Os ids de origem ficam ("SHOW", "NIGHT"...):
 * os eventos antigos continuam com o mesmo tipo. Tipo não se apaga, só se desativa: some da criação e do filtro, mas os
 * eventos que já usam continuam com o nome e o ícone dele.
 */
export const EVENT_TYPES_SETTING_KEY = 'event.types';
export const EVENT_TYPES_MAX = 40;
export const EVENT_TYPE_LABEL_MAX = 30;
/** Tipo de reserva: sempre existe e sempre está ativo (evento sem tipo, ou com um tipo que não existe mais). */
export const FALLBACK_EVENT_KIND = 'OTHER';

/** Ícones que a gestão pode escolher. Os desenhos ficam nos apps (`apps/web/src/lib/event-type-icons.ts`). */
export const EVENT_TYPE_ICONS = [
  'monitor', 'music', 'film', 'masks', 'image', 'food', 'moon', 'party', 'balloon', 'cake', 'drink', 'mic',
  'tree', 'trophy', 'heart', 'book', 'palette', 'gamepad', 'users', 'briefcase', 'sun', 'pin', 'star',
] as const;
export type EventTypeIcon = (typeof EVENT_TYPE_ICONS)[number];

export type EventTypeOption = {
  /** Fica gravado nos eventos: nunca muda depois de criado. */
  id: string;
  label: string;
  icon: EventTypeIcon;
  /** Desativado: some da criação, da edição e do filtro do Explorar; eventos que já usam continuam iguais. */
  active: boolean;
};

export interface EventTypeInput {
  label?: unknown;
  icon?: unknown;
  active?: unknown;
}

/** Os tipos de origem (os dez que o app já tinha e Festa). Os ids ficam: os eventos existentes guardam estes ids. */
export const DEFAULT_EVENT_TYPES: readonly EventTypeOption[] = [
  { id: 'DIGITAL', label: 'Digital', icon: 'monitor', active: true },
  { id: 'SHOW', label: 'Show', icon: 'music', active: true },
  { id: 'CINEMA', label: 'Cinema', icon: 'film', active: true },
  { id: 'THEATER', label: 'Espetáculos', icon: 'masks', active: true },
  { id: 'EXHIBITION', label: 'Exposição', icon: 'image', active: true },
  { id: 'GASTRONOMY', label: 'Gastronomia', icon: 'food', active: true },
  { id: 'NIGHT', label: 'Noite', icon: 'moon', active: true },
  { id: 'PARTY', label: 'Festa', icon: 'party', active: true },
  { id: 'OUTDOOR', label: 'Ar livre', icon: 'tree', active: true },
  { id: 'SPORT', label: 'Esporte', icon: 'trophy', active: true },
  { id: 'OTHER', label: 'Outros', icon: 'star', active: true },
];

/** Formato aceito para um id de tipo (o que chega do app antes de conferir no catálogo). */
export function isEventKindKey(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 40 && /^[A-Z0-9_]+$/.test(v);
}

function isOption(v: unknown): v is EventTypeOption {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return isEventKindKey(o['id']) && typeof o['label'] === 'string' && o['label'] !== '';
}

/**
 * Lê o catálogo. Nada gravado ou linha estragada vira a lista de origem. Tipo de origem que falte na lista gravada (um
 * tipo novo do app, como Festa) entra no fim, e Outros fica sempre ativo.
 */
export async function loadEventTypes(deps: Pick<CoreDeps, 'settings'>): Promise<EventTypeOption[]> {
  const row = await deps.settings.get(EVENT_TYPES_SETTING_KEY);
  let items: EventTypeOption[] = [];
  if (row) {
    try {
      const parsed: unknown = JSON.parse(row.value);
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        for (const o of parsed) {
          if (!isOption(o) || seen.has(o.id)) continue;
          seen.add(o.id);
          items.push({ id: o.id, label: o.label, icon: (EVENT_TYPE_ICONS as readonly unknown[]).includes(o.icon) ? o.icon : 'star', active: o.active !== false });
        }
      }
    } catch {
      items = [];
    }
  }
  if (items.length === 0) return DEFAULT_EVENT_TYPES.map((t) => ({ ...t }));
  for (const t of DEFAULT_EVENT_TYPES) if (!items.some((o) => o.id === t.id)) items.push({ ...t });
  return items.map((o) => (o.id === FALLBACK_EVENT_KIND ? { ...o, active: true } : o));
}

/**
 * Confere o tipo escolhido para um evento: precisa existir e estar ativo. `keep` é o tipo que o evento já tem: editar
 * sem trocar o tipo vale mesmo que a gestão o tenha desativado.
 */
export async function assertEventKind(deps: Pick<CoreDeps, 'settings'>, kind: string, keep?: string | null, field = 'event'): Promise<void> {
  if (kind === FALLBACK_EVENT_KIND || (keep !== undefined && keep !== null && kind === keep)) return;
  const type = (await loadEventTypes(deps)).find((t) => t.id === kind);
  if (!type || !type.active) throw validationError('Evento inválido', { [field]: 'Tipo de evento inválido' });
}

/** Id legível a partir do nome ("Festa junina" → "FESTA_JUNINA"), sem repetir um que já existe. */
export function eventKindKeyFor(label: string, taken: ReadonlySet<string>): string {
  const base = label.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'TIPO';
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const key = `${base}_${n}`;
    if (!taken.has(key)) return key;
  }
}

function parseInput(input: EventTypeInput): Omit<EventTypeOption, 'id'> {
  const fields: Record<string, string> = {};
  const icon = typeof input.icon === 'string' && (EVENT_TYPE_ICONS as readonly string[]).includes(input.icon) ? (input.icon as EventTypeIcon) : undefined;
  if (!icon) fields['icon'] = 'Escolha um ícone da lista';
  const label = typeof input.label === 'string' ? input.label.trim().replace(/\s+/g, ' ') : '';
  if (label === '') fields['label'] = 'Dê um nome (ex.: Festa)';
  else if (Array.from(label).length > EVENT_TYPE_LABEL_MAX) fields['label'] = `Use até ${EVENT_TYPE_LABEL_MAX} caracteres`;
  if (input.active !== undefined && typeof input.active !== 'boolean') fields['active'] = 'Use true ou false';
  if (!icon || Object.keys(fields).length > 0) throw validationError('Dados inválidos', fields);
  return { label, icon, active: input.active !== false };
}

/** Catálogo editado pela gestão. A conferência de papel ADMIN e a auditoria ficam no AdminService. */
export class EventTypesCatalog {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  list(): Promise<EventTypeOption[]> {
    return loadEventTypes(this.deps);
  }

  private async save(items: EventTypeOption[], adminId: string): Promise<EventTypeOption[]> {
    await this.deps.settings.set({ key: EVENT_TYPES_SETTING_KEY, value: JSON.stringify(items), updatedAt: this.deps.clock.now(), updatedBy: adminId });
    return items;
  }

  private static assertUnique(items: readonly EventTypeOption[], label: string, exceptId?: string): void {
    const key = label.toLocaleLowerCase('pt-BR');
    if (items.some((o) => o.id !== exceptId && o.label.toLocaleLowerCase('pt-BR') === key)) throw conflict('Já existe um tipo com esse nome', { label: 'Já existe um tipo com esse nome' });
  }

  async create(input: EventTypeInput, adminId: string): Promise<{ type: EventTypeOption; items: EventTypeOption[] }> {
    const parsed = parseInput(input);
    const items = await this.list();
    if (items.length >= EVENT_TYPES_MAX) throw conflict(`Dá para cadastrar até ${EVENT_TYPES_MAX} tipos`);
    EventTypesCatalog.assertUnique(items, parsed.label);
    const type: EventTypeOption = { id: eventKindKeyFor(parsed.label, new Set(items.map((o) => o.id))), ...parsed };
    // Entra antes de Outros, que fica no fim enquanto a gestão não o mover.
    const fallback = items.findIndex((o) => o.id === FALLBACK_EVENT_KIND);
    const next = fallback === items.length - 1 ? [...items.slice(0, fallback), type, ...items.slice(fallback)] : [...items, type];
    return { type, items: await this.save(next, adminId) };
  }

  async update(id: unknown, input: EventTypeInput, adminId: string): Promise<{ before: EventTypeOption; type: EventTypeOption; items: EventTypeOption[] }> {
    const parsed = parseInput(input);
    const items = await this.list();
    const before = items.find((o) => o.id === id);
    if (!before) throw notFound('Tipo não encontrado');
    EventTypesCatalog.assertUnique(items, parsed.label, before.id);
    if (before.id === FALLBACK_EVENT_KIND && !parsed.active) throw conflict('Outros não pode ser desativado: é o tipo dos eventos sem tipo', { active: 'Outros fica sempre ativo' });
    if (!parsed.active && before.active && items.filter((o) => o.active).length <= 1) throw conflict('Mantenha ao menos um tipo ativo');
    const type: EventTypeOption = { id: before.id, ...parsed };
    return { before, type, items: await this.save(items.map((o) => (o.id === before.id ? type : o)), adminId) };
  }

  /** Sobe (`up`) ou desce (`down`) uma posição: é a ordem da lista na criação e no filtro do Explorar. */
  async move(id: unknown, direction: unknown, adminId: string): Promise<{ type: EventTypeOption; items: EventTypeOption[] }> {
    if (direction !== 'up' && direction !== 'down') throw validationError('Dados inválidos', { direction: 'Use up ou down' });
    const items = await this.list();
    const index = items.findIndex((o) => o.id === id);
    const type = items[index];
    if (!type) throw notFound('Tipo não encontrado');
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= items.length) return { type, items };
    const next = [...items];
    next[index] = next[target] as EventTypeOption;
    next[target] = type;
    return { type, items: await this.save(next, adminId) };
  }
}
