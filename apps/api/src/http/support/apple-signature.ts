import { createHmac, timingSafeEqual } from 'node:crypto';

/** Comparação em tempo constante. */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** `x-apple-signature: hmacsha256=<hex>`: HMAC-SHA256 do corpo com o segredo cadastrado no webhook do App Store Connect. */
export function appleSignatureValid(secret: string, rawBody: string, header: string | undefined): boolean {
  if (!header) return false;
  const expected = `hmacsha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  return sameSecret(header.trim().toLowerCase(), expected);
}
