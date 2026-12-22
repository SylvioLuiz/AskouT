/**
 * Relatório de falhas do app do celular (`window.AskouTCrash`, ver apps/mobile/src/crash-bridge.ts).
 * No navegador, ou num build sem o relatório ligado, a ponte não existe e nada é enviado.
 */
export interface NativeCrash {
  capture(error: unknown, context?: Record<string, string>): void;
  setUser(id: string | undefined): void;
}

const defaultHost = (): unknown => (typeof window === 'undefined' ? undefined : window);

function bridge(host: unknown): NativeCrash | undefined {
  const b = (host as { AskouTCrash?: Partial<NativeCrash> } | undefined)?.AskouTCrash;
  return b && typeof b.capture === 'function' && typeof b.setUser === 'function' ? (b as NativeCrash) : undefined;
}

export function reportCrash(error: unknown, context?: Record<string, string>, host: unknown = defaultHost()): void {
  try {
    bridge(host)?.capture(error, context);
  } catch {
    // o relatório nunca pode piorar a falha
  }
}

export function setCrashUser(id: string | undefined, host: unknown = defaultHost()): void {
  try {
    bridge(host)?.setUser(id);
  } catch {
    // idem
  }
}
