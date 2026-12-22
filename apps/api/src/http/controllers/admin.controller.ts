import { Body, Controller, Delete, Get, Header, HttpCode, Inject, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { CurrentActor, Public } from '../decorators.ts';
import { asBody } from '../support/parse.ts';
import { CORE } from '../tokens.ts';

/** Gestão do aplicativo. Todas as rotas exigem conta ADMIN (o serviço confere); o login é separado do app. */
@Controller('admin')
export class AdminController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.login({ identifier: b.identifier, password: b.password });
  }

  @Public()
  @Post('social')
  @HttpCode(200)
  social(@Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.socialLogin({ provider: b.provider, idToken: b.idToken });
  }

  @Public()
  @Post('mfa/verify')
  @HttpCode(200)
  mfaVerify(@Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.verifyMfaLogin({ mfaToken: b.mfaToken, code: b.code });
  }

  /** `{currentPassword, newPassword}`: troca a senha de quem está logado. Devolve `{token}` novo para este aparelho. */
  @Post('password')
  @HttpCode(200)
  changePassword(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.changeOwnPassword(actor, { currentPassword: b.currentPassword, newPassword: b.newPassword });
  }

  @Get('stats')
  stats(@CurrentActor() actor: Actor) {
    return this.core.admin.stats(actor);
  }

  /** Estado da chave geral do pagamento do impulsionamento. */
  @Get('payments')
  payments(@CurrentActor() actor: Actor) {
    return this.core.admin.payments(actor);
  }

  /** `{enabled: boolean, note?}`: liga ou desliga na hora (ligar exige provedor configurado). */
  @Put('payments')
  setPayments(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.setPayments(actor, b.enabled, b.note);
  }

  /** `{days: number[], note?}`: quais pacotes de dias do impulsionamento ficam à venda. */
  @Put('payments/packages')
  setBoostDays(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.setBoostDays(actor, b.days, b.note);
  }

  /** Versão mais recente e mínima do app, por loja (aviso de atualização ao abrir). */
  @Get('app-version')
  appVersion(@CurrentActor() actor: Actor) {
    return this.core.admin.appVersion(actor);
  }

  /** `{ios: {latest, minimum}, android: {latest, minimum}}`; vazio ou null desliga. */
  @Put('app-version')
  setAppVersion(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.setAppVersion(actor, { ios: b.ios, android: b.android });
  }

  /** Configurações de evento cadastradas e os ícones disponíveis. */
  @Get('event-extras')
  eventExtras(@CurrentActor() actor: Actor) {
    return this.core.admin.eventExtras(actor);
  }

  /** `{icon, label, type: 'YES_NO' | 'TEXT'}` */
  @Post('event-extras')
  createEventExtra(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.createEventExtra(actor, { icon: b.icon, label: b.label, type: b.type });
  }

  @Put('event-extras/:id')
  updateEventExtra(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.updateEventExtra(actor, id, { icon: b.icon, label: b.label, type: b.type });
  }

  /** `{direction: 'up' | 'down'}`: muda a ordem em que aparecem no app. */
  @Post('event-extras/:id/move')
  @HttpCode(200)
  moveEventExtra(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.moveEventExtra(actor, id, asBody(body).direction);
  }

  @Delete('event-extras/:id')
  deleteEventExtra(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.deleteEventExtra(actor, id);
  }

  /** Tipos de evento cadastrados (a ordem é a das telas do app) e os ícones disponíveis. */
  @Get('event-types')
  eventTypes(@CurrentActor() actor: Actor) {
    return this.core.admin.eventTypes(actor);
  }

  /** `{label, icon, active?: boolean}` */
  @Post('event-types')
  createEventType(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.createEventType(actor, { label: b.label, icon: b.icon, active: b.active });
  }

  @Put('event-types/:id')
  updateEventType(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.updateEventType(actor, id, { label: b.label, icon: b.icon, active: b.active });
  }

  /** `{direction: 'up' | 'down'}` */
  @Post('event-types/:id/move')
  @HttpCode(200)
  moveEventType(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.moveEventType(actor, id, asBody(body).direction);
  }

  /** Gostos de rolê cadastrados (a ordem é a das telas do app). */
  @Get('tastes')
  tastes(@CurrentActor() actor: Actor) {
    return this.core.admin.tastes(actor);
  }

  /** `{label, hint, keywords: string[] | string, kinds: EventKind[]}` */
  @Post('tastes')
  createTaste(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.createTaste(actor, { icon: b.icon, label: b.label, hint: b.hint, keywords: b.keywords, kinds: b.kinds });
  }

  @Put('tastes/:id')
  updateTaste(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.updateTaste(actor, id, { icon: b.icon, label: b.label, hint: b.hint, keywords: b.keywords, kinds: b.kinds });
  }

  /** `{direction: 'up' | 'down'}` */
  @Post('tastes/:id/move')
  @HttpCode(200)
  moveTaste(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.moveTaste(actor, id, asBody(body).direction);
  }

  @Delete('tastes/:id')
  deleteTaste(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.deleteTaste(actor, id);
  }

  /** Filtro de palavras: cada uma bloqueia a publicação (`BLOCK`) ou só avisa a equipe (`ALERT`). */
  @Get('alert-words')
  alertWords(@CurrentActor() actor: Actor) {
    return this.core.admin.alertWords(actor);
  }

  /** `{term, mode: 'BLOCK' | 'ALERT'}` */
  @Post('alert-words')
  createAlertWord(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.createAlertWord(actor, { term: b.term, mode: b.mode });
  }

  @Put('alert-words/:id')
  updateAlertWord(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.updateAlertWord(actor, id, { term: b.term, mode: b.mode });
  }

  @Delete('alert-words/:id')
  deleteAlertWord(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.deleteAlertWord(actor, id);
  }

  /** Posts e comentários que caíram no filtro. `?status=open|reviewed|all` */
  @Get('content-alerts')
  contentAlerts(@CurrentActor() actor: Actor, @Query() q: { status?: unknown; limit?: unknown; offset?: unknown }) {
    return this.core.admin.contentAlerts(actor, q);
  }

  /** `{reviewed: boolean}` */
  @Post('content-alerts/:id/review')
  @HttpCode(200)
  reviewContentAlert(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.reviewContentAlert(actor, id, asBody(body).reviewed);
  }

  /** Quem mais trouxe gente pelo convite (`?limit=`, até 50). */
  /** Agendador de notificações: as últimas (agendadas, enviadas, canceladas). */
  @Get('pushes')
  pushes(@CurrentActor() actor: Actor) {
    return this.core.adminPushes.list(actor);
  }

  /**
   * `{title, body, url, audience: 'ALL'|'USERS'|'AREA', userIds?, areas?, platforms: ['IOS','ANDROID'], sendAt?}` (sem `sendAt`: já).
   * `areas`: `{kind: 'CITY'|'STATE', code}` ou `{kind: 'RADIUS', lat, lng, radiusKm, label?}`.
   */
  @Post('pushes')
  schedulePush(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.adminPushes.schedule(actor, { title: b.title, body: b.body, url: b.url, audience: b.audience, userIds: b.userIds, areas: b.areas, platforms: b.platforms, inactive: b.inactive, sendAt: b.sendAt });
  }

  /** Municípios e estados pelo nome (`?q=`), para a notificação por localização. */
  @Get('pushes/areas')
  pushAreas(@CurrentActor() actor: Actor, @Query('q') q: unknown) {
    return this.core.adminPushes.areaSearch(actor, q);
  }

  /** Prévia: para quem vai (mesmo público do envio), sem mandar nada. */
  @Post('pushes/preview')
  @HttpCode(200)
  previewPush(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.adminPushes.preview(actor, { audience: b.audience, userIds: b.userIds, areas: b.areas, platforms: b.platforms, inactive: b.inactive });
  }

  /** Detalhe com a entrega: quem recebeu e em qual aparelho. */
  @Get('pushes/:id')
  pushDetail(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.adminPushes.detail(actor, id);
  }

  @Post('pushes/:id/cancel')
  @HttpCode(200)
  cancelPush(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.adminPushes.cancel(actor, id);
  }

  /** "Quem topa hoje?": configuração, horários de pico das últimas semanas e os últimos envios com quem ligou o NOW depois. */
  @Get('now-nudge')
  nowNudge(@CurrentActor() actor: Actor) {
    return this.core.nowNudge.view(actor);
  }

  /** `{enabled, title, body, slots: [{day: 0-6 (domingo = 0), hour: 0-23}], platforms: ['IOS','ANDROID']}`, horário de Brasília. */
  @Put('now-nudge')
  saveNowNudge(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.nowNudge.save(actor, { enabled: b.enabled, title: b.title, body: b.body, slots: b.slots, platforms: b.platforms });
  }

  /**
   * Notificações automáticas (as que o sistema manda sozinho): para quem, situação do envio e aparelhos.
   * `?q=` (texto ou @usuário), `userId`, `type`, `status` (SENT, PARTIAL, FAILED, NO_DEVICE, MUTED), `from`/`to` (AAAA-MM-DD).
   */
  @Get('auto-pushes')
  autoPushes(@CurrentActor() actor: Actor, @Query() q: { limit?: unknown; offset?: unknown; q?: unknown; userId?: unknown; type?: unknown; status?: unknown; from?: unknown; to?: unknown }) {
    return this.core.autoPushes.list(actor, q);
  }

  @Get('referrals/top')
  topInviters(@CurrentActor() actor: Actor, @Query() q: { limit?: unknown }) {
    const n = Number(q.limit);
    return this.core.referrals.adminTop(actor, Number.isFinite(n) && q.limit !== undefined ? n : undefined);
  }

  @Get('reco-experiment')
  recoExperiment(@CurrentActor() actor: Actor) {
    return this.core.admin.recoExperimentState(actor);
  }

  @Put('reco-experiment')
  setRecoExperiment(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.setRecoExperiment(actor, b.enabled, b.controlPercent, b.note);
  }

  @Get('retention')
  retention(@CurrentActor() actor: Actor, @Query() q: { days?: unknown }) {
    return this.core.admin.retention(actor, q);
  }

  @Get('stores')
  stores(@CurrentActor() actor: Actor, @Query() q: { days?: unknown }) {
    return this.core.storeAnalytics.report(actor, q);
  }

  /** Velocidade dos sites (igual ao PageSpeed Insights): lista de sites com a última medição e o histórico. */
  @Get('site-speed')
  siteSpeed(@CurrentActor() actor: Actor) {
    return this.core.siteSpeed.report(actor);
  }

  /** `{sites: [{id?, name, url}]}`: troca a lista de sites medidos. */
  @Put('site-speed/sites')
  setSiteSpeedSites(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.siteSpeed.saveSites(actor, asBody(body).sites);
  }

  /** `{strategy: 'mobile' | 'desktop'}`: mede agora (10 a 60 s) e devolve o site atualizado. */
  @Post('site-speed/:id/measure')
  @HttpCode(200)
  measureSiteSpeed(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.siteSpeed.measure(actor, id, asBody(body).strategy);
  }

  @Get('claims')
  claims(@CurrentActor() actor: Actor, @Query() q: { status?: unknown; limit?: unknown }) {
    return this.core.admin.listClaims(actor, q);
  }

  @Get('claims/:id/document')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Disposition', 'inline')
  async claimDocument(@CurrentActor() actor: Actor, @Param('id') id: string) {
    const doc = await this.core.admin.claimDocument(actor, id);
    if (!doc) throw new NotFoundException();
    return new StreamableFile(doc.data, { type: doc.mime });
  }

  /** `{decision: 'APPROVED'|'REJECTED', note?}` */
  @Post('claims/:id/review')
  @HttpCode(200)
  review(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.reviewClaim(actor, id, b.decision, b.note);
  }

  @Get('users')
  users(@CurrentActor() actor: Actor, @Query() q: { q?: unknown; status?: unknown; limit?: unknown; offset?: unknown; sort?: unknown; dir?: unknown }) {
    return this.core.admin.searchUsers(actor, q);
  }

  /** `{status: 'ACTIVE'|'SUSPENDED', note?}` (motivo obrigatório ao suspender) */
  @Put('users/:id/status')
  setStatus(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.setUserStatus(actor, id, b.status, b.note);
  }

  /** `{birthDate: 'AAAA-MM-DD', note}`: corrige a data de nascimento (motivo obrigatório). */
  @Put('users/:id/birth-date')
  setBirthDate(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.setUserBirthDate(actor, id, b.birthDate, b.note);
  }

  /** `{inviter: '@usuário', note}`: registra quem convidou a pessoa, quando o convite se perdeu (motivo obrigatório). */
  @Post('users/:id/inviter')
  @HttpCode(200)
  linkInviter(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.linkInviter(actor, id, b.inviter, b.note);
  }

  /** `{note}`: desliga a verificação em duas etapas da conta (motivo obrigatório, exceto na própria). Apaga segredo e códigos de recuperação. */
  @Post('users/:id/mfa/disable')
  @HttpCode(200)
  disableUserMfa(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.disableUserMfa(actor, id, asBody(body).note);
  }

  /** Uma pessoa inteira: cadastro, configurações, vínculos (amigos, seguidores, eventos, posts, locais) e contagens. */
  @Get('users/:id')
  user(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.userDetail(actor, id);
  }

  /** `{displayName?, username?, bio?, note}`: corrige o perfil (motivo obrigatório, fica na auditoria). */
  @Put('users/:id/profile')
  editUser(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.editUser(actor, id, { displayName: b.displayName, username: b.username, bio: b.bio, note: b.note });
  }

  /** O @ está livre para esta pessoa? (o formulário de editar confere antes de salvar) */
  @Get('users/:id/username-available')
  usernameAvailable(@CurrentActor() actor: Actor, @Param('id') id: string, @Query('username') username: unknown) {
    return this.core.admin.usernameAvailableFor(actor, id, username);
  }

  /** Números da pessoa para a gestão (uso, vínculos, NOW, denúncias, bloqueios, compras), sem conteúdo de mensagens. */
  @Get('users/:id/stats')
  userStats(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.userStats(actor, id);
  }

  /** Perfil de gosto da pessoa (tipo de local, gênero musical e locais), do que ela declarou, pesquisa e frequenta. */
  @Get('users/:id/taste-profile')
  @Header('Cache-Control', 'private, no-store')
  userTasteProfile(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.userTasteProfile(actor, id);
  }

  /** Atividade da pessoa (`kind`: LIKE, COMMENT, POST, FOLLOW, EVENT; `cursor` da página anterior). */
  @Get('users/:id/activity')
  userActivity(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() q: { kind?: unknown; cursor?: unknown }) {
    return this.core.admin.userActivity(actor, id, q);
  }

  /** Proteção judicial da pessoa: retenção legal, registros de acesso guardados e cópias preservadas. */
  @Get('users/:id/judicial')
  @Header('Cache-Control', 'private, no-store')
  judicial(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.judicial.overview(actor, id);
  }

  /** `{on: boolean, reason}`: liga ou desliga a retenção legal (a pessoa não é avisada). */
  @Put('users/:id/legal-hold')
  setLegalHold(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.judicial.setLegalHold(actor, id, { on: b.on, reason: b.reason });
  }

  /**
   * `{caseNumber, court, authority?, documentRef?, legalBasis?, reason, from, to (AAAA-MM-DD), scopes[]}`: gera o pacote para
   * a ordem judicial. Devolve o .zip em base64 com o SHA-256 (que também vai para a auditoria).
   */
  @Post('users/:id/judicial-export')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async judicialExport(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const pkg = await this.core.judicial.exportPackage(actor, id, asBody(body));
    return { filename: pkg.filename, sha256: pkg.sha256, bytes: pkg.zip.length, files: pkg.files.map((f) => ({ name: f.name, sha256: f.sha256, bytes: f.data.length })), zipBase64: Buffer.from(pkg.zip).toString('base64') };
  }

  /** Contas apagadas pela própria pessoa que ficaram guardadas pela retenção legal. */
  @Get('judicial/preserved')
  @Header('Cache-Control', 'private, no-store')
  preservedAccounts(@CurrentActor() actor: Actor) {
    return this.core.judicial.preservedAccounts(actor);
  }

  /** Lista de locais. Filtros: `owner`, `events`, `sample` (yes/no), `category` (`-` = sem tipo), `source` (GOOGLE/OSM/MANUAL), `claim=pending`, `kind` (ORGANIZATION/USER_CREATED). */
  @Get('venues')
  venues(@CurrentActor() actor: Actor, @Query() q: { q?: unknown; limit?: unknown; offset?: unknown; sort?: unknown; dir?: unknown; owner?: unknown; category?: unknown; source?: unknown; events?: unknown; claim?: unknown; sample?: unknown; kind?: unknown }) {
    return this.core.admin.searchVenues(actor, q);
  }

  /** Tipos em uso nos locais, para o filtro da lista. */
  @Get('venues/categories')
  venueCategories(@CurrentActor() actor: Actor) {
    return this.core.admin.venueCategories(actor);
  }

  /** Cadastra um local (mesmos campos da edição; sem `lat`/`lng`, a posição sai do endereço). */
  @Post('venues')
  createVenue(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.admin.createVenue(actor, asBody(body));
  }

  /** Posição de um endereço (busca gratuita primeiro; Google só se ela não achar). */
  @Post('venues/geocode')
  @HttpCode(200)
  geocodeVenue(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.admin.geocodeAddress(actor, asBody(body).address);
  }

  /** Sugestões do Google para cadastrar um local (`{text, sessionToken}`; Autocomplete, grátis na sessão). */
  @Post('venues/google/suggest')
  @HttpCode(200)
  googleSuggest(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.googleSuggest(actor, { text: b.text, sessionToken: b.sessionToken });
  }

  /** Endereço, posição e tipo do lugar escolhido no Google (`{placeId, name?, sessionToken}`; só campos Essentials). */
  @Post('venues/google/place')
  @HttpCode(200)
  googlePlace(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.googlePlace(actor, { placeId: b.placeId, name: b.name, sessionToken: b.sessionToken });
  }

  /** Importa locais de planilha (`{rows, dryRun, fileName?, note?}`): `dryRun` devolve só a prévia linha a linha. */
  @Post('venues/import')
  @HttpCode(200)
  importVenues(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.importVenues(actor, { rows: b.rows, dryRun: b.dryRun, fileName: b.fileName, note: b.note });
  }

  /** Detalhe do evento de local: cadastro, local, responsável e quem confirmou presença. */
  @Get('place-events/:id')
  placeEvent(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.eventDetail(actor, id);
  }

  /** Detalhe do local: cadastro, origem, responsável, seguidores e eventos. */
  @Get('venues/:id')
  venue(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.venueDetail(actor, id);
  }

  /** Corrige o cadastro do local (`{name?, address?, category?, description?, imageUrl?, logoUrl?, lat?, lng?, isSample?, feedPolicy?, note}`; motivo obrigatório). */
  @Put('venues/:id')
  editVenue(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.editVenue(actor, id, asBody(body));
  }

  /** Corrige o evento de local (mesmos campos de quem administra, mais `isSample` e `feedPolicy`; `note` obrigatório). */
  @Put('place-events/:id')
  editPlaceEvent(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.editPlaceEvent(actor, id, asBody(body));
  }

  /** Um post inteiro: texto, lugar, dados de evento, fotos, marcações, contagens e comentários. */
  @Get('posts/:id')
  post(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.postDetail(actor, id);
  }

  /** Une o local `:id` ao local `intoId` (`{intoId, note}`): move os eventos, leva horários e capa e apaga o `:id`. */
  @Post('venues/:id/merge')
  @HttpCode(200)
  mergeVenues(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.mergeVenues(actor, { fromId: id, intoId: b.intoId, note: b.note });
  }

  /** Apaga o local `:id` (`{note}`) se não tiver responsável, seguidores, atividade nem eventos. */
  @Delete('venues/:id')
  deleteVenue(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.deleteVenue(actor, id, asBody(body).note);
  }

  @Delete('venues/:id/owner')
  removeOwner(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.removeVenueOwner(actor, id, asBody(body).note);
  }

  @Get('place-events')
  placeEvents(@CurrentActor() actor: Actor, @Query() q: { q?: unknown; source?: unknown; limit?: unknown; offset?: unknown; sort?: unknown; dir?: unknown }) {
    return this.core.admin.searchPlaceEvents(actor, q);
  }

  @Delete('place-events/:id')
  deletePlaceEvent(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.deletePlaceEvent(actor, id, asBody(body).note);
  }

  @Get('posts')
  posts(@CurrentActor() actor: Actor, @Query() q: { q?: unknown; events?: unknown; limit?: unknown; offset?: unknown; sort?: unknown; dir?: unknown }) {
    return this.core.admin.searchPosts(actor, q);
  }

  @Delete('posts/:id')
  deletePost(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.deletePost(actor, id, asBody(body).note);
  }

  /** Apaga um comentário de post (ex.: denunciado). `{note}` obrigatório. */
  @Delete('comments/:id')
  deleteComment(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.deletePostComment(actor, id, asBody(body).note);
  }

  @Get('reports/posts')
  postReports(@CurrentActor() actor: Actor, @Query() q: { status?: unknown; limit?: unknown; offset?: unknown }) {
    return this.core.admin.postReports(actor, q);
  }

  @Get('reports/stories')
  storyReports(@CurrentActor() actor: Actor, @Query() q: { status?: unknown; limit?: unknown; offset?: unknown }) {
    return this.core.admin.storyReports(actor, q);
  }

  @Post('reports/stories/:id/resolve')
  @HttpCode(200)
  resolveStory(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.resolveStoryReport(actor, id, b.resolution, b.note, b.reply);
  }

  @Delete('stories/:id')
  deleteStory(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.deleteStory(actor, id, asBody(body).note);
  }

  @Get('stories/:id/media')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Disposition', 'inline')
  async storyMedia(@CurrentActor() actor: Actor, @Param('id') id: string) {
    const media = await this.core.admin.storyMedia(actor, id);
    if (!media) throw new NotFoundException();
    return new StreamableFile(media.data, { type: media.mime });
  }

  @Get('reports/conversations/:id/media/:messageId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Disposition', 'inline')
  async conversationReportMedia(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('messageId') messageId: string) {
    const media = await this.core.admin.conversationReportMedia(actor, id, messageId);
    if (!media) throw new NotFoundException();
    return new StreamableFile(media.data, { type: media.mime });
  }

  @Post('reports/conversations/:id/recover-evidence')
  @HttpCode(200)
  recoverConversationReportEvidence(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.recoverConversationReportEvidence(actor, id);
  }

  /** `?ids=a,b,c`: quem decidiu cada denúncia e a resposta enviada a quem denunciou. */
  @Get('reports/decisions')
  reportDecisions(@CurrentActor() actor: Actor, @Query('ids') ids: unknown) {
    return this.core.admin.reportDecisions(actor, ids);
  }

  @Get('reports/conversations')
  conversationReports(@CurrentActor() actor: Actor, @Query() q: { status?: unknown; limit?: unknown; offset?: unknown }) {
    return this.core.admin.conversationReports(actor, q);
  }

  @Get('reports/users')
  userReports(@CurrentActor() actor: Actor, @Query() q: { status?: unknown; limit?: unknown; offset?: unknown }) {
    return this.core.admin.userReports(actor, q);
  }

  /** `{resolution: 'DISMISSED'|'ACTIONED', note?, reply?}` (`reply` vai para quem denunciou) */
  @Post('reports/users/:id/resolve')
  @HttpCode(200)
  resolveUserReport(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.resolveUserReport(actor, id, b.resolution, b.note, b.reply);
  }

  @Post('reports/posts/:id/resolve')
  @HttpCode(200)
  resolvePost(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.resolvePostReport(actor, id, b.resolution, b.note, b.reply);
  }

  @Post('reports/conversations/:id/resolve')
  @HttpCode(200)
  resolveConversation(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.resolveConversationReport(actor, id, b.resolution, b.note, b.reply);
  }

  /** Publicações de todos os feeds de evento e rolê. `?status=pending|published`, `?q=` (texto ou @autor). */
  @Get('feed/posts')
  feedPosts(@CurrentActor() actor: Actor, @Query() q: { q?: unknown; status?: unknown; limit?: unknown; offset?: unknown }) {
    return this.core.admin.feedPosts(actor, q);
  }

  @Get('feed/posts/:id/comments')
  feedComments(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.admin.feedComments(actor, id);
  }

  /** `{note}` (motivo obrigatório) */
  @Delete('feed/posts/:id')
  deleteFeedPost(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.deleteFeedPost(actor, id, asBody(body).note);
  }

  @Delete('feed/comments/:id')
  deleteFeedComment(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.admin.deleteFeedComment(actor, id, asBody(body).note);
  }

  @Get('reports/feed')
  feedReports(@CurrentActor() actor: Actor, @Query() q: { status?: unknown; limit?: unknown; offset?: unknown }) {
    return this.core.admin.feedReports(actor, q);
  }

  /** `{resolution: 'DISMISSED'|'ACTIONED', note?, reply?}` (`reply` vai para quem denunciou) */
  @Post('reports/feed/:id/resolve')
  @HttpCode(200)
  resolveFeedReport(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.admin.resolveFeedReport(actor, id, b.resolution, b.note, b.reply);
  }

  @Get('audit')
  audit(@CurrentActor() actor: Actor, @Query() q: { limit?: unknown; offset?: unknown; sort?: unknown; dir?: unknown; q?: unknown; action?: unknown; actorKind?: unknown; targetType?: unknown; actorId?: unknown; targetId?: unknown; from?: unknown; to?: unknown }) {
    return this.core.admin.audit(actor, q);
  }
}
