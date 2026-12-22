import { cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { PluginOption } from 'vite';
import { hoverOnlyPointer } from './src/lib/hover-only-pointer.ts';

// Em desenvolvimento, tudo que começa com /api vai para a API local (porta 3000),
// então o navegador só fala com um endereço e não há CORS para configurar.
//
// `npm run dev:https` serve em https com certificado de desenvolvimento autoassinado e aceita conexões da
// rede local: é o que permite testar a localização (Flash) num celular, já que o navegador só libera o GPS
// em conexão segura. O aviso de "site não seguro" do certificado é esperado nesse modo.
const useHttps = process.env['HTTPS'] === '1';
const plugins: PluginOption[] = [react()];
if (useHttps) {
  const { default: basicSsl } = await import('@vitejs/plugin-basic-ssl');
  plugins.push(basicSsl());
}

// Site de apresentação (pasta /site da raiz) publicado também em askout.com.br/sobre/, no domínio principal, para o
// Google juntar a força das buscas num endereço só (o canonical do site aponta para lá). Só no deploy do
// Cloudflare Pages (CF_PAGES=1) ou com SITE_SOBRE=1: o build do app (Capacitor) não leva o site junto.
if (process.env['CF_PAGES'] === '1' || process.env['SITE_SOBRE'] === '1') {
  const site = fileURLToPath(new URL('../../site', import.meta.url));
  plugins.push({
    name: 'askout-site-sobre',
    apply: 'build',
    closeBundle() {
      if (!existsSync(site)) return;
      const out = fileURLToPath(new URL('./dist/sobre', import.meta.url));
      cpSync(site, out, { recursive: true, filter: (src) => !/serve\.mjs$|robots\.txt$/.test(src) });
    },
  });
}

export default defineConfig({
  plugins,
  // Todo `:hover` só vale com mouse; no toque ele "grudava" no app (ver src/lib/hover-only-pointer.ts).
  css: { postcss: { plugins: [hoverOnlyPointer()] } },
  server: {
    port: 5173,
    host: useHttps ? true : undefined,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
