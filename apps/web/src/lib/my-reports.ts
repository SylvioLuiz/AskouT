import { t } from './i18n/index.ts';
import type { ReportReason } from './types.ts';

export type MyReportSubjectKind = 'POST' | 'EVENT' | 'EVENT_STORY' | 'VENUE_STORY' | 'CONVERSATION' | 'GROUP' | 'MESSAGE' | 'PROFILE' | 'COMMENT' | 'FEED_POST' | 'FEED_COMMENT';
export type MyReportStatus = 'OPEN' | 'DISMISSED' | 'ACTIONED';

/** Uma denúncia que a pessoa fez (Configurações > Suas denúncias). */
export interface MyReport {
  key: string;
  type: 'POST' | 'EVENT_STORY' | 'VENUE_STORY' | 'CONVERSATION' | 'USER' | 'FEED';
  reason: ReportReason;
  subject: { kind: MyReportSubjectKind; name: string | null };
  createdAt: string;
  status: MyReportStatus;
  resolvedAt: string | null;
  /** Resposta da equipe do AskouT, quando houver. */
  reply: { id: string; message: string; createdAt: string; seen: boolean } | null;
}

/** "Post de @ana", "Conversa com @bia", "Flash de Bar do Zé"... */
export function reportSubjectLabel(subject: MyReport['subject']): string {
  const who = subject.name ? `@${subject.name}` : null;
  switch (subject.kind) {
    case 'POST':
      return who ? t('Post de {who}', { who }) : t('Post');
    case 'EVENT':
      return subject.name ? t('Evento {name}', { name: subject.name }) : t('Evento');
    case 'EVENT_STORY':
      return who ? t('Flash de {who}', { who }) : t('Flash de evento');
    case 'VENUE_STORY':
      return subject.name ? t('Flash de {who}', { who: subject.name }) : t('Flash de local');
    case 'CONVERSATION':
      return who ? t('Conversa com {who}', { who }) : t('Conversa');
    case 'GROUP':
      return subject.name ? t('Grupo {name}', { name: subject.name }) : t('Conversa em grupo');
    case 'MESSAGE':
      return who ? t('Mensagem de {who}', { who }) : t('Mensagem no chat');
    case 'PROFILE':
      return who ? t('Perfil de {who}', { who }) : t('Perfil');
    case 'COMMENT':
      return who ? t('Comentário de {who}', { who }) : t('Comentário');
    case 'FEED_POST':
      return who ? t('Publicação de {who} no feed', { who }) : t('Publicação no feed');
    case 'FEED_COMMENT':
      return who ? t('Comentário de {who} no feed', { who }) : t('Comentário no feed');
  }
}

export function reportReasonLabel(reason: ReportReason): string {
  switch (reason) {
    case 'SPAM':
      return t('Spam ou propaganda');
    case 'OFFENSIVE':
      return t('Ofensivo ou discurso de ódio');
    case 'NUDITY':
      return t('Nudez ou conteúdo sexual');
    case 'VIOLENCE':
      return t('Violência');
    case 'FALSE_INFO':
      return t('Informação falsa');
    default:
      return t('Outro motivo');
  }
}

export function reportStatusLabel(status: MyReportStatus): string {
  return status === 'OPEN' ? t('Em análise') : status === 'ACTIONED' ? t('Providência tomada') : t('Analisada, sem violação');
}
