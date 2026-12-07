import { Inject, Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import type { Core } from '../core/index.ts';
import { loginMethodOf } from '../core/login-log.ts';
import { CORE } from './tokens.ts';

interface LoginRequest {
  method: string;
  originalUrl?: string;
  url: string;
  ip?: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Registra cada login que deu certo (a resposta trouxe a sessão: `{token, user}`), no app e na gestão, com o aparelho.
 * O desafio das duas etapas não conta: o login só vale no `mfa/verify`. Nunca atrasa nem derruba a resposta.
 */
@Injectable()
export class LoginRecorderInterceptor implements NestInterceptor {
  private readonly core: Core;
  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<LoginRequest>();
    if (req.method !== 'POST') return next.handle();
    const path = req.originalUrl ?? req.url;
    const body = typeof req.body === 'object' && req.body !== null ? (req.body as { provider?: unknown }) : {};
    const method = loginMethodOf(path, body.provider);
    if (!method) return next.handle();
    return next.handle().pipe(
      tap((result) => {
        const session = result as { token?: unknown; user?: { id?: unknown } } | null | undefined;
        if (!session || typeof session.token !== 'string' || typeof session.user?.id !== 'string') return;
        const agent = req.headers['user-agent'];
        const origin = req.headers['origin'];
        void this.core.logins
          .record({
            userId: session.user.id,
            method,
            surface: /\/admin\//.test(path) ? 'ADMIN' : 'APP',
            ip: req.ip ?? null,
            userAgent: typeof agent === 'string' ? agent : null,
            origin: typeof origin === 'string' ? origin : null,
          })
          .catch(() => undefined);
      }),
    );
  }
}
