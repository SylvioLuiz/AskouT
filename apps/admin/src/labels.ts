import { dailySession, isDailyEvent } from './daily-session.ts';
import type { ClaimStatus, EventOrigin, EventOriginKind, ReportReason, Resolution, UserStatus } from './types.ts';

export const REASON_LABEL: Record<ReportReason, string> = {
  SPAM: 'Spam',
  OFFENSIVE: 'Ofensivo',
  NUDITY: 'Nudez',
  VIOLENCE: 'Violência',
  FALSE_INFO: 'Informação falsa',
  OTHER: 'Outro motivo',
};

export const STATUS_LABEL: Record<UserStatus, string> = {
  ACTIVE: 'Ativa',
  SUSPENDED: 'Suspensa',
  DELETION_REQUESTED: 'Exclusão pedida',
};

export const CLAIM_LABEL: Record<ClaimStatus, string> = {
  PENDING: 'Em análise',
  APPROVED: 'Aprovado',
  REJECTED: 'Recusado',
};

export const RESOLUTION_LABEL: Record<Resolution, string> = {
  DISMISSED: 'Sem problema',
  ACTIONED: 'Providência tomada',
};

export const ACTION_LABEL: Record<string, string> = {
  USER_SUSPENDED: 'Suspendeu a conta',
  USER_REACTIVATED: 'Reativou a conta',
  USER_BIRTHDATE_CHANGED: 'Corrigiu a data de nascimento',
  USER_PROFILE_EDITED: 'Editou o perfil',
  CLAIM_APPROVED: 'Aprovou pedido de dono',
  CLAIM_REJECTED: 'Recusou pedido de dono',
  VENUE_SIGNUP_APPROVED: 'Aprovou inscrição de bar pelo site',
  VENUE_SIGNUP_REJECTED: 'Recusou inscrição de bar pelo site',
  VENUE_OWNER_REMOVED: 'Tirou o responsável do local',
  VENUE_EDITED: 'Editou o local',
  VENUES_MERGED: 'Uniu dois locais',
  VENUE_DELETED: 'Apagou um local',
  VENUE_CREATED: 'Cadastrou um local',
  VENUES_IMPORTED: 'Importou locais de planilha',
  PLACE_EVENT_EDITED: 'Editou um evento do local',
  POST_REMOVED: 'Apagou um post',
  PLACE_EVENT_REMOVED: 'Apagou um evento do local',
  STORY_REMOVED: 'Apagou um story',
  FEED_POST_REMOVED: 'Apagou uma publicação do feed',
  FEED_COMMENT_REMOVED: 'Apagou um comentário do feed',
  COMMENT_REMOVED: 'Apagou um comentário de post',
  REPORT_DISMISSED: 'Denúncia: sem problema',
  REPORT_ACTIONED: 'Denúncia: providência tomada',
  REPORT_REPLIED: 'Denúncia: resposta enviada a quem denunciou',
  REPORT_EVIDENCE_RECOVERED: 'Denúncia: mensagens buscadas na conversa',
  REPORT_MEDIA_VIEWED: 'Denúncia: mídia guardada aberta',
  HUNTER_ENABLED: 'Ligou o Hunter',
  HUNTER_DISABLED: 'Desligou o Hunter',
  HUNTER_EVENT_REMOVED: 'Removeu um evento do Hunter',
  HUNTER_EVENTS_REMOVED_ALL: 'Removeu todos os eventos do Hunter',
  PAYMENTS_ENABLED: 'Ligou o pagamento do impulsionamento',
  PAYMENTS_DISABLED: 'Desligou o pagamento do impulsionamento',
  BOOST_PACKAGES_UPDATED: 'Mudou os pacotes de impulsionamento à venda',
  EVENT_EXTRA_CREATED: 'Cadastrou configuração de evento',
  EVENT_EXTRA_UPDATED: 'Editou configuração de evento',
  EVENT_EXTRA_REMOVED: 'Apagou configuração de evento',
  APP_VERSION_UPDATED: 'Mudou a versão do app nas lojas',
  SITE_SPEED_SITES_UPDATED: 'Mudou os sites da velocidade dos sites',
  TASTE_CREATED: 'Cadastrou gosto de rolê',
  ALERT_WORD_CREATED: 'Cadastrou palavra no filtro',
  ALERT_WORD_UPDATED: 'Editou palavra do filtro',
  ALERT_WORD_REMOVED: 'Apagou palavra do filtro',
  TASTE_UPDATED: 'Editou gosto de rolê',
  TASTE_REMOVED: 'Apagou gosto de rolê',
  RECO_EXPERIMENT_ENABLED: 'Ligou o teste A/B do “Para você”',
  RECO_EXPERIMENT_CHANGED: 'Mudou o tamanho do controle do teste A/B',
  RECO_EXPERIMENT_DISABLED: 'Desligou o teste A/B do “Para você”',
  VENUE_TOP_SHOWN: 'Mostrou o Top 10 dos locais no app',
  VENUE_TOP_HIDDEN: 'Escondeu o Top 10 dos locais no app',
  VENUE_TIP_REMOVED: 'Removeu uma dica de local',
  ADMIN_LOGIN: 'Entrou na gestão',
  ADMIN_PASSWORD_CHANGED: 'Trocou a própria senha na gestão',
  CLAIM_DOCUMENT_VIEWED: 'Abriu o documento de um pedido de dono',
  EVENT_EXTRA_MOVED: 'Mudou a ordem das configurações de evento',
  TASTE_MOVED: 'Mudou a ordem dos gostos de rolê',
  EVENT_TYPE_CREATED: 'Cadastrou tipo de evento',
  EVENT_TYPE_UPDATED: 'Editou tipo de evento',
  EVENT_TYPE_MOVED: 'Mudou a ordem dos tipos de evento',
  HUNTER_SYNC_RUN: 'Buscou eventos no Hunter agora',
  ACCOUNT_DELETED: 'Apagou a própria conta',
  ACCOUNT_DATA_EXPORTED: 'Baixou a cópia dos próprios dados',
  MFA_ENABLED: 'Ligou a verificação em duas etapas',
  MFA_DISABLED: 'Desligou a verificação em duas etapas',
  MFA_RECOVERY_REGENERATED: 'Gerou novos códigos de recuperação',
  MFA_DISABLED_BY_ADMIN: 'Desligou a verificação em duas etapas (pela gestão)',
  REFERRAL_LINKED_BY_ADMIN: 'Registrou quem convidou (pela gestão)',
  BOOST_ORDERED: 'Pediu um impulsionamento',
  BOOST_CANCELLED: 'Cancelou um impulsionamento não pago',
  BOOST_PAID: 'Impulsionamento pago',
  BOOST_PAYMENT_REFUSED: 'Pagamento recusado (valor diferente)',
  CLOAKROOM_PAID: 'Chapelaria paga pelo app',
  CLOAKROOM_PAYMENT_REFUSED: 'Pagamento da chapelaria recusado (valor diferente)',
  ROLE_CHANGED: 'Papel da conta trocado',
  SOCIAL_CONNECTED: 'Conectou uma rede social da marca',
  SOCIAL_DISCONNECTED: 'Desconectou uma rede social da marca',
  SOCIAL_POST_PUBLISHED: 'Publicou nas redes sociais da marca',
  BLOG_POST_PUBLISHED: 'Publicou no blog do site',
  BLOG_POST_UNPUBLISHED: 'Tirou uma postagem do blog do site',
  BLOG_SOURCES_CHANGED: 'Mudou os sites de notícias do blog',
  FEED_POLL_CREATED: 'Criou uma enquete do feed',
  FEED_POLL_UPDATED: 'Mudou uma enquete do feed',
  FEED_POLL_REMOVED: 'Apagou uma enquete do feed',
  JUDICIAL_EXPORT: 'Gerou exportação judicial',
  LEGAL_HOLD_ON: 'Ligou a retenção legal',
  LEGAL_HOLD_OFF: 'Desligou a retenção legal',
  LEGAL_HOLD_PRESERVED: 'Conta apagada preservada pela retenção legal',
};

