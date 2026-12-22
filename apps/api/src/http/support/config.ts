import { apnsKeyIsValid } from '../../infra/push/apns-sender.ts';
import { parseServiceAccount } from '../../infra/google/service-account.ts';
import type { ServiceAccountCredentials } from '../../infra/google/service-account.ts';
import { vapidKeysMatch } from '../../infra/push/web-push-sender.ts';
import { weatherKitKeyIsValid } from '../../infra/weather/weather-sources.ts';
import type { WeatherKitConfig } from '../../infra/weather/weather-sources.ts';
export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  codeSecret: string;
  tokenTtlSeconds: number;
  corsOrigins: string[];
  /** Limite de requisições ligado. Só dá para desligar (RATE_LIMIT=off) fora de produção. */
  rateLimitEnabled: boolean;
  /** Quantos proxies confiáveis ficam na frente da API (Railway = 1). Define de onde vem o IP do cliente. */
  trustProxyHops: number;
  /** “console” imprime o código no terminal (só desenvolvimento); “resend” envia e-mail de verdade. */
  emailTransport: 'console' | 'resend';
  /** Dados do Resend, só quando `emailTransport` é “resend”. */
  resend: { apiKey: string; from: string; replyTo: string | undefined } | undefined;
  /** Reserva para os avisos de moderação quando não há nenhum admin ativo (MODERATION_EMAIL; padrão suporte@askout.com.br). Normalmente vão para os admins. */
  moderationEmail: string;
  /** Contato (e-mail ou site) enviado no User-Agent ao consultar o OpenStreetMap. Opcional em desenvolvimento. */
  osmContact: string | undefined;
  /** Chave do Google Places. Sem ela, a fonte Google fica desligada e o app usa só OpenStreetMap. */
  googlePlacesKey: string | undefined;
  /** Chave do Google para a PageSpeed Insights API (Velocidade dos sites na gestão). Sem ela, tenta a do Places. */
  pageSpeedKey: string | undefined;
  /** Chave da Giphy (GIPHY_API_KEY) para GIFs nos comentários. Sem ela o recurso fica desligado e o app esconde o botão. */
  giphyApiKey: string | undefined;
  /** Chave do Pexels (PEXELS_API_KEY, grátis) para buscar fotos na web para a capa do evento. Sem ela o botão some. */
  pexelsApiKey: string | undefined;
  /** Previsão do tempo pela Apple (WEATHERKIT_KEY_ID, WEATHERKIT_SERVICE_ID, WEATHERKIT_PRIVATE_KEY e o Team ID). Vale para iPhone, Android e web. */
  weatherKit: WeatherKitConfig | undefined;
  /** Open-Meteo: só com a chave do plano pago (OPEN_METEO_API_KEY) ou WEATHER_OPEN_METEO=on, porque o grátis é só para uso não comercial. */
  openMeteo: { apiKey: string | undefined } | undefined;
  /** MET Norway: reserva grátis (uso comercial permitido) quando o WeatherKit não tem chave ou falha. Ligado por padrão; WEATHER_MET_NORWAY=off desliga. */
  metNorway: boolean;
  /** SMS (login pelo celular com código). "off" (padrão) desliga; "console" imprime no log (fora de produção); "twilio" envia de verdade. */
  smsTransport: 'off' | 'console' | 'twilio';
  /** Dados do Twilio, só quando `smsTransport` é "twilio". Remetente: número (TWILIO_FROM) ou Messaging Service (TWILIO_MESSAGING_SERVICE_SID). */
  twilio: { accountSid: string; authToken: string; from: string | undefined; messagingServiceSid: string | undefined } | undefined;
  /** Teto de buscas ao Google por dia, para não estourar o crédito gratuito sem perceber. */
  googleDailyLimit: number;
  /** ID do aplicativo Google (client ID web) para "Entrar com Google". Sem ele, o botão não aparece. */
  googleClientId: string | undefined;
  /** ID do cliente OAuth "iOS" do Google (login nativo no iPhone). Sem ele, o app do iPhone não mostra "Continuar com o Google". */
  googleIosClientId: string | undefined;
  /** Google Agenda (sincronizar agenda). Liga com GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET. */
  googleCalendar: { clientId: string; clientSecret: string; redirectUri: string; webBaseUrl: string } | undefined;
  /** Outlook (Microsoft Graph) em Sincronizar agendas. Liga com MICROSOFT_CLIENT_ID + MICROSOFT_CLIENT_SECRET. */
  microsoftCalendar: { clientId: string; clientSecret: string; redirectUri: string } | undefined;
  /** Endereço do site, para voltar depois de ligar uma agenda. */
  webBaseUrl: string;
  /**
   * Redes sociais da marca (Gestão > Redes sociais). `publicApiBase` é o endereço público desta API (PUBLIC_API_URL):
   * os endereços de retorno do login das redes e a imagem que o Instagram baixa saem dele.
   */
  social: {
    publicApiBase: string;
    instagram: { appId: string; appSecret: string; redirectUri: string; configId?: string } | undefined;
    linkedin: { clientId: string; clientSecret: string; redirectUri: string; postAs: 'organization' | 'person'; apiVersion: string; organizationId?: string } | undefined;
  };
  /**
   * Blog do site de apresentação (Gestão > Blog do site). `gemini` liga a escrita com IA (GEMINI_API_KEY, plano
   * gratuito do AI Studio; GEMINI_MODEL troca o modelo). `deployHookUrl` (BLOG_SITE_DEPLOY_HOOK, o "Deploy Hook" do
   * serviço askout-site no Render) faz o site atualizar sozinho ao publicar.
   */
  blog: {
    siteUrl: string;
    gemini: { apiKey: string; model: string } | undefined;
    deployHookUrl: string | undefined;
    indexNowKey: string | undefined;
  };
  /** ID de serviço da Apple (Services ID) para "Entrar com a Apple". Sem ele, o botão não aparece. */
  appleClientId: string | undefined;
  /** Bundle id do app nativo na Apple (aceito como público do token de "Entrar com a Apple"). */
  appleAppId: string | undefined;
  /** Segredo das automações das lojas (APP_RELEASE_SECRET): GitHub Actions mandam como Bearer e a Apple assina o webhook com ele. */
  appReleaseSecret: string | undefined;
  /** Chaves VAPID do Web Push. Sem as duas, o aviso fora do app fica desligado (o sino dentro do app continua). */
  vapid: { publicKey: string; privateKey: string; subject: string } | undefined;
  /** Chave da Apple (APNs) para avisos no app do iPhone. Sem as três variáveis, o push do app fica desligado. */
  apns: { keyId: string; teamId: string; privateKey: string; bundleId: string; production: boolean } | undefined;
  /** Conta de serviço do Google (aviso no Android pelo FCM e conferência de compra no Google Play). */
  googleServiceAccount: ServiceAccountCredentials | undefined;
  /**
   * Projeto do Firebase onde o app Android está registrado (FCM_PROJECT_ID). Sem isso, o push vai para o projeto da
   * conta de serviço. Serve quando a conta é de outro projeto (a do Google Play) e recebeu acesso ao FCM do Firebase.
   */
  fcmProjectId: string | undefined;
  /** Nome do pacote do app no Google Play. */
  googlePlayPackage: string;
  /**
   * Chave de API do App Store Connect (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8; a mesma das Actions do iPhone) para avaliações
   * e, com ASC_VENDOR_NUMBER, downloads na página Lojas da gestão. ASC_APP_ID é opcional (o id é achado pelo bundle id).
   */
  appStoreConnect: { keyId: string; issuerId: string; privateKey: string; vendorNumber?: string; appId?: string } | undefined;
  /** Bucket dos relatórios do Play Console (GOOGLE_PLAY_REPORTS_BUCKET, ex.: pubsite_prod_rev_0123…), para instalações e nota. */
  googlePlayReportsBucket: string | undefined;
  /** Provedor de pagamento do impulsionamento. “sandbox” é só de teste (não cobra); “stripe” cobra de verdade; sem valor, recusa criar pedidos. */
  paymentProvider: 'sandbox' | 'stripe' | undefined;
  /** Dados da Stripe, só quando `paymentProvider` é “stripe”. */
  stripe: { secretKey: string; webhookSecret: string; webBaseUrl: string } | undefined;
  /**
   * Chave geral do impulsionamento pago. Desligada por padrão: sem `PAYMENTS_ENABLED=true` nenhum pedido novo é aceito
   * (anúncios já pagos continuam valendo). Ligar só depois do lançamento nas lojas.
   */
  paymentsEnabled: boolean;
  /** Valor do impulsionamento por dia, em centavos de real. */
  boostPricePerDayCents?: number;
  /** Valor por dia na compra dentro do app (iOS/Android), em centavos. Padrão: o mesmo da web. */
  boostStorePricePerDayCents?: number;
}

