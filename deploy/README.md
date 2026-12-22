# Colocar o AskouT no ar (askout.com.br)

Montagem escolhida: **Cloudflare** (DNS + site + portal de gestão, grátis) · **Railway** (API + banco Postgres) · **Resend** (e-mail).
Endereços: `askout.com.br` (site) · `api.askout.com.br` (API) · `gestao.askout.com.br` (portal de gestão).

> Nada disto foi executado de verdade ainda contra Railway/Render. Os passos do Dockerfile (instalar dependências, `prisma generate`, `migrate deploy` e subir a API) foram reproduzidos à mão, em uma cópia limpa e com um Postgres real, e a API respondeu em `/saude` com a configuração de produção; a imagem Docker em si nunca foi construída. Plano B de hospedagem: `render.yaml` na raiz. Se um passo falhar, mande a mensagem de erro.

## 1. Cloudflare: DNS (uma vez, ~10 min + espera)
1. Crie a conta grátis em cloudflare.com → **Add a domain** → `askout.com.br` → plano **Free**.
2. Ele mostra **dois servidores de nome** (algo como `xxx.ns.cloudflare.com`). 
3. No Hostinger: **Domínios → askout.com.br → DNS / Nameservers → Alterar servidores de nome** → cole os dois. Salve.
4. Volte ao Cloudflare e clique em **Check nameservers**. Pode levar de minutos a 24 h. Daí em diante os registros de DNS são criados no Cloudflare (não mais no Hostinger).

## 2. Railway: API e banco
1. railway.com → **New Project → Deploy from GitHub repo** → `SylvioLuiz/AskouT`.
2. No serviço criado: **Settings → Build → Dockerfile Path** = `apps/api/Dockerfile` (a raiz do repositório é o contexto). **Healthcheck Path** = `/saude`.
3. No mesmo projeto: **New → Database → PostgreSQL**.
4. No serviço da API, **Variables**:

| Variável | Valor |
|---|---|
| `DATABASE_URL` | referência ao banco: `${{Postgres.DATABASE_URL}}` |
| `JWT_SECRET` | texto aleatório (veja abaixo) |
| `CODE_SECRET` | outro texto aleatório, DIFERENTE do anterior |
| `CORS_ORIGINS` | `https://askout.com.br,https://www.askout.com.br,https://gestao.askout.com.br,https://localhost,capacitor://localhost` |
| `PUBLIC_WEB_URL` | `https://askout.com.br` |
| `EMAIL_TRANSPORT` | `resend` |
| `RESEND_API_KEY` | a chave do passo 4 |
| `EMAIL_FROM` | `AskouT <nao-responda@askout.com.br>` |
| `OSM_CONTACT` | `contato@askout.com.br` |

   Para gerar cada segredo (no seu Mac): `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. Nunca cole segredos no chat nem no GitHub.
5. **Settings → Networking → Custom Domain** → `api.askout.com.br`. O Railway mostra um destino (CNAME). No Cloudflare (DNS → Add record): tipo **CNAME**, nome `api`, destino o que o Railway mostrou, **Proxy desligado (nuvem cinza)**.
6. Teste: abrir `https://api.askout.com.br/saude` deve mostrar `{"ok":true}`.

## 3. Cloudflare Pages: site e portal de gestão
Crie **dois projetos** (Workers & Pages → Create → Pages → Connect to Git → `AskouT`):

| | Site | Portal de gestão |
|---|---|---|
| Build command | `npm ci && npm run build -w @askout/web` | `npm ci && npm run build -w @askout/admin` |
| Build output directory | `apps/web/dist` | `apps/admin/dist` |
| Variáveis | `VITE_API_URL=https://api.askout.com.br` · `NODE_VERSION=22` · `VITE_SUPPORT_EMAIL=suporte@askout.com.br` · `VITE_PRIVACY_EMAIL=privacidade@askout.com.br` · `VITE_MAP_STYLE_URL` (estilo do mapa; ver GOLIVE) | `VITE_API_URL=https://api.askout.com.br` · `NODE_VERSION=22` |
| Domínio personalizado | `askout.com.br` e `www.askout.com.br` | `gestao.askout.com.br` |

Em cada projeto: **Custom domains → Set up a domain**; como o DNS já está no Cloudflare, o registro é criado sozinho.

## 4. Resend: e-mail
1. resend.com → conta grátis → **Domains → Add Domain** → `askout.com.br`.
2. Ele lista registros (SPF, DKIM e outros). Crie cada um no Cloudflare (DNS → Add record), com **Proxy desligado**. Clique em **Verify**.
3. **API Keys → Create** (permissão de envio) e cole em `RESEND_API_KEY` no Railway.
4. Recomendado: adicione também o registro DMARC que o Resend sugerir.

