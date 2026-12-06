import type { PrismaClient } from '@prisma/client';

/** Lista de e-mails separados por vírgula (ou ponto e vírgula), sem repetidos. */
export function parseEmailList(value: string | undefined): string[] {
  return [...new Set((value ?? '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => x.includes('@')))];
}

/** Os admins ativos recebem os alertas; sem nenhum admin, vai para o endereço de reserva (MODERATION_EMAIL). */
export function pickRecipients(adminEmails: readonly string[], fallback: string | undefined): string[] {
  const admins = parseEmailList(adminEmails.join(','));
  return admins.length > 0 ? admins : parseEmailList(fallback);
}

/**
 * Quem recebe os e-mails de moderação (denúncias, alertas de conteúdo): todos os admins ativos da plataforma, lidos do
 * banco a cada envio (quem vira ou deixa de ser admin entra ou sai na hora).
 */
export function moderationRecipients(prisma: PrismaClient, fallback: string | undefined): () => Promise<string[]> {
  return async () => {
    const admins = await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { email: true } });
    return pickRecipients(admins.map((a) => a.email), fallback);
  };
}
