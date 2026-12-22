/**
 * Enquetes do dia no feed: a gestão deixa enquetes numa fila e o app publica algumas por dia. Quem vota igual, na mesma
 * região, aparece um para o outro só como sugestão de amizade.
 */
export interface FeedPollOption {
  id: string;
  label: string;
}

export interface FeedPollRecord {
  id: string;
  question: string;
  options: FeedPollOption[];
  /** Dia em que foi publicada (AAAA-MM-DD, horário de Brasília); null enquanto está na fila. */
  day: string | null;
  /** Qual das enquetes do dia (0, 1, 2...). Na fila, 0. */
  slot: number;
  /** Lugar na fila (menor sai antes). */
  position: number;
  createdById: string | null;
  createdAt: Date;
}

/**
 * O voto. A região é um quadrado de cerca de 11 km (décimo de grau), nunca a posição: repetir o voto de outros pontos
 * não revela onde alguém está. null = votou sem localização (não entra nas sugestões).
 */
export interface FeedPollVoteRecord {
  pollId: string;
  userId: string;
  option: string;
  latCell: number | null;
  lngCell: number | null;
  votedAt: Date;
}

/** Uma sugestão mostrada e o que aconteceu entre as duas pessoas (seguir é do sugerido ou de volta). */
export interface FeedPollSuggestionOutcome {
  pollId: string;
  userId: string;
  suggestedId: string;
  shownAt: Date;
  /** Quando quem viu a sugestão seguiu (ou pediu para seguir) a pessoa. */
  followedAt: Date;
  accepted: boolean;
  /** Quando a pessoa sugerida seguiu de volta (só aceito); null = ainda não. */
  followedBackAt: Date | null;
}

export interface FeedPollRepository {
  find(id: string): Promise<FeedPollRecord | undefined>;
  /** As publicadas no dia, pela vaga. */
  listByDay(day: string): Promise<FeedPollRecord[]>;
  /** Publica a próxima da fila na vaga do dia. Se outra instância ocupou a vaga antes, devolve a dela. Fila vazia: undefined. */
  publishNext(day: string, slot: number): Promise<FeedPollRecord | undefined>;
  /** Na fila (por posição), depois as publicadas (mais recentes primeiro). */
  list(limit: number): Promise<FeedPollRecord[]>;
  create(poll: FeedPollRecord): Promise<void>;
  /** Só muda o que ainda está na fila. */
  updateQueued(id: string, patch: { question?: string; options?: FeedPollOption[]; position?: number }): Promise<boolean>;
  deleteQueued(id: string): Promise<boolean>;
  vote(vote: FeedPollVoteRecord): Promise<void>;
  findVote(pollId: string, userId: string): Promise<FeedPollVoteRecord | undefined>;
  /** Votos por enquete e opção. */
  counts(pollIds: readonly string[]): Promise<{ pollId: string; option: string; count: number }[]>;
  /** Quem votou igual no mesmo quadrado ou nos vizinhos, voto mais recente primeiro. */
  sameVoters(vote: { pollId: string; userId: string; option: string; latCell: number; lngCell: number }, limit: number): Promise<string[]>;
  /** Apaga a região dos votos antigos (o voto fica, para a contagem). */
  forgetRegions(before: Date): Promise<number>;
  /** Registra as sugestões mostradas; a primeira vez de cada par na enquete é a que vale. */
  recordShown(pollId: string, userId: string, suggestedIds: readonly string[], at: Date): Promise<void>;
  /** Sugestões que viraram ao menos um "seguir". */
  outcomes(): Promise<FeedPollSuggestionOutcome[]>;
}