## 5. Primeiro acesso
1. Abra `https://askout.com.br` e crie a sua conta (o código chega por e-mail).
2. Para virar administrador do portal: no Railway, no serviço da API, abra o terminal e rode `npx tsx apps/api/scripts/make-admin.ts seu@email.com`. Depois entre em `https://gestao.askout.com.br`.

## O que ainda falta depois disso
Ver `GOLIVE.md`: fotos e vídeos ainda ficam dentro do banco (mover para o Cloudflare R2), limite de requisições, política de privacidade, chaves do Google/Apple, compilação do aplicativo nas lojas.

## Blog do site (Gestão > Blog do site)

A cada 5 horas a API lê os feeds RSS dos sites de shows, festas e cultura da lista (editável na própria página) e grava as notícias novas que falam de evento (filtro em `apps/api/src/core/blog-topic.ts`; só título, resumo, link e data, sem repetir link; apagadas depois de 30 dias, tabela `BlogNews`). Depois de cada coleta a API deixa uma postagem sugerida pronta (o assunto que aparece em mais de um veículo); ao abrir a página, a gestão vê as sugestões e mais são geradas até 3, uma por vez, só quando faltam (poupa a cota grátis do Gemini). Cada sugestão pode ser aprovada (vira rascunho para pôr a opinião e revisar), ignorada (volta em 2 dias) ou descartada. A gestão também pesquisa nessas notícias, gera o rascunho com o Gemini a partir do ponto de vista de quem escreve, revisa e publica em `https://askout-site.onrender.com/blog/`. O site continua estático: o comando de build do serviço `askout-site` no Render é `node site/build-blog.mjs`, que baixa as postagens publicadas (`GET <API>/blog/posts`) e gera o HTML, o RSS, o sitemap e o llms.txt.

| Onde | Variável | Para quê |
|---|---|---|
| API | `GEMINI_API_KEY` | Liga "Gerar rascunho com IA". Chave grátis do Google AI Studio (pode ser a mesma do Hunter). Sem ela, dá para escrever à mão. |
| API | `GEMINI_MODEL` | Opcional: modelo (padrão `gemini-2.5-flash`, grátis no plano gratuito). |
| API | `BLOG_SITE_DEPLOY_HOOK` | O "Deploy Hook" do serviço `askout-site` no Render (Settings → Deploy Hook). A cada publicação a API chama esse endereço e o site atualiza em 1 a 2 minutos; depois avisa o Bing pelo IndexNow. Sem ela, as postagens entram no próximo deploy do site. |
| API | `BLOG_SITE_URL` | Opcional: endereço do site (padrão `https://askout-site.onrender.com`). |
| Site (Render) | Build Command | `node site/build-blog.mjs` (já no `render.yaml`; se o serviço não segue o Blueprint, troque à mão em Settings → Build Command). |
| Site (Render) | `BLOG_API_URL` | Opcional: endereço da API (padrão `https://api.askout.com.br`). |

## Redes sociais (Gestão > Redes sociais)

A gestão conecta o Instagram e o LinkedIn do AskouT e publica as novidades nas duas redes (na hora ou agendado). Cada rede só aparece como "conectável" depois que o app dela estiver configurado na API:

| Variável | Para quê |
|---|---|
| `PUBLIC_API_URL` | Endereço público da API (padrão `https://api.askout.com.br`). Os endereços de retorno do login e a imagem que o Instagram baixa saem dele. |
| `INSTAGRAM_APP_ID` · `INSTAGRAM_APP_SECRET` | App da Meta com o produto **Instagram** → "API setup with Instagram login". Endereço de retorno: `<PUBLIC_API_URL>/social/instagram/callback`. |
| `INSTAGRAM_CONFIG_ID` | Para apps novos da Meta, que só oferecem o **login unificado**: id da configuração em Casos de uso → API do Instagram → "Configuração da API com login unificado". Com ele, `INSTAGRAM_APP_ID` é o id do app da Meta (o do topo do painel) e `INSTAGRAM_APP_SECRET` a chave secreta em Configurações do app → Básico. O acesso não vence, então não há renovação. Registre o mesmo endereço de retorno nessa tela. |
| `LINKEDIN_CLIENT_ID` · `LINKEDIN_CLIENT_SECRET` | App no LinkedIn Developers. Endereço de retorno: `<PUBLIC_API_URL>/social/linkedin/callback`. |
| `LINKEDIN_POST_AS` | `organization` (padrão, publica como a Página; exige o produto "Community Management API") ou `person` (publica no perfil de quem conecta; produtos "Share on LinkedIn" + "Sign In with LinkedIn using OpenID Connect"). |
| `LINKEDIN_ORGANIZATION_ID` | Opcional: número da Página, se quem conecta administra mais de uma. |
| `LINKEDIN_API_VERSION` | Opcional: versão mensal da API (AAAAMM, padrão `202611`). O LinkedIn desliga cada versão depois de cerca de um ano. |

A gestão precisa estar em `CORS_ORIGINS` (é para lá que o login da rede volta).