const MIN_SECRET = 32;

/** Valida o ambiente de uma vez e lista TODOS os problemas, para o erro de subida ser útil. */
/** 90 dias. */
export const DEFAULT_TOKEN_TTL_SECONDS = 86_400 * 90;

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const problems: string[] = [];

  const rawEnv = env.NODE_ENV ?? 'development';
  if (rawEnv !== 'development' && rawEnv !== 'test' && rawEnv !== 'production') {
    problems.push('NODE_ENV deve ser development, test ou production');
  }
  const nodeEnv = rawEnv === 'production' || rawEnv === 'test' ? rawEnv : 'development';

  const port = Number(env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT deve ser um inteiro entre 1 e 65535');

  const databaseUrl = env.DATABASE_URL ?? '';
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) problems.push('DATABASE_URL deve começar com postgresql://');

  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < MIN_SECRET) problems.push(`JWT_SECRET precisa ter ao menos ${MIN_SECRET} caracteres`);

  const codeSecret = env.CODE_SECRET ?? '';
  if (codeSecret.length < MIN_SECRET) problems.push(`CODE_SECRET precisa ter ao menos ${MIN_SECRET} caracteres`);
  if (jwtSecret.length >= MIN_SECRET && jwtSecret === codeSecret) {
    problems.push('JWT_SECRET e CODE_SECRET devem ser diferentes');
  }

  // Sessão longa como nas redes sociais: o app renova o token sempre que é aberto, então só cai depois de 90 dias sem uso
  // (ou antes, se a senha mudar, a conta for suspensa ou apagada).
  const tokenTtlSeconds = Number(env.TOKEN_TTL_SECONDS ?? String(DEFAULT_TOKEN_TTL_SECONDS));
  if (!Number.isInteger(tokenTtlSeconds) || tokenTtlSeconds < 60 || tokenTtlSeconds > 86_400 * 365) {
    problems.push('TOKEN_TTL_SECONDS deve ficar entre 60 e 31536000');
  }

  const emailRaw = env.EMAIL_TRANSPORT ?? 'console';
  const emailTransport: AppConfig['emailTransport'] = emailRaw === 'resend' ? 'resend' : 'console';
  let resend: AppConfig['resend'];
  if (emailRaw === 'resend') {
    const apiKey = env.RESEND_API_KEY?.trim() ?? '';
    const from = env.EMAIL_FROM?.trim() ?? '';
    const replyTo = env.EMAIL_REPLY_TO?.trim() || undefined;
    const before = problems.length;
    if (!/^re_[A-Za-z0-9_-]{8,}$/.test(apiKey)) problems.push('RESEND_API_KEY deve ser a chave da API do Resend (re_…)');
    if (!/^(?:[^<>@\r\n]+<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/.test(from)) problems.push('EMAIL_FROM deve ser um e-mail do seu domínio, como "AskouT <nao-responda@seudominio.com.br>"');
    if (replyTo !== undefined && !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(replyTo)) problems.push('EMAIL_REPLY_TO deve ser um e-mail');
    if (problems.length === before) resend = { apiKey, from, replyTo };
  } else if (emailRaw !== 'console') {
    problems.push('EMAIL_TRANSPORT deve ser "console" ou "resend"');
  } else if (nodeEnv === 'production') {
    problems.push('Em produção o envio "console" é recusado: ele imprime os códigos de cadastro no log. Use EMAIL_TRANSPORT=resend');
  }

  const smsRaw = env.SMS_TRANSPORT?.trim() || 'off';
  let smsTransport: AppConfig['smsTransport'] = 'off';
  let twilio: AppConfig['twilio'];
  if (smsRaw === 'twilio') {
    const accountSid = env.TWILIO_ACCOUNT_SID?.trim() ?? '';
    const authToken = env.TWILIO_AUTH_TOKEN?.trim() ?? '';
    const from = env.TWILIO_FROM?.trim() || undefined;
    const messagingServiceSid = env.TWILIO_MESSAGING_SERVICE_SID?.trim() || undefined;
    const before = problems.length;
    if (!/^AC[0-9a-fA-F]{32}$/.test(accountSid)) problems.push('TWILIO_ACCOUNT_SID deve ser o Account SID do Twilio (AC…)');
    if (!/^[0-9a-fA-F]{32}$/.test(authToken)) problems.push('TWILIO_AUTH_TOKEN deve ser o Auth Token do Twilio');
    if (!from && !messagingServiceSid) problems.push('Informe TWILIO_FROM (número no formato +5511…) ou TWILIO_MESSAGING_SERVICE_SID (MG…)');
    if (from !== undefined && !/^\+[1-9]\d{7,14}$/.test(from)) problems.push('TWILIO_FROM deve ser um número no formato internacional, ex.: +15551234567');
    if (messagingServiceSid !== undefined && !/^MG[0-9a-fA-F]{32}$/.test(messagingServiceSid)) problems.push('TWILIO_MESSAGING_SERVICE_SID deve começar com MG');
    if (problems.length === before) {
      smsTransport = 'twilio';
      twilio = { accountSid, authToken, from, messagingServiceSid };
    }
  } else if (smsRaw === 'console') {
    if (nodeEnv === 'production') problems.push('Em produção SMS_TRANSPORT=console é recusado: ele imprime os códigos no log. Use "twilio" ou "off"');
    else smsTransport = 'console';
  } else if (smsRaw !== 'off') {
    problems.push('SMS_TRANSPORT deve ser "off", "console" ou "twilio"');
  }

  const rateLimitEnabled = !(env.RATE_LIMIT === 'off' && nodeEnv !== 'production');
  if (env.RATE_LIMIT === 'off' && nodeEnv === 'production') problems.push('RATE_LIMIT=off não é aceito em produção');
  const trustProxyHops = env.TRUST_PROXY_HOPS === undefined || env.TRUST_PROXY_HOPS.trim() === '' ? (nodeEnv === 'production' ? 1 : 0) : Number(env.TRUST_PROXY_HOPS);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) problems.push('TRUST_PROXY_HOPS deve ser um inteiro entre 0 e 5');
  const corsOrigins = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
  if (corsOrigins.some((o) => o === '*')) problems.push('CORS_ORIGINS não aceita "*"; liste as origens');

  const googleDailyLimit = Number(env.GOOGLE_DAILY_LIMIT ?? '500');
  if (!Number.isInteger(googleDailyLimit) || googleDailyLimit < 1 || googleDailyLimit > 100_000) {
    problems.push('GOOGLE_DAILY_LIMIT deve ser um inteiro entre 1 e 100000');
  }

  const vapidPublic = env.VAPID_PUBLIC_KEY?.trim() ?? '';
  const vapidPrivate = env.VAPID_PRIVATE_KEY?.trim() ?? '';
  const vapidSubject = env.VAPID_SUBJECT?.trim() || 'mailto:contato@askout.invalid';
  let vapid: AppConfig['vapid'];
  if (vapidPublic !== '' || vapidPrivate !== '') {
    if (vapidPublic === '' || vapidPrivate === '') problems.push('VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY devem ser definidas juntas');
    else if (!vapidKeysMatch({ publicKey: vapidPublic, privateKey: vapidPrivate })) problems.push('VAPID_PUBLIC_KEY não corresponde à VAPID_PRIVATE_KEY (rode "npm run update" ou gere de novo o par)');
    else if (!/^(mailto:|https:\/\/)/.test(vapidSubject)) problems.push('VAPID_SUBJECT deve começar com mailto: ou https://');
    else vapid = { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject };
  }

  const wkKeyId = env.WEATHERKIT_KEY_ID?.trim() ?? '';
  const wkServiceId = env.WEATHERKIT_SERVICE_ID?.trim() ?? '';
  const wkPrivateKey = env.WEATHERKIT_PRIVATE_KEY?.trim() ?? '';
  const wkTeamId = env.WEATHERKIT_TEAM_ID?.trim() || env.APNS_TEAM_ID?.trim() || '';
  let weatherKit: WeatherKitConfig | undefined;
  if (wkKeyId !== '' || wkServiceId !== '' || wkPrivateKey !== '') {
    if (wkKeyId === '' || wkServiceId === '' || wkPrivateKey === '') problems.push('WEATHERKIT_KEY_ID, WEATHERKIT_SERVICE_ID e WEATHERKIT_PRIVATE_KEY devem ser definidas juntas');
    else if (!/^[A-Z0-9]{10}$/.test(wkKeyId)) problems.push('WEATHERKIT_KEY_ID deve ter 10 letras/números (mostrado ao criar a chave na Apple)');
    else if (!/^[A-Z0-9]{10}$/.test(wkTeamId)) problems.push('WEATHERKIT_TEAM_ID (ou APNS_TEAM_ID) deve ter 10 letras/números (Team ID da conta Apple)');
    else if (!weatherKitKeyIsValid(wkPrivateKey)) problems.push('WEATHERKIT_PRIVATE_KEY não é uma chave .p8 válida (cole o conteúdo inteiro do arquivo, com BEGIN/END PRIVATE KEY)');
    else weatherKit = { keyId: wkKeyId, teamId: wkTeamId, serviceId: wkServiceId, privateKey: wkPrivateKey };
  }
  const openMeteoKey = env.OPEN_METEO_API_KEY?.trim() || undefined;
  const openMeteoRaw = env.WEATHER_OPEN_METEO?.trim().toLowerCase() || (openMeteoKey ? 'on' : 'off');
  if (openMeteoRaw !== 'on' && openMeteoRaw !== 'off') problems.push('WEATHER_OPEN_METEO deve ser on ou off');
  const openMeteo = openMeteoRaw === 'on' ? { apiKey: openMeteoKey } : undefined;
  const metNorwayRaw = env.WEATHER_MET_NORWAY?.trim().toLowerCase() || 'on';
  if (metNorwayRaw !== 'on' && metNorwayRaw !== 'off') problems.push('WEATHER_MET_NORWAY deve ser on ou off');
  const metNorway = metNorwayRaw === 'on';

  const apnsKeyId = env.APNS_KEY_ID?.trim() ?? '';
  const apnsTeamId = env.APNS_TEAM_ID?.trim() ?? '';
  const apnsPrivateKey = env.APNS_PRIVATE_KEY?.trim() ?? '';
  const apnsBundleId = env.APNS_BUNDLE_ID?.trim() || env.APPLE_APP_ID?.trim() || 'br.com.askout';
  const apnsEnvironment = (env.APNS_ENVIRONMENT?.trim().toLowerCase() || 'production');
  let apns: AppConfig['apns'];
  if (apnsKeyId !== '' || apnsTeamId !== '' || apnsPrivateKey !== '') {
    if (apnsKeyId === '' || apnsTeamId === '' || apnsPrivateKey === '') problems.push('APNS_KEY_ID, APNS_TEAM_ID e APNS_PRIVATE_KEY devem ser definidas juntas');
    else if (!/^[A-Z0-9]{10}$/.test(apnsKeyId)) problems.push('APNS_KEY_ID deve ter 10 letras/números (mostrado ao criar a chave na Apple)');
    else if (!/^[A-Z0-9]{10}$/.test(apnsTeamId)) problems.push('APNS_TEAM_ID deve ter 10 letras/números (Team ID da conta Apple)');
    else if (!apnsKeyIsValid(apnsPrivateKey)) problems.push('APNS_PRIVATE_KEY não é uma chave .p8 válida (cole o conteúdo inteiro do arquivo, com BEGIN/END PRIVATE KEY)');
    else if (apnsEnvironment !== 'production' && apnsEnvironment !== 'sandbox') problems.push('APNS_ENVIRONMENT deve ser production ou sandbox');
    else apns = { keyId: apnsKeyId, teamId: apnsTeamId, privateKey: apnsPrivateKey, bundleId: apnsBundleId, production: apnsEnvironment === 'production' };
  }

  const googleSaRaw = env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim() ?? '';
  let googleServiceAccount: ServiceAccountCredentials | undefined;
  if (googleSaRaw !== '') {
    googleServiceAccount = parseServiceAccount(googleSaRaw);
    if (!googleServiceAccount) problems.push('GOOGLE_SERVICE_ACCOUNT_JSON não é o arquivo JSON de uma conta de serviço do Google (cole o conteúdo inteiro do arquivo baixado)');
  }
  const fcmProjectId = env.FCM_PROJECT_ID?.trim() || undefined;
  if (fcmProjectId !== undefined && !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(fcmProjectId)) problems.push('FCM_PROJECT_ID deve ser o ID do projeto do Firebase (ex.: askout-2cdcd), como aparece em Configurações do projeto');
  const googlePlayPackage = env.GOOGLE_PLAY_PACKAGE_NAME?.trim() || 'br.com.askout';

  // Página Lojas da gestão: chave do App Store Connect e bucket dos relatórios do Play Console (opcionais).
  const ascKeyId = env.ASC_KEY_ID?.trim() ?? '';
  const ascIssuerId = env.ASC_ISSUER_ID?.trim() ?? '';
  const ascKey = env.ASC_KEY_P8?.trim() ?? '';
  const ascVendor = env.ASC_VENDOR_NUMBER?.trim() ?? '';
  const ascAppId = env.ASC_APP_ID?.trim() ?? '';
  let appStoreConnect: AppConfig['appStoreConnect'];
  if (ascKeyId !== '' || ascIssuerId !== '' || ascKey !== '') {
    if (ascKeyId === '' || ascIssuerId === '' || ascKey === '') problems.push('ASC_KEY_ID, ASC_ISSUER_ID e ASC_KEY_P8 devem ser definidas juntas');
    else if (!/^[A-Z0-9]{10}$/.test(ascKeyId)) problems.push('ASC_KEY_ID deve ter 10 letras/números (Key ID da chave de API do App Store Connect)');
    else if (!/^[0-9a-f-]{36}$/i.test(ascIssuerId)) problems.push('ASC_ISSUER_ID deve ser o Issuer ID (UUID) mostrado em App Store Connect › Usuários e acesso › Integrações');
    else if (!apnsKeyIsValid(ascKey)) problems.push('ASC_KEY_P8 não é uma chave .p8 válida (cole o conteúdo inteiro do arquivo, com BEGIN/END PRIVATE KEY)');
    else if (ascVendor !== '' && !/^\d{5,12}$/.test(ascVendor)) problems.push('ASC_VENDOR_NUMBER deve ter só números (Pagamentos e relatórios financeiros, no App Store Connect)');
    else if (ascAppId !== '' && !/^\d{6,12}$/.test(ascAppId)) problems.push('ASC_APP_ID deve ter só números (Apple ID do app, em Informações do app)');
    else appStoreConnect = { keyId: ascKeyId, issuerId: ascIssuerId, privateKey: ascKey, ...(ascVendor ? { vendorNumber: ascVendor } : {}), ...(ascAppId ? { appId: ascAppId } : {}) };
  }
  const bucketRaw = (env.GOOGLE_PLAY_REPORTS_BUCKET?.trim() ?? '').replace(/^gs:\/\//, '').replace(/\/.*$/, '');
  let googlePlayReportsBucket: string | undefined;
  if (bucketRaw !== '') {
    if (!/^pubsite_prod_[a-z0-9_]+$/i.test(bucketRaw)) problems.push('GOOGLE_PLAY_REPORTS_BUCKET deve ser o bucket do Play Console (ex.: pubsite_prod_rev_01234567890123456789 ou gs://pubsite_prod_…)');
    else googlePlayReportsBucket = bucketRaw;
  }

  const enabledRaw = env.PAYMENTS_ENABLED?.trim().toLowerCase() ?? '';
  let paymentsEnabled = false;
  if (enabledRaw === 'true' || enabledRaw === '1') paymentsEnabled = true;
  else if (enabledRaw !== '' && enabledRaw !== 'false' && enabledRaw !== '0') problems.push('PAYMENTS_ENABLED deve ser true ou false');

  const paymentRaw = env.PAYMENT_PROVIDER?.trim() ?? '';
  let paymentProvider: AppConfig['paymentProvider'];
  let stripe: AppConfig['stripe'];
  if (paymentRaw === 'sandbox') {
    if (nodeEnv === 'production') problems.push('PAYMENT_PROVIDER=sandbox é só de teste e é recusado em produção (não cobra de verdade)');
    else paymentProvider = 'sandbox';
  } else if (paymentRaw === 'stripe') {
    const secretKey = env.STRIPE_SECRET_KEY?.trim() ?? '';
    const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim() ?? '';
    const webBaseUrl = env.PUBLIC_WEB_URL?.trim() ?? '';
    const before = problems.length;
    if (!/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(secretKey)) problems.push('STRIPE_SECRET_KEY deve ser a chave secreta da Stripe (sk_test_… ou sk_live_…)');
    else if (nodeEnv === 'production' && !secretKey.includes('_live_')) problems.push('Em produção a Stripe exige a chave real (sk_live_…); chave de teste é recusada');
    if (!/^whsec_[A-Za-z0-9]+$/.test(webhookSecret)) problems.push('STRIPE_WEBHOOK_SECRET deve ser o segredo do webhook da Stripe (whsec_…)');
    if (!/^https?:\/\/[^\s/]+$/.test(webBaseUrl)) problems.push('PUBLIC_WEB_URL deve ser o endereço do site, sem barra no fim (ex.: https://askout.com.br)');
    else if (nodeEnv === 'production' && !webBaseUrl.startsWith('https://')) problems.push('Em produção PUBLIC_WEB_URL precisa ser https');
    if (problems.length === before) {
      paymentProvider = 'stripe';
      stripe = { secretKey, webhookSecret, webBaseUrl };
    }
  } else if (paymentRaw !== '') {
    problems.push('PAYMENT_PROVIDER deve ser "sandbox" ou "stripe"');
  } else if (nodeEnv !== 'production') {
    // Em desenvolvimento o teste sem dinheiro já vem ligado, para o fluxo funcionar sem configurar nada.
    paymentProvider = 'sandbox';
  }

  // Google Agenda: o mesmo cliente web do login, com a chave secreta (só o servidor usa) e o endereço de retorno cadastrado no Google.
  let googleCalendar: AppConfig['googleCalendar'];
  const gcSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  const gcClient = env.GOOGLE_CLIENT_ID?.trim() ?? '';
  if (gcSecret !== '' && gcClient !== '') {
    const redirectUri = env.GOOGLE_CALENDAR_REDIRECT_URI?.trim() || 'https://api.askout.com.br/calendar/google/callback';
    const webBaseUrl = (env.PUBLIC_WEB_URL?.trim() || 'https://askout.com.br').replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s]+\/calendar\/google\/callback$/.test(redirectUri)) problems.push('GOOGLE_CALENDAR_REDIRECT_URI deve terminar em /calendar/google/callback (ex.: https://api.askout.com.br/calendar/google/callback)');
    else googleCalendar = { clientId: gcClient, clientSecret: gcSecret, redirectUri, webBaseUrl };
  }

  // Outlook: app registrado no Microsoft Entra (portal.azure.com > Registros de aplicativo), contas pessoais e de trabalho.
  let microsoftCalendar: AppConfig['microsoftCalendar'];
  const msClient = env.MICROSOFT_CLIENT_ID?.trim() ?? '';
  const msSecret = env.MICROSOFT_CLIENT_SECRET?.trim() ?? '';
  if (msClient !== '' && msSecret !== '') {
    const redirectUri = env.MICROSOFT_CALENDAR_REDIRECT_URI?.trim() || 'https://api.askout.com.br/calendar/microsoft/callback';
    if (!/^https?:\/\/[^\s]+\/calendar\/microsoft\/callback$/.test(redirectUri)) problems.push('MICROSOFT_CALENDAR_REDIRECT_URI deve terminar em /calendar/microsoft/callback');
    else microsoftCalendar = { clientId: msClient, clientSecret: msSecret, redirectUri };
  }

  // Redes sociais da marca: Instagram (app da Meta com "Instagram API with Instagram Login", ou com login unificado quando há INSTAGRAM_CONFIG_ID) e LinkedIn (app no LinkedIn Developers).
  const publicApiBase = (env.PUBLIC_API_URL?.trim() || 'https://api.askout.com.br').replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+$/.test(publicApiBase)) problems.push('PUBLIC_API_URL deve ser o endereço público da API, sem barra no fim (ex.: https://api.askout.com.br)');
  const blogSiteUrl = (env.BLOG_SITE_URL?.trim() || 'https://askout-site.onrender.com').replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+$/.test(blogSiteUrl)) problems.push('BLOG_SITE_URL deve ser o endereço do site, sem barra no fim (ex.: https://askout-site.onrender.com)');
  const geminiKey = env.GEMINI_API_KEY?.trim() || '';
  const deployHook = env.BLOG_SITE_DEPLOY_HOOK?.trim() || '';
  if (deployHook !== '' && !/^https:\/\/\S+$/.test(deployHook)) problems.push('BLOG_SITE_DEPLOY_HOOK deve ser o endereço https do Deploy Hook do site no Render');
  const blog: AppConfig['blog'] = {
    siteUrl: blogSiteUrl,
    gemini: geminiKey ? { apiKey: geminiKey, model: env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash' } : undefined,
    deployHookUrl: deployHook || undefined,
    indexNowKey: env.INDEXNOW_KEY?.trim() || '0e49ad17e1484194af157d94891730e6',
  };
  let instagram: AppConfig['social']['instagram'];
  const igId = env.INSTAGRAM_APP_ID?.trim() ?? '';
  const igSecret = env.INSTAGRAM_APP_SECRET?.trim() ?? '';
  const igConfigId = env.INSTAGRAM_CONFIG_ID?.trim() ?? '';
  if (igId !== '' && igSecret !== '') instagram = { appId: igId, appSecret: igSecret, redirectUri: `${publicApiBase}/social/instagram/callback`, ...(igConfigId ? { configId: igConfigId } : {}) };
  else if (igId !== '' || igSecret !== '') problems.push('Para o Instagram, defina INSTAGRAM_APP_ID e INSTAGRAM_APP_SECRET juntos');
  else if (igConfigId !== '') problems.push('INSTAGRAM_CONFIG_ID precisa de INSTAGRAM_APP_ID e INSTAGRAM_APP_SECRET');
  let linkedin: AppConfig['social']['linkedin'];
  const liId = env.LINKEDIN_CLIENT_ID?.trim() ?? '';
  const liSecret = env.LINKEDIN_CLIENT_SECRET?.trim() ?? '';
  if (liId !== '' && liSecret !== '') {
    const postAsRaw = env.LINKEDIN_POST_AS?.trim().toLowerCase() || 'organization';
    const apiVersion = env.LINKEDIN_API_VERSION?.trim() || '202611';
    const organizationId = env.LINKEDIN_ORGANIZATION_ID?.trim() || undefined;
    if (postAsRaw !== 'organization' && postAsRaw !== 'person') problems.push('LINKEDIN_POST_AS deve ser "organization" (Página) ou "person" (perfil)');
    else if (!/^\d{6}$/.test(apiVersion)) problems.push('LINKEDIN_API_VERSION deve ser AAAAMM (ex.: 202611)');
    else if (organizationId !== undefined && !/^\d+$/.test(organizationId)) problems.push('LINKEDIN_ORGANIZATION_ID deve ser o número da Página (o que aparece em linkedin.com/company/<número>/admin)');
    else linkedin = { clientId: liId, clientSecret: liSecret, redirectUri: `${publicApiBase}/social/linkedin/callback`, postAs: postAsRaw, apiVersion, ...(organizationId ? { organizationId } : {}) };
  } else if (liId !== '' || liSecret !== '') problems.push('Para o LinkedIn, defina LINKEDIN_CLIENT_ID e LINKEDIN_CLIENT_SECRET juntos');

  // Sem esta variável valem os pacotes com desconto progressivo (ver BOOST_DEFAULT_PACKAGE_PRICES_CENTS).
  const priceRaw = env.BOOST_PRICE_PER_DAY_CENTS?.trim() ?? '';
  const boostPricePerDayCents = priceRaw === '' ? undefined : Number(priceRaw);
  if (boostPricePerDayCents !== undefined && (!Number.isInteger(boostPricePerDayCents) || boostPricePerDayCents < 100 || boostPricePerDayCents > 1_000_000)) {
    problems.push('BOOST_PRICE_PER_DAY_CENTS deve ser um inteiro de 100 a 1000000 (centavos)');
  }

  // Sem provedor na web ainda dá para vender pelas lojas (App Store com APPLE_APP_ID, Google Play com a conta de serviço):
  // a compra pela web só responde "ainda não disponível". Sem loja e sem provedor, ligar seria prometer uma cobrança impossível.
  const storeConfigured = Boolean(env.APPLE_APP_ID?.trim()) || googleServiceAccount !== undefined;
  if (paymentsEnabled && paymentProvider === undefined && !storeConfigured) {
    problems.push('PAYMENTS_ENABLED=true exige um jeito de cobrar: defina PAYMENT_PROVIDER (e, para a Stripe, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET e PUBLIC_WEB_URL) ou configure a compra pelas lojas (APPLE_APP_ID ou GOOGLE_SERVICE_ACCOUNT_JSON)');
  }

  const storePriceRaw = env.BOOST_STORE_PRICE_PER_DAY_CENTS?.trim() ?? '';
  const boostStorePricePerDayCents = storePriceRaw === '' ? undefined : Number(storePriceRaw);
  if (boostStorePricePerDayCents !== undefined && (!Number.isInteger(boostStorePricePerDayCents) || boostStorePricePerDayCents < 100 || boostStorePricePerDayCents > 1_000_000)) {
    problems.push('BOOST_STORE_PRICE_PER_DAY_CENTS deve ser um inteiro de 100 a 1000000 (centavos)');
  }

  if (problems.length > 0) {
    throw new Error(`Configuração inválida:\n - ${problems.join('\n - ')}`);
  }

  return { nodeEnv, port, databaseUrl, jwtSecret, codeSecret, tokenTtlSeconds, corsOrigins, rateLimitEnabled, trustProxyHops, emailTransport, resend, moderationEmail: env.MODERATION_EMAIL?.trim() || 'suporte@askout.com.br', osmContact: env.OSM_CONTACT?.trim() || undefined, googlePlacesKey: env.GOOGLE_PLACES_API_KEY?.trim() || undefined, pageSpeedKey: env.PAGESPEED_API_KEY?.trim() || env.GOOGLE_PLACES_API_KEY?.trim() || undefined, giphyApiKey: env.GIPHY_API_KEY?.trim() || undefined, pexelsApiKey: env.PEXELS_API_KEY?.trim() || undefined, weatherKit, openMeteo, metNorway, smsTransport, twilio, googleDailyLimit, googleClientId: env.GOOGLE_CLIENT_ID?.trim() || undefined, googleIosClientId: env.GOOGLE_IOS_CLIENT_ID?.trim() || undefined, googleCalendar, microsoftCalendar, webBaseUrl: (env.PUBLIC_WEB_URL?.trim() || 'https://askout.com.br').replace(/\/+$/, ''), social: { publicApiBase, instagram, linkedin }, blog, appleClientId: env.APPLE_CLIENT_ID?.trim() || undefined, appleAppId: env.APPLE_APP_ID?.trim() || undefined, appReleaseSecret: env.APP_RELEASE_SECRET?.trim() || undefined, vapid, apns, googleServiceAccount, fcmProjectId, googlePlayPackage, appStoreConnect, googlePlayReportsBucket, paymentProvider, stripe, paymentsEnabled, ...(boostPricePerDayCents === undefined ? {} : { boostPricePerDayCents }), ...(boostStorePricePerDayCents === undefined ? {} : { boostStorePricePerDayCents }) };
}
