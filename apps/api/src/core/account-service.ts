import { conflict, forbidden, notFound, validationError } from './errors.ts';
import type { AuthService } from './auth-service.ts';
import type { JudicialService } from './judicial-service.ts';
import type { CoreDeps } from './ports.ts';
import { recordAudit } from './audit.ts';

export interface AccountExportFile {
  /** Nome sugerido para o arquivo. */
  filename: string;
  data: Record<string, unknown>;
}

/**
 * Direitos do titular (LGPD): baixar uma cópia dos próprios dados e apagar a conta.
 */
export class AccountService {
  private readonly deps: CoreDeps;
  private readonly auth: AuthService;
  private readonly judicial: JudicialService | undefined;

  constructor(deps: CoreDeps, auth: AuthService, judicial?: JudicialService) {
    this.deps = deps;
    this.auth = auth;
    this.judicial = judicial;
  }

  /** Se a conta tem senha própria. Quem entra só com Google ou Apple não tem senha para trocar. */
  async passwordStatus(userId: string): Promise<{ hasPassword: boolean }> {
    return { hasPassword: !(await this.isPasswordless(userId)) };
  }

  /** Conta criada pelo Google/Apple que nunca definiu senha. Quem tem senha e só ligou o Google continua com senha. */
  private async isPasswordless(userId: string): Promise<boolean> {
    const user = await this.deps.users.findById(userId);
    return user?.passwordless === true;
  }

  /** Troca a senha de quem está logado, conferindo a atual. Conta só com Google/Apple não tem senha conhecida. */
  async changePassword(userId: string, input: { currentPassword: unknown; newPassword: unknown }): Promise<{ token: string }> {
    if (await this.isPasswordless(userId)) {
      throw forbidden('Sua conta entra com Google ou Apple e não tem senha própria no AskouT.');
    }
    return this.auth.changePassword(userId, input);
  }

  /** Cria a primeira senha de quem entrou só pelo Google/Apple. */
  async createPassword(userId: string, input: { newPassword: unknown }): Promise<{ hasPassword: true; token: string }> {
    const { token } = await this.auth.createPassword(userId, input);
    return { hasPassword: true, token };
  }

  /** Cópia dos dados da pessoa em JSON. Não inclui arquivos de imagem e vídeo, só o que existe sobre eles. */
  async exportData(userId: string): Promise<AccountExportFile> {
    const profile = await this.deps.users.findProfileById(userId);
    if (!profile) throw notFound('Conta não encontrada');
    const now = this.deps.clock.now();
    const sections = await this.deps.account.exportData(userId);
    await recordAudit(this.deps, { actorId: userId, actorKind: 'USER', action: 'ACCOUNT_DATA_EXPORTED', targetType: 'USER', targetId: userId, targetLabel: `@${profile.username}`, note: 'Baixou a cópia dos próprios dados (LGPD)' });
    return {
      filename: `askout-meus-dados-${profile.username}-${now.toISOString().slice(0, 10)}.json`,
      data: {
        generatedAt: now.toISOString(),
        notes: 'Cópia dos seus dados no AskouT. Fotos e vídeos não vão neste arquivo, apenas o registro de que existem. Mensagens de outras pessoas não são suas e não aparecem aqui.',
        ...sections,
        consents: (await this.deps.consents.listByUser(userId, 1000)).map((e) => ({ purpose: e.purpose, granted: e.granted, source: e.source, at: e.at.toISOString() })),
      },
    };
  }

  /**
   * Apaga a conta e tudo o que depende dela. Não tem volta.
   * Confirmação: digitar o próprio @usuário e, em conta com senha, a senha. Conta que entra só com Google ou Apple não tem senha para digitar.
   */
  async deleteAccount(userId: string, input: { username?: unknown; password?: unknown }): Promise<{ deleted: true }> {
    const { users, hasher, account, clock } = this.deps;
    const user = await users.findById(userId);
    const profile = await users.findProfileById(userId);
    if (!user || !profile) throw notFound('Conta não encontrada');

    if (typeof input.username !== 'string' || input.username.trim().replace(/^@/, '').toLowerCase() !== profile.username.toLowerCase()) {
      throw validationError('Confirmação incorreta', { username: 'Digite o seu @usuário exatamente como ele aparece' });
    }
    if (user.role === 'ADMIN') throw forbidden('Contas de administração não podem ser apagadas por aqui. Peça para outra pessoa da gestão mudar o seu papel antes.');

    if (user.passwordless !== true) {
      if (typeof input.password !== 'string' || input.password === '') throw validationError('Confirmação incorreta', { password: 'Digite a sua senha' });
      if (!(await hasher.verify(input.password, user.passwordHash))) throw validationError('Confirmação incorreta', { password: 'Senha incorreta' });
    }

    if ((await account.activeBoostCount(user.id, clock.now())) > 0) {
      throw conflict('Você tem um impulsionamento pago em andamento. Espere terminar ou fale com o suporte antes de apagar a conta.');
    }

    // Retenção legal: guarda a cópia antes. Se não der para guardar, a conta não é apagada.
    await this.judicial?.preserveBeforeAccountDeletion(user.id);
    await account.deleteAccount(user.id);
    // Fica o registro de que a conta existiu e foi apagada pela própria pessoa (sem e-mail nem outros dados).
    await recordAudit(this.deps, {
      actorId: user.id, actorKind: 'USER', action: 'ACCOUNT_DELETED', targetType: 'USER', targetId: user.id, targetLabel: `@${profile.username}`,
      note: 'Apagou a própria conta pelo app', changes: [{ field: 'conta criada em', before: user.createdAt.toISOString(), after: null }],
    });
    // Confirmação para a própria pessoa. A conta já foi apagada: se o envio falhar, a exclusão continua valendo.
    try {
      await this.deps.mailer.sendAccountDeleted({ to: user.email, username: profile.username });
    } catch {
      // melhor esforço
    }
    return { deleted: true };
  }
}
