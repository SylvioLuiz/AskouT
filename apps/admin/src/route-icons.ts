import type { RoutePath } from './routes.ts';

/**
 * Ícones de traço do menu lateral, desenhados em SVG (24×24) para seguir a cor do texto.
 * Cada rota do menu tem o seu; o teste de rotas confere que nenhuma fica sem.
 */
export const ROUTE_ICONS: Record<RoutePath, string> = {
  '/': 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  '/denuncias': 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  '/pedidos': 'M9 12l2 2 4-4M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  '/inscricoes-bares': 'M3 9l2-5h14l2 5M4 9v11h16V9M9 20v-6h6v6',
  '/filtro-palavras': 'M4 6h16M7 12h10M10 18h4',
  '/pessoas': 'M16 20v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 10a3 3 0 100-6 3 3 0 000 6zM22 20v-2a4 4 0 00-3-3.9M16 4.1a3 3 0 010 5.8',
  '/convites': 'M4 11h16v9H4zM2 7h20v4H2zM12 7v13M12 7C10 3 6 3 6 6s4 1 6 1c2 0 6 2 6-1s-4-3-6 1',
  '/locais': 'M12 21s-7-6.2-7-12a7 7 0 0114 0c0 5.8-7 12-7 12zM12 11.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  '/eventos': 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  '/top-locais': 'M8 4h8v5a4 4 0 01-8 0zM8 6H4a4 4 0 004 4M16 6h4a4 4 0 01-4 4M12 13v4M8 21h8',
  '/hunter': 'M12 12l6-6M21 12a9 9 0 11-9-9M17 12a5 5 0 11-5-5',
  '/posts': 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 9.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z',
  '/feed': 'M5 19a1 1 0 100-2 1 1 0 000 2zM4 11a9 9 0 019 9M4 4a16 16 0 0116 16',
  '/enquetes': 'M4 5h10v4H4zM4 11h16v4H4zM4 17h7v4H4z',
  '/gostos': 'M12 20s-8-4.5-8-10.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15.5 12 20 12 20z',
  '/notificacoes': 'M22 2L11 13M22 2l-7 20-4-9-9-4z',
  '/notificacoes-automaticas': 'M13 2L4 14h7l-1 8 9-12h-7z',
  '/quem-topa-hoje': 'M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  '/redes-sociais': 'M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zM18 22a3 3 0 100-6 3 3 0 000 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  '/blog': 'M4 4h11l5 5v11H4zM15 4v5h5M8 13h8M8 17h5',
  '/acessos': 'M3 17l6-6 4 4 8-8M15 7h6v6',
  '/retencao': 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  '/lojas': 'M5 8h14l-1 13H6zM9 8V6a3 3 0 016 0v2',
  '/velocidade-sites': 'M12 14l4-4M4.9 19a9 9 0 1114.2 0',
  '/pagamentos': 'M2 6h20v12H2zM2 10h20M6 15h4',
  '/tipos-evento': 'M3 12V3h9l9 9-9 9zM7.5 7.5h.01',
  '/config-eventos': 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4',
  '/versao-app': 'M7 2h10v20H7zM11 18h2',
  '/auditoria': 'M3 12a9 9 0 103-6.7M3 4v4h4M12 7v5l3 2',
};