/** Grupos do filtro "O que" da auditoria (na ordem do menu). */
export const ACTION_GROUPS: { label: string; actions: string[] }[] = [
  { label: 'Contas', actions: ['USER_SUSPENDED', 'USER_REACTIVATED', 'USER_PROFILE_EDITED', 'USER_BIRTHDATE_CHANGED', 'ROLE_CHANGED', 'ACCOUNT_DELETED', 'ACCOUNT_DATA_EXPORTED', 'MFA_ENABLED', 'MFA_DISABLED', 'MFA_RECOVERY_REGENERATED', 'MFA_DISABLED_BY_ADMIN', 'REFERRAL_LINKED_BY_ADMIN'] },
  { label: 'Moderação', actions: ['POST_REMOVED', 'COMMENT_REMOVED', 'VENUE_TIP_REMOVED', 'STORY_REMOVED', 'FEED_POST_REMOVED', 'FEED_COMMENT_REMOVED', 'PLACE_EVENT_REMOVED', 'REPORT_DISMISSED', 'REPORT_ACTIONED', 'REPORT_REPLIED', 'REPORT_EVIDENCE_RECOVERED', 'REPORT_MEDIA_VIEWED'] },
  { label: 'Locais e eventos', actions: ['CLAIM_APPROVED', 'CLAIM_REJECTED', 'CLAIM_DOCUMENT_VIEWED', 'VENUE_SIGNUP_APPROVED', 'VENUE_SIGNUP_REJECTED', 'VENUE_CREATED', 'VENUES_IMPORTED', 'VENUE_EDITED', 'VENUES_MERGED', 'VENUE_DELETED', 'VENUE_OWNER_REMOVED', 'PLACE_EVENT_EDITED'] },
  { label: 'Pagamentos', actions: ['BOOST_ORDERED', 'BOOST_CANCELLED', 'BOOST_PAID', 'BOOST_PAYMENT_REFUSED', 'PAYMENTS_ENABLED', 'PAYMENTS_DISABLED', 'BOOST_PACKAGES_UPDATED', 'CLOAKROOM_PAID', 'CLOAKROOM_PAYMENT_REFUSED'] },
  { label: 'Configurações', actions: ['EVENT_EXTRA_CREATED', 'EVENT_EXTRA_UPDATED', 'EVENT_EXTRA_MOVED', 'EVENT_EXTRA_REMOVED', 'TASTE_CREATED', 'TASTE_UPDATED', 'TASTE_MOVED', 'TASTE_REMOVED', 'EVENT_TYPE_CREATED', 'EVENT_TYPE_UPDATED', 'EVENT_TYPE_MOVED', 'ALERT_WORD_CREATED', 'ALERT_WORD_UPDATED', 'ALERT_WORD_REMOVED', 'RECO_EXPERIMENT_ENABLED', 'RECO_EXPERIMENT_CHANGED', 'RECO_EXPERIMENT_DISABLED', 'VENUE_TOP_SHOWN', 'VENUE_TOP_HIDDEN', 'APP_VERSION_UPDATED', 'SITE_SPEED_SITES_UPDATED'] },
  { label: 'Redes sociais', actions: ['SOCIAL_CONNECTED', 'SOCIAL_DISCONNECTED', 'SOCIAL_POST_PUBLISHED'] },
  { label: 'Blog do site', actions: ['BLOG_POST_PUBLISHED', 'BLOG_POST_UNPUBLISHED', 'BLOG_SOURCES_CHANGED'] },
  { label: 'Enquetes do feed', actions: ['FEED_POLL_CREATED', 'FEED_POLL_UPDATED', 'FEED_POLL_REMOVED'] },
  { label: 'Hunter', actions: ['HUNTER_ENABLED', 'HUNTER_DISABLED', 'HUNTER_EVENT_REMOVED', 'HUNTER_EVENTS_REMOVED_ALL', 'HUNTER_SYNC_RUN'] },
  { label: 'Proteção judicial', actions: ['JUDICIAL_EXPORT', 'LEGAL_HOLD_ON', 'LEGAL_HOLD_OFF', 'LEGAL_HOLD_PRESERVED'] },
  { label: 'Acesso à gestão', actions: ['ADMIN_LOGIN', 'ADMIN_PASSWORD_CHANGED'] },
];

