/** Descobre o que foi denunciado pelo caminho da rota; `undefined` se não for uma denúncia. */
export function reportKind(method: string, path: string): string | undefined {
  if (method !== 'POST') return undefined;
  const p = path.split('?')[0]!.replace(/\/+$/, '');
  if (!p.endsWith('/report')) return undefined;
  if (/\/feed\/comments\/[^/]+\/report$/.test(p)) return 'comentário do feed';
  if (/\/feed\/posts\/[^/]+\/report$/.test(p)) return 'publicação do feed';
  if (/\/comments\/[^/]+\/report$/.test(p)) return 'comentário';
  if (/\/venue-stories\/[^/]+\/report$/.test(p)) return 'flash de local';
  if (/\/stories\/[^/]+\/report$/.test(p)) return 'flash de evento';
  if (/\/posts\/[^/]+\/report$/.test(p)) return 'post';
  if (/\/conversations\/[^/]+\/report$/.test(p)) return 'conversa';
  if (/\/profiles\/[^/]+\/report$/.test(p) || /^\/?[^/]+\/report$/.test(p)) return 'perfil';
  return 'conteúdo';
}


/** MODERATION_EMAIL aceita mais de um endereço, separados por vírgula (ou ponto e vírgula). */
export function moderationRecipients(to: string): string[] {
  return [...new Set(to.split(/[,;\s]+/).map((x) => x.trim()).filter((x) => x.includes('@')))];
}
