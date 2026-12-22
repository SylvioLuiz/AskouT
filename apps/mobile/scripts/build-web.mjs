// Empacota o app web (apps/web) dentro da casca: gera `www/` com o site já apontando para a API de produção
// e injeta as pontes nativas (src/main.ts) antes do app.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mobile = join(here, '..');
const web = join(mobile, '..', 'web');
const www = join(mobile, 'www');

const apiUrl = process.env.VITE_API_URL;
if (!apiUrl || !/^https:\/\//.test(apiUrl)) {
  console.error('Defina VITE_API_URL com o endereço https da API (ex.: VITE_API_URL=https://api.seudominio.com.br).');
  process.exit(1);
}

function run(command, args, cwd, env = {}) {
  // No Windows o `npx` é um .cmd: sem `shell` o spawn falha com ENOENT (e, nas versões recentes do Node, com EINVAL).
  // Os argumentos aqui são fixos e sem espaços, então o shell não muda nada além de achar o executável.
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** Falha no envio não derruba o build: só a leitura das falhas fica pior. Os .map nunca vão dentro do app. */
function uploadSourceMaps() {
  const target = `${process.env.SENTRY_ORG}/${process.env.SENTRY_PROJECT}`;
  const args = ['-y', '--package', '@sentry/cli@4.9.0', 'sentry', 'sourcemap', 'upload', target, www];
  const result = spawnSync('npx', args, { cwd: mobile, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) console.warn('::warning::Não consegui enviar os source maps ao Sentry; o build segue.');
  for (const file of readdirSync(www, { recursive: true })) {
    if (/\.(js|css)\.map$/.test(file)) rmSync(join(www, file));
  }
}

const attribute = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

// Relatório de falhas (Sentry). O DSN é público (vai dentro do app); sem ele o relatório fica desligado.
// Com SENTRY_AUTH_TOKEN, SENTRY_ORG e SENTRY_PROJECT, envia também os source maps, para a falha apontar o arquivo e a
// linha do código original em vez do código minificado.
const sentryDsn = (process.env.SENTRY_DSN ?? '').trim();
const sourceMaps = Boolean(sentryDsn && process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT);
console.log(`Relatório de falhas: ${sentryDsn ? 'ligado' : 'desligado (sem SENTRY_DSN)'}; source maps: ${sourceMaps ? 'enviar' : 'não'}.`);

run('npx', ['vite', 'build', '--outDir', www, '--emptyOutDir', ...(sourceMaps ? ['--sourcemap', 'hidden'] : [])], web, { VITE_API_URL: apiUrl.replace(/\/+$/, '') });
// Endereço da API para o código nativo (iPhone e Android): o "Responder" da notificação manda a resposta direto,
// sem abrir o app web. Fica em public/askout-native.json dentro do app (Capacitor copia www/ para lá).
writeFileSync(join(www, 'askout-native.json'), JSON.stringify({ apiUrl: apiUrl.replace(/\/+$/, '') }) + '\n');
// Imagens da ficha das lojas (public/loja) servem só ao site: não entram no app.
rmSync(join(www, 'loja'), { recursive: true, force: true });
run('npx', ['esbuild', 'src/main.ts', '--bundle', '--format=esm', '--minify', '--target=es2022', ...(sourceMaps ? ['--sourcemap=external'] : []),
  `--outfile=${join(www, 'native-bridge.js')}`], mobile);
if (sourceMaps) uploadSourceMaps();

const indexPath = join(www, 'index.html');
const html = readFileSync(indexPath, 'utf8');
if (!html.includes('<head>')) {
  console.error('index.html sem <head>: não foi possível injetar as pontes nativas.');
  process.exit(1);
}
// Primeiro script do <head>: scripts de módulo rodam na ordem em que aparecem.
const sentryMeta = sentryDsn ? `\n    <meta name="askout-sentry" content="${attribute(sentryDsn)}" data-environment="${attribute(process.env.SENTRY_ENVIRONMENT ?? '')}" />` : '';
writeFileSync(indexPath, html.replace('<head>', () => `<head>${sentryMeta}\n    <script type="module" src="/native-bridge.js"></script>`));
console.log('Pronto: www/ gerado. Rode `npm run sync` (ou `npx cap sync`) para copiar para iOS e Android.');
