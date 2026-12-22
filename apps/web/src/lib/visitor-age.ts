/**
 * Pergunta de idade do visitante (sem login). Antes de mostrar qualquer evento, o app pergunta se a pessoa tem 18 anos
 * ou mais. Quem responde "sim" vê tudo; quem responde "não" deixa de ver os eventos +18 (a API tira da resposta).
 * A resposta fica só neste aparelho. Com conta, quem decide é a data de nascimento.
 */
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const KEY = 'askout.visitor.adult';

export type VisitorAge = 'ADULT' | 'MINOR';

/** A resposta guardada, ou undefined enquanto não respondeu. */
export function readVisitorAge(storage: StorageLike | undefined): VisitorAge | undefined {
  try {
    const raw = storage?.getItem(KEY);
    return raw === 'ADULT' || raw === 'MINOR' ? raw : undefined;
  } catch {
    return undefined;
  }
}

export function saveVisitorAge(storage: StorageLike | undefined, answer: VisitorAge): void {
  try {
    storage?.setItem(KEY, answer);
  } catch {
    // sem armazenamento: vale só até fechar (o app guarda também em memória)
  }
}
