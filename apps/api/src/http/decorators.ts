import { SetMetadata, createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Actor } from '../core/types.ts';

export const IS_PUBLIC = 'askout:isPublic';
/** Rota aberta (cadastro, login). Todas as outras exigem token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ALLOW_PENDING_PROFILE = 'askout:allowPendingProfile';
/** Rota liberada para quem entrou pelo Google/Apple e ainda não completou o cadastro (as outras respondem 403 até concluir). */
export const AllowPendingProfile = () => SetMetadata(ALLOW_PENDING_PROFILE, true);

export interface AuthedRequest {
  headers: Record<string, string | string[] | undefined>;
  /** IP de quem chamou (com `trust proxy`, o do cliente). */
  ip?: string;
  url?: string;
  originalUrl?: string;
  socket?: { remotePort?: number };
  actor?: Actor;
  /** A conta pode ver eventos +18 (posto pelo AuthGuard). Sem conta, vale o cabeçalho do visitante (AdultContentInterceptor). */
  adultContent?: boolean;
}

/** Quem está autenticado; o guard global garante que existe em toda rota não pública. */
export const CurrentActor = createParamDecorator((_data: unknown, context: ExecutionContext): Actor => {
  const request = context.switchToHttp().getRequest<AuthedRequest>();
  if (!request.actor) throw new Error('Rota sem autenticação usando CurrentActor');
  return request.actor;
});
