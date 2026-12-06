import type { ConversationItem, NotificationItem, NotificationType } from './types.ts';

/** Aviso que desce do topo com o app aberto (em qualquer tela), como o convite do NOW. */
export interface InAppNotice {
  key: string;
  title: string;
  body: string;
  url: string;
  /** Foto de quem causou (pessoa, grupo ou local). */
  avatar: { name: string; url: string | null } | null;
}

/** Já têm o próprio aviso na tela: convite do NOW (cartão dele) e mensagem (vem da lista de conversas, com a prévia). */
const OWN_TOAST: ReadonlySet<NotificationType> = new Set<NotificationType>(['FLASH_INVITE', 'MESSAGE']);

/** Só a tela, sem `?` e `#`: "/eventos/1?aba=album" e "/eventos/1" são a mesma tela. */
export const screenOf = (url: string): string => url.split(/[?#]/)[0] ?? url;

/**
 * Avisos do sino que chegaram desde a última olhada (`seen`): novos, não lidos e que não são da tela aberta agora.
 * Atualiza `seen` com tudo o que veio (o que já estava lá na primeira leitura nunca vira aviso).
 */
export function freshBellNotices(seen: Set<string>, items: readonly NotificationItem[], pathname: string): InAppNotice[] {
  const out: InAppNotice[] = [];
  for (const n of items) {
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    if (n.read || OWN_TOAST.has(n.type) || screenOf(n.url) === pathname) continue;
    out.push({ key: `n:${n.id}`, title: n.title, body: n.body, url: n.url, avatar: n.actor ? { name: n.actor.username, url: n.actor.avatarUrl } : null });
  }
  // A lista vem da mais nova para a mais antiga: mostra na ordem em que chegaram.
  return out.reverse();
}

/**
 * Mensagens novas nas conversas desde a última leitura (`last`: id da última mensagem de cada conversa).
 * Fica de fora: conversa silenciada, a que está aberta, mensagem minha e solicitação de mensagem (não avisa, como no Instagram).
 */
export function freshChatNotices(last: Map<string, string>, items: readonly ConversationItem[], pathname: string, previewOf: (c: ConversationItem) => string): InAppNotice[] {
  const out: InAppNotice[] = [];
  for (const c of items) {
    const message = c.lastMessage;
    if (!message) continue;
    const before = last.get(c.id);
    last.set(c.id, message.id);
    // Conversa que não estava na lista (nova) também avisa.
    if (before === message.id) continue;
    if (message.mine || c.unread === 0 || c.muted || c.request === 'INCOMING' || pathname === `/conversas/${c.id}`) continue;
    const title = c.type === 'GROUP' ? (c.name ?? '') : (c.other?.displayName || c.other?.username || c.name || '');
    const avatar = c.type === 'GROUP' ? { name: c.name ?? '', url: c.imageUrl } : c.other ? { name: c.other.username, url: c.other.avatarUrl } : null;
    out.push({ key: `m:${message.id}`, title, body: previewOf(c), url: `/conversas/${c.id}`, avatar });
  }
  return out;
}

/** Primeira leitura das conversas: guarda a última mensagem de cada uma, sem avisar. */
export function chatBaseline(items: readonly ConversationItem[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of items) if (c.lastMessage) map.set(c.id, c.lastMessage.id);
  return map;
}