export const ACTOR_KIND_LABEL: Record<string, string> = {
  ADMIN: 'Gestão',
  USER: 'Pessoa no app',
  SYSTEM: 'Sistema',
};

export const TARGET_LABEL: Record<string, string> = {
  USER: 'Pessoa',
  SETTING: 'Configuração',
  CLAIM: 'Pedido',
  VENUE: 'Local',
  POST: 'Post',
  PLACE_EVENT: 'Evento do local',
  STORY: 'Story',
  STORY_REPORT: 'Denúncia de story',
  FEED_POST: 'Publicação do feed',
  FEED_COMMENT: 'Comentário do feed',
  COMMENT: 'Comentário de post',
  FEED_REPORT: 'Denúncia do feed',
  POST_REPORT: 'Denúncia de post',
  CONVERSATION_REPORT: 'Denúncia de conversa',
  USER_REPORT: 'Denúncia de perfil ou comentário',
  VENUE_STORY: 'Flash do local',
  VENUE_STORY_REPORT: 'Denúncia de flash do local',
  BOOST: 'Impulsionamento',
  HUNTER: 'Hunter',
  VENUE_SIGNUP: 'Inscrição de bar',
  BLOG_POST: 'Postagem do blog',
  FEED_POLL: 'Enquete do feed',
};

