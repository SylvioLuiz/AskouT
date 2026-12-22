export const ROUTES = [
  { path: '/', label: 'Painel' },
  { path: '/pedidos', label: 'Pedidos de donos' },
  { path: '/inscricoes-bares', label: 'Inscrições de bares' },
  { path: '/denuncias', label: 'Denúncias' },
  { path: '/filtro-palavras', label: 'Filtro de palavras' },
  { path: '/pessoas', label: 'Pessoas' },
  { path: '/locais', label: 'Locais' },
  { path: '/eventos', label: 'Eventos' },
  { path: '/top-locais', label: 'Top 10 por nicho' },
  { path: '/tipos-evento', label: 'Tipos de evento' },
  { path: '/config-eventos', label: 'Config. de eventos' },
  { path: '/gostos', label: 'Gostos' },
  { path: '/posts', label: 'Posts' },
  { path: '/feed', label: 'Feed' },
  { path: '/enquetes', label: 'Enquetes' },
  { path: '/retencao', label: 'Retenção' },
  { path: '/acessos', label: 'Acessos e cadastros' },
  { path: '/lojas', label: 'Lojas' },
  { path: '/velocidade-sites', label: 'Velocidade dos sites' },
  { path: '/convites', label: 'Convites' },
  { path: '/notificacoes', label: 'Notificações' },
  { path: '/notificacoes-automaticas', label: 'Notificações automáticas' },
  { path: '/quem-topa-hoje', label: 'Quem topa hoje?' },
  { path: '/redes-sociais', label: 'Redes sociais' },
  { path: '/blog', label: 'Blog do site' },
  { path: '/pagamentos', label: 'Pagamentos' },
  { path: '/hunter', label: 'Hunter' },
  { path: '/versao-app', label: 'Versão do app' },
  { path: '/auditoria', label: 'Auditoria' },
] as const;

export type RoutePath = (typeof ROUTES)[number]['path'];

export function matchRoute(pathname: string): RoutePath {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return ROUTES.find((r) => r.path === clean)?.path ?? '/';
}

/**
 * Menu lateral da gestão: o Painel fica solto no topo e o resto vai em seções fixas (sempre abertas), por área,
 * com Configurações por último. Toda rota nova precisa entrar em uma seção (o teste de rotas confere).
 */
export const MENU_TOP: readonly RoutePath[] = ['/'];

export const MENU_GROUPS: readonly { id: string; label: string; items: readonly RoutePath[] }[] = [
  { id: 'moderacao', label: 'Moderação', items: ['/denuncias', '/pedidos', '/inscricoes-bares', '/filtro-palavras'] },
  { id: 'pessoas', label: 'Pessoas', items: ['/pessoas', '/convites'] },
  { id: 'locais-eventos', label: 'Locais e eventos', items: ['/locais', '/eventos', '/top-locais', '/hunter'] },
  { id: 'conteudo', label: 'Conteúdo', items: ['/posts', '/feed', '/enquetes', '/gostos'] },
  { id: 'comunicacao', label: 'Comunicação', items: ['/notificacoes', '/notificacoes-automaticas', '/quem-topa-hoje', '/redes-sociais', '/blog'] },
  { id: 'relatorios', label: 'Relatórios', items: ['/acessos', '/retencao', '/lojas', '/velocidade-sites', '/pagamentos'] },
  { id: 'configuracoes', label: 'Configurações', items: ['/tipos-evento', '/config-eventos', '/versao-app', '/auditoria'] },
];

export function routeLabel(path: RoutePath): string {
  return ROUTES.find((r) => r.path === path)?.label ?? path;
}

/** Grupo do menu que contém a rota (undefined para as rotas soltas no topo). */
export function groupOf(path: RoutePath): string | undefined {
  return MENU_GROUPS.find((g) => g.items.includes(path))?.id;
}
