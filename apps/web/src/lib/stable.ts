/**
 * Partilha de estrutura: devolve `next`, mas reaproveitando de `prev` todo pedaço (objeto, lista ou valor) que veio igual.
 * Se nada mudou, devolve o próprio `prev`. A conversa recarrega do servidor a cada poucos segundos e cada resposta vem
 * com objetos novos; com isso, só o que mudou de fato troca de identidade, e a tela não redesenha tudo à toa.
 */
export function shareEqual<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return prev as T;
  if (Array.isArray(prev) && Array.isArray(next)) {
    let same = prev.length === next.length;
    const out = next.map((item, i) => {
      const shared = shareEqual(prev[i], item);
      if (!Object.is(shared, prev[i])) same = false;
      return shared;
    });
    return (same ? prev : out) as T;
  }
  if (isPlain(prev) && isPlain(next)) {
    const prevKeys = Object.keys(prev);
    const nextKeys = Object.keys(next);
    let same = prevKeys.length === nextKeys.length;
    const out: Record<string, unknown> = {};
    for (const key of nextKeys) {
      const shared = shareEqual(prev[key], next[key]);
      if (!Object.prototype.hasOwnProperty.call(prev, key) || !Object.is(shared, prev[key])) same = false;
      out[key] = shared;
    }
    return (same ? prev : out) as T;
  }
  return next;
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/** Hora do servidor arredondada para o minuto: o que as bolhas mostram ("Hoje", "Até 21:30") não muda dentro do mesmo minuto. */
export function minuteOf(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms - (ms % 60_000)).toISOString();
}