/** Nome de cada tipo de evento. Lista viva: começa com os de origem e é trocada pelo catálogo da gestão (event-kinds.ts). */
export const EVENT_KIND_LABEL: Record<string, string> = {
  DIGITAL: 'Digital', SHOW: 'Show', CINEMA: 'Cinema', THEATER: 'Espetáculos', EXHIBITION: 'Exposição', GASTRONOMY: 'Gastronomia',
  NIGHT: 'Noite', PARTY: 'Festa', OUTDOOR: 'Ar livre', SPORT: 'Esporte', OTHER: 'Outros',
};

const dateTime = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateOnly = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : dateTime.format(d).replace(/\./g, '');
}

const weekdayOnly = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
const hourMinute = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

/**
 * Quando um evento acontece, com o dia da semana: "ter, 12 de nov de 2026 · 21:00–03:00".
 * Se termina mais de um dia depois, mostra a data do fim também.
 */
export function formatEventWhen(startsAt: string, endsAt: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime())) return '—';
  const day = `${weekdayOnly.format(start)}, ${dateOnly.format(start)}`.replace(/\./g, '');
  if (Number.isNaN(end.getTime())) return `${day} · ${hourMinute.format(start)}`;
  // Evento diário: "todo dia 14:00–20:00, até 18 de dez".
  if (isDailyEvent(start, end)) return `${day} · todo dia ${hourMinute.format(start)}–${hourMinute.format(new Date(start.getTime() + ((end.getTime() - start.getTime()) % 86_400_000)))}, até ${dateOnly.format(end).replace(/\./g, '')}`;
  const long = end.getTime() - start.getTime() > 24 * 3_600_000;
  return `${day} · ${hourMinute.format(start)}–${long ? `${dateOnly.format(end).replace(/\./g, '')}, ` : ''}${hourMinute.format(end)}`;
}

