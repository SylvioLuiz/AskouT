import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { VISITOR_ADULT_HEADER, isAdultResponse, stripAdultItems } from '../core/adult-content.ts';
import { notFound } from '../core/errors.ts';
import type { AuthedRequest } from './decorators.ts';

/** Quem fez a chamada pode ver eventos +18? Com conta, decide a data de nascimento; sem conta, a resposta do visitante. */
export function allowsAdultContent(req: AuthedRequest): boolean {
  if (req.actor) return req.adultContent === true;
  const header = req.headers[VISITOR_ADULT_HEADER];
  return (Array.isArray(header) ? header[0] : header) === '1';
}

/**
 * Esconde eventos +18 de quem não pode ver: tira das listas todo item com `adultOnly: true` e responde
 * "não encontrado" para a página de um evento +18. Ninguém é bloqueado; maiores de 18 recebem tudo como antes.
 */
@Injectable()
export class AdultContentInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    // A gestão vê tudo (quem modera precisa ver o evento +18 para decidir).
    const path = req.originalUrl ?? req.url ?? '';
    if (/\/admin\//.test(path) || allowsAdultContent(req)) return next.handle();
    return next.handle().pipe(
      map((body: unknown) => {
        if (isAdultResponse(body)) throw notFound('Evento não encontrado');
        return stripAdultItems(body);
      }),
    );
  }
}
