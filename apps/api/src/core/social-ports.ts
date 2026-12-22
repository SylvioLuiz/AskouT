/**
 * Redes sociais do AskouT (Instagram e LinkedIn): a gestão conecta a conta da marca e publica as novidades.
 * Os tokens ficam cifrados nas configurações; os posts (texto, imagem e o resultado em cada rede) ficam em tabela própria.
 */

export type SocialNetwork = 'INSTAGRAM' | 'LINKEDIN';
export const SOCIAL_NETWORKS: readonly SocialNetwork[] = ['INSTAGRAM', 'LINKEDIN'];

/** Conta conectada: quem é na rede (para mostrar na gestão) e o que publicar exige. */
export interface SocialAccountInfo {
  /** Id na rede (Instagram: id do usuário; LinkedIn: URN de quem publica, página ou pessoa). */
  id: string;
  name: string;
  /** @usuario (Instagram) ou endereço da página (LinkedIn), quando houver. */
  handle: string | null;
  /** Endereço do perfil, para abrir da gestão. */
  profileUrl: string | null;
}

export interface SocialTokenSet {
  accessToken: string;
  expiresAt: Date | null;
  refreshToken: string | null;
  refreshExpiresAt: Date | null;
}

export interface SocialCredentials extends SocialTokenSet {
  account: SocialAccountInfo;
}

/** O que vai para a rede. A imagem é JPEG; o Instagram busca pelo endereço público, o LinkedIn recebe os bytes. */
export interface SocialPublishInput {
  text: string;
  image: { url: string; bytes: Uint8Array; altText: string | null } | null;
}

export interface SocialPublishResult {
  externalId: string;
  url: string | null;
}

/** A rede recusou o acesso (token vencido ou revogado): a conta precisa ser conectada de novo. */
export class SocialAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SocialAuthError';
  }
}

/** A rede recusou o post (imagem fora do formato, limite do dia, texto). A mensagem vai para a gestão. */
export class SocialPublishError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SocialPublishError';
  }
}

/** Uma rede social: login (OAuth), renovação do acesso e publicação. */
export interface SocialNetworkClient {
  readonly network: SocialNetwork;
  /** Endereço da tela de autorização da rede, com o `state` assinado. */
  authorizeUrl(state: string): string;
  /** Troca o código do retorno pelo acesso (já o de longa duração) e descobre a conta. */
  connect(code: string): Promise<SocialCredentials>;
  /** Renova o acesso antes de vencer. `undefined` quando a rede não deixa renovar (aí é conectar de novo). */
  refresh(credentials: SocialCredentials): Promise<SocialTokenSet | undefined>;
  publish(credentials: SocialCredentials, input: SocialPublishInput): Promise<SocialPublishResult>;
}

/** DRAFT (rascunho), SCHEDULED (agendado), PUBLISHING (saindo agora), PUBLISHED, PARTIAL (saiu em parte das redes) ou FAILED. */
export type SocialPostStatus = 'DRAFT' | 'SCHEDULED' | 'PUBLISHING' | 'PUBLISHED' | 'PARTIAL' | 'FAILED';

export interface SocialPostNetworkResult {
  status: 'PUBLISHED' | 'FAILED';
  externalId: string | null;
  url: string | null;
  error: string | null;
  at: string;
}

export interface SocialPostRecord {
  id: string;
  text: string;
  link: string | null;
  altText: string | null;
  /** JPEG já reduzido na gestão. */
  image: Uint8Array | null;
  networks: SocialNetwork[];
  status: SocialPostStatus;
  scheduledAt: Date | null;
  results: Partial<Record<SocialNetwork, SocialPostNetworkResult>>;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
}

export interface SocialPostRepository {
  create(post: SocialPostRecord): Promise<void>;
  update(post: SocialPostRecord): Promise<void>;
  get(id: string): Promise<SocialPostRecord | undefined>;
  /** Mais recentes primeiro (sem os bytes da imagem; `hasImage` diz se tem). */
  list(limit: number): Promise<(Omit<SocialPostRecord, 'image'> & { hasImage: boolean })[]>;
  /** Para a agenda: posts com data marcada (`scheduledAt`) ou de publicação (`publishedAt`) em [from, to). */
  between(from: Date, to: Date, limit: number): Promise<(Omit<SocialPostRecord, 'image'> & { hasImage: boolean })[]>;
  delete(id: string): Promise<void>;
  /** Só a imagem (para o endereço público que o Instagram busca). */
  image(id: string): Promise<Uint8Array | undefined>;
  /**
   * Pega para publicar: troca de `from` para PUBLISHING só se ainda estiver em `from`.
   * Devolve false se outra instância (ou outro clique) já pegou.
   */
  claim(id: string, from: SocialPostStatus, at: Date): Promise<boolean>;
  /** Agendados com hora já passada. */
  due(now: Date, limit: number): Promise<string[]>;
}