/** Duração em horas e minutos: "6h", "1h30", "45min". */
export function formatDuration(startsAt: string, endsAt: string): string {
  // Evento diário (exposição, mostra): a duração de cada dia, não o período inteiro ("6h", não "726h").
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && isDailyEvent(start, end)) {
    const session = dailySession(start, end, start);
    return `${formatDuration(session.startsAt.toISOString(), session.endsAt.toISOString())} por dia`;
  }
  const minutes = Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000);
  if (!Number.isFinite(minutes) || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}min` : m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

/** Situação do evento agora: por vir, acontecendo ou já passou. */
export function eventStatus(startsAt: string, endsAt: string, now = Date.now()): 'UPCOMING' | 'LIVE' | 'PAST' {
  if (new Date(endsAt).getTime() < now) return 'PAST';
  // Evento diário: acontecendo só dentro do horário de cada dia.
  const s = dailySession(new Date(startsAt), new Date(endsAt), new Date(now));
  return s.startsAt.getTime() <= now && now < s.endsAt.getTime() ? 'LIVE' : 'UPCOMING';
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : dateOnly.format(d).replace(/\./g, '');
}

/** Data de nascimento AAAA-MM-DD como DD/MM/AAAA, sem passar por fuso (new Date mostraria o dia anterior em São Paulo). */
export function formatBirthDate(iso: string | null | undefined): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Texto de busca → parâmetro de URL; vazio some. */
export function query(params: Record<string, string | number | boolean | undefined>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '' || v === false) continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Abaixo desta largura o menu lateral vira gaveta (botão de menu no topo). Igual ao @media (max-width: 899px) do CSS. */
export const DRAWER_BREAKPOINT = 900;

export const PAYMENT_PROVIDER_LABEL: Record<'sandbox' | 'stripe' | 'none', string> = {
  sandbox: 'Teste (não cobra de verdade)',
  stripe: 'Stripe (Pix e cartão)',
  none: 'Nenhum (a venda é só pelo app)',
};

/** Quem pode publicar no feed de um evento, rolê ou local. */
export const FEED_POLICY_LABEL: Record<'OPEN' | 'MODERATED' | 'OWNER_ONLY', string> = {
  OPEN: 'Qualquer pessoa publica',
  MODERATED: 'Qualquer pessoa, com aprovação',
  OWNER_ONLY: 'Só quem administra',
};

/** Tipos de evento para escolher na edição (os ativos). Lista viva, trocada pelo catálogo da gestão (event-kinds.ts). */
export const EVENT_KIND_OPTIONS: { value: string; label: string }[] = Object.entries(EVENT_KIND_LABEL).map(([value, label]) => ({ value, label }));

/** Centavos como R$ 12,50. */
export function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—';
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Tipo da notificação automática, como aparece na gestão. */
export const NOTIFICATION_TYPE_LABEL: Record<string, string> = {
  MESSAGE: 'Mensagem',
  MEETUP_INVITE: 'Convite para encontro',
  MEETUP_ACCEPTED: 'Encontro aceito',
  MEETUP_CANCELLED: 'Encontro cancelado',
  GROUP_REMOVED: 'Saiu do grupo',
  FOLLOW_REQUEST: 'Pedido para seguir',
  FOLLOW_ACCEPTED: 'Pedido aceito',
  FOLLOW_NEW: 'Novo seguidor',
  FLASH_INVITE: 'NOW',
  POST_TAG: 'Marcação em post',
  POST_LIKE: 'Curtida',
  POST_COMMENT: 'Comentário',
  VENUE_CLAIM: 'Pedido de dono',
  EVENT_REMINDER: 'Lembrete de evento',
  VENUE_CALENDAR: 'Agenda do local',
  VENUE_EVENT: 'Evento de local seguido',
  WISH_MATCH: 'Amigo também quer ir',
  WHO_WAS_THERE: 'Quem estava no rolê',
  FEED_PENDING: 'Feed: aguardando aprovação',
  FEED_APPROVED: 'Feed: aprovado',
  FEED_REJECTED: 'Feed: recusado',
  FEED_COMMENT: 'Feed: comentário',
  FEED_MENTION: 'Feed: menção',
  FEED_REACTION: 'Feed: reação',
  FEED_NOTICE: 'Feed: aviso',
  FEED_NEW_POST: 'Feed: post novo',
  VENUE_TEAM: 'Equipe do local',
  ALBUM_SUMMARY: 'Álbum',
  GUEST_LIST: 'Lista de convidados',
  EVENT_ADMIN: 'Admin do evento',
  EVENT_UPDATE: 'Evento alterado',
  REPORT_REPLY: 'Resposta de denúncia',
};

/** Como a pessoa entrou. */
export const LOGIN_METHOD_LABEL: Record<string, string> = {
  PASSWORD: 'Senha',
  GOOGLE: 'Google',
  APPLE: 'Apple',
  SOCIAL: 'Conta externa',
  SMS: 'Código por SMS',
  MFA: 'Senha + duas etapas',
  SIGNUP: 'Cadastro',
  PASSWORD_RESET: 'Nova senha',
};

/** De onde veio o evento (lista e detalhe de eventos da gestão). */
export const EVENT_ORIGIN_LABEL: Record<EventOriginKind, string> = {
  VENUE: 'Local, pelo app',
  CALENDAR: 'Agenda do local',
  HUNTER: 'Hunter',
  IMPORT: 'Importado',
  SAMPLE: 'Dado de teste',
  PERSON: 'Pessoa, pelo app',
  GROUP: 'Grupo de amigos',
};

export const EVENT_ORIGIN_HINT: Record<EventOriginKind, string> = {
  VENUE: 'Criado por quem administra o local, no app.',
  CALENDAR: 'Subiu da agenda (iCal / Google Agenda) ligada ao local, depois de aprovado.',
  HUNTER: 'Publicado pelo Hunter.',
  IMPORT: 'Importado de uma fonte pública pelo script de importação.',
  SAMPLE: 'Criado como dado de teste.',
  PERSON: 'Criado por uma pessoa no app.',
  GROUP: 'Criado por uma pessoa dentro de um grupo de amigos.',
};

/** "Hunter · Instagram dos locais", "Importado · Sesc SP"... */
export function eventOriginText(o: EventOrigin): string {
  if (o.kind === 'IMPORT' && o.detail) return `${EVENT_ORIGIN_LABEL.IMPORT} · ${o.detail}`;
  if (o.kind === 'HUNTER' && o.source) return `${EVENT_ORIGIN_LABEL.HUNTER} · ${o.source}`;
  return EVENT_ORIGIN_LABEL[o.kind];
}
