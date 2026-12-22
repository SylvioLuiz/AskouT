import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import { DomainError } from '../errors.ts';
import type { DiscoveryRepository, ReferralRepository, AppSettingsRepository, BoostStatsRepository, DwellRepository, RegionRepository, BoostRepository, AlbumRepository, VenueStoryRepository, OfferRepository, EventRoomRepository, FeedRepository, GuestListRepository, EventShoppingRepository, ConversationRepository, MeetupRepository, NotificationRepository, ProfileEventRepository, SchedulingRepository, PostRepository, PushSubscriptionRepository, PlaceRepository, VenueClaimRepository,
  CalendarRepository, AdminRepository, AvailabilityRepository, FlashRepository, BlockRepository, FollowRepository, PendingSignupRepository, PasswordResetRepository, UserRepository } from '../ports.ts';
import type { VenueOfferRecord, DwellRecord, PostRecord, BoostRecord, MeetupRecord, MessageRecord, PlaceEventRecord, VenueClaimRecord, VenueCalendarRecord, CalendarDraftRecord, SuggestionCard, VenueRecord, PendingSignup, Profile, User, UserStatus } from '../types.ts';
import { DELETED_BODY } from '../types.ts';

/**
 * Suíte de contrato das portas de dados. Roda contra QUALQUER implementação:
 * hoje nos repositórios em memória; na máquina com Postgres, nos repositórios Prisma.
 * Garante que o comportamento que as regras de negócio assumem vale nas duas.
 */

export interface RepoHarness {
  users: UserRepository;
  follows: FollowRepository;
  blocks: BlockRepository;
  referrals: ReferralRepository;
  pending: PendingSignupRepository;
  passwordResets: PasswordResetRepository;
  boosts: BoostRepository;
  boostStats: BoostStatsRepository;
  offers: OfferRepository;
  discovery: DiscoveryRepository;
  settings: AppSettingsRepository;
  dwell: DwellRepository;
  regions: RegionRepository;
  availability: AvailabilityRepository;
  flash: FlashRepository;
  conversations: ConversationRepository;
  places: PlaceRepository;
  claims: VenueClaimRepository;
  calendars: CalendarRepository;
  admin: AdminRepository;
  meetups: MeetupRepository;
  scheduling: SchedulingRepository;
  profileEvents: ProfileEventRepository;
  posts: PostRepository;
  eventRoom: EventRoomRepository;
  albums: AlbumRepository;
  venueStories: VenueStoryRepository;
  feed: FeedRepository;
  guestLists: GuestListRepository;
  eventShopping: EventShoppingRepository;
  notifications: NotificationRepository;
  pushSubscriptions: PushSubscriptionRepository;
  setUserStatus(userId: string, status: UserStatus): Promise<void>;
  /** Apaga todos os dados entre os testes. */
  reset(): Promise<void>;
  close(): Promise<void>;
}

const T0 = Date.parse('2026-10-13T12:00:00.000Z');
const at = (seconds: number) => new Date(T0 + seconds * 1000);

export function defineRepositoryContract(
  name: string,
  makeHarness: () => Promise<RepoHarness>,
  options: { skip?: string | false } = {},
): void {
  describe(`contrato dos repositórios: ${name}`, { skip: options.skip ?? false }, () => {
    let h: RepoHarness;

    before(async () => {
      h = await makeHarness();
    });
    beforeEach(async () => {
      await h.reset();
    });
    after(async () => {
      await h.close();
    });

    async function newUser(
      username: string,
      extra: { displayName?: string; isPrivate?: boolean; bio?: string | null } = {},
    ): Promise<string> {
      const id = randomUUID();
      const user: User = {
        id,
        email: `${username}@exemplo.com`,
        passwordHash: 'scrypt$1024$8$1$c2FsdA==$a2V5',
        status: 'ACTIVE',
        role: 'USER',
        createdAt: at(0),
      };
      const profile: Profile = {
        userId: id,
        username,
        displayName: extra.displayName ?? username,
        bio: extra.bio ?? null,
        avatarUrl: null,
        isPrivate: extra.isPrivate ?? false,
      };
      await h.users.create(user, profile);
      return id;
    }

    async function rejectsConflict(promise: Promise<unknown>, field: string): Promise<void> {
      let caught: unknown;
      try {
        await promise;
      } catch (e) {
        caught = e;
      }
      assert.ok(caught instanceof DomainError, `esperava DomainError, veio ${String(caught)}`);
      assert.equal(caught.code, 'CONFLICT');
      assert.ok(caught.details?.[field], `esperava details.${field}`);
    }

    // ---------- Usuários e perfis ----------

    describe('usuários', () => {
      it('cria e encontra por id, e-mail e username, preservando os campos', async () => {
        const id = randomUUID();
        await h.users.create(
          { id, email: 'ana@exemplo.com', passwordHash: 'hash-x', status: 'ACTIVE', role: 'VENUE_OWNER', createdAt: at(5) },
          { userId: id, username: 'ana.silva', displayName: 'Ana Silva', bio: 'oi\ntudo bem', avatarUrl: 'https://x.com/a.png', isPrivate: true },
        );

        const byId = await h.users.findById(id);
        assert.ok(byId);
        assert.equal(byId.email, 'ana@exemplo.com');
        assert.equal(byId.passwordHash, 'hash-x');
        assert.equal(byId.status, 'ACTIVE');
        assert.equal(byId.role, 'VENUE_OWNER');
        assert.equal(byId.createdAt.getTime(), at(5).getTime());

        assert.equal((await h.users.findByEmail('ana@exemplo.com'))?.id, id);

        const profile = await h.users.findProfileById(id);
        assert.deepEqual(profile, {
          userId: id,
          username: 'ana.silva',
          displayName: 'Ana Silva',
          bio: 'oi\ntudo bem',
          avatarUrl: 'https://x.com/a.png',
          isPrivate: true,
        });
        assert.deepEqual(await h.users.findProfileByUsername('ana.silva'), profile);
      });

      it('acha contas pelo SHA-256 do e-mail em minúsculas, sem suspensas', async () => {
        const hash = (e: string) => createHash('sha256').update(e.toLowerCase(), 'utf8').digest('hex');
        const a = randomUUID();
        const b = randomUUID();
        await h.users.create({ id: a, email: 'maiusc.ula@exemplo.com', passwordHash: 'x', status: 'ACTIVE', role: 'USER', createdAt: at(1) }, { userId: a, username: 'hash.a', displayName: 'A', bio: null, avatarUrl: null, isPrivate: false });
        await h.users.create({ id: b, email: 'suspenso.hash@exemplo.com', passwordHash: 'x', status: 'SUSPENDED', role: 'USER', createdAt: at(1) }, { userId: b, username: 'hash.b', displayName: 'B', bio: null, avatarUrl: null, isPrivate: false });
        assert.deepEqual(await h.users.findIdsByEmailHashes([hash('MAIUSC.ULA@exemplo.com'), hash('suspenso.hash@exemplo.com'), hash('nenhum@exemplo.com')]), [a]);
        assert.deepEqual(await h.users.findIdsByEmailHashes([]), []);
      });

      it('devolve undefined para inexistentes e para ids que não são UUID', async () => {
        assert.equal(await h.users.findById(randomUUID()), undefined);
        assert.equal(await h.users.findById('nao-e-uuid'), undefined);
        assert.equal(await h.users.findProfileById('nao-e-uuid'), undefined);
        assert.equal(await h.users.findByEmail('ninguem@exemplo.com'), undefined);
        assert.equal(await h.users.findProfileByUsername('ninguem'), undefined);
      });

      it('barra e-mail e username repetidos com CONFLICT e não deixa registro pela metade', async () => {
        await newUser('ana');

        const dupEmailId = randomUUID();
        await rejectsConflict(
          h.users.create(
            { id: dupEmailId, email: 'ana@exemplo.com', passwordHash: 'h', status: 'ACTIVE', role: 'USER', createdAt: at(0) },
            { userId: dupEmailId, username: 'outra', displayName: 'Outra', bio: null, avatarUrl: null, isPrivate: false },
          ),
          'email',
        );
        assert.equal(await h.users.findById(dupEmailId), undefined);
        assert.equal(await h.users.findProfileByUsername('outra'), undefined);

        const dupNameId = randomUUID();
        await rejectsConflict(
          h.users.create(
            { id: dupNameId, email: 'outro@exemplo.com', passwordHash: 'h', status: 'ACTIVE', role: 'USER', createdAt: at(0) },
            { userId: dupNameId, username: 'ana', displayName: 'Outra', bio: null, avatarUrl: null, isPrivate: false },
          ),
          'username',
        );
        assert.equal(await h.users.findById(dupNameId), undefined);
        assert.equal(await h.users.findByEmail('outro@exemplo.com'), undefined);
      });

      it('atualiza o perfil', async () => {
        const id = await newUser('ana');
        const current = (await h.users.findProfileById(id))!;
        await h.users.updateProfile({ ...current, displayName: 'Ana Luiza', bio: 'nova', avatarUrl: 'https://x.com/b.png', isPrivate: true });
        const after = (await h.users.findProfileById(id))!;
        assert.equal(after.displayName, 'Ana Luiza');
        assert.equal(after.bio, 'nova');
        assert.equal(after.avatarUrl, 'https://x.com/b.png');
        assert.equal(after.isPrivate, true);
        assert.equal(after.username, 'ana');

        await h.users.updateProfile({ ...after, bio: null, avatarUrl: null });
        const cleared = (await h.users.findProfileById(id))!;
        assert.equal(cleared.bio, null);
        assert.equal(cleared.avatarUrl, null);
      });

      it('findProfilesByIds mantém a ordem pedida, ignora ausentes e suspensos', async () => {
        const a = await newUser('ana');
        const b = await newUser('bia');
        const c = await newUser('caio');
        await h.setUserStatus(b, 'SUSPENDED');

        const found = await h.users.findProfilesByIds([c, randomUUID(), a, b]);
        assert.deepEqual(found.map((p) => p.username), ['caio', 'ana']);
        assert.deepEqual(await h.users.findProfilesByIds([]), []);
      });

      it('busca por prefixo de username ou trecho do nome, sem diferenciar maiúsculas', async () => {
        const eu = await newUser('eumesmo', { displayName: 'Eu Mesmo' });
        await newUser('maria', { displayName: 'Maria Souza' });
        await newUser('mariana', { displayName: 'Mariana' });
        await newUser('joao', { displayName: 'João da MARIA' });
        await newUser('pedro', { displayName: 'Pedro' });
        const suspenso = await newUser('mariano', { displayName: 'Mariano' });
        await h.setUserStatus(suspenso, 'SUSPENDED');

        const found = await h.users.searchProfiles('maria', 10, [eu]);
        assert.deepEqual(found.map((p) => p.username), ['joao', 'maria', 'mariana']);
      });

      it('busca respeita excludeIds e o limite', async () => {
        const a = await newUser('luza');
        await newUser('luzb');
        await newUser('luzc');
        assert.deepEqual((await h.users.searchProfiles('luz', 10, [a])).map((p) => p.username), ['luzb', 'luzc']);
        assert.deepEqual((await h.users.searchProfiles('luz', 2, [])).map((p) => p.username), ['luza', 'luzb']);
        assert.deepEqual(await h.users.searchProfiles('zzz', 10, []), []);
      });
    });

    // ---------- Seguimentos ----------

    describe('convites (quem trouxe quem)', () => {
      it('guarda um convite por pessoa, lista do mais novo ao mais antigo e confirma uma vez só', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const dani = await newUser('dani');
        assert.equal(await h.referrals.create({ inviteeId: bia, inviterId: ana, createdAt: at(10), qualifiedAt: null }), true);
        assert.equal(await h.referrals.create({ inviteeId: caio, inviterId: ana, createdAt: at(20), qualifiedAt: null }), true);
        // o primeiro convite vale: a mesma pessoa não troca de quem a trouxe
        assert.equal(await h.referrals.create({ inviteeId: bia, inviterId: dani, createdAt: at(30), qualifiedAt: null }), false);
        assert.deepEqual((await h.referrals.listByInviter(ana, 10)).map((r) => r.inviteeId), [caio, bia]);
        assert.deepEqual(await h.referrals.listByInviter(dani, 10), []);
        assert.equal((await h.referrals.listByInviter(ana, 1)).length, 1);

        assert.equal(await h.referrals.qualify(bia, at(100)), true);
        assert.equal(await h.referrals.qualify(bia, at(200)), false);
        assert.equal(await h.referrals.qualify(dani, at(200)), false);
        const rows = await h.referrals.listByInviter(ana, 10);
        assert.deepEqual(rows.find((r) => r.inviteeId === bia)!.qualifiedAt, at(100));
        assert.equal(rows.find((r) => r.inviteeId === caio)!.qualifiedAt, null);
      });

      it('ranking: confirmados primeiro, depois o total, e ignora convidados suspensos', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const dani = await newUser('dani');
        const edu = await newUser('edu');
        const fabi = await newUser('fabi');
        await h.referrals.create({ inviteeId: caio, inviterId: ana, createdAt: at(1), qualifiedAt: null });
        await h.referrals.create({ inviteeId: dani, inviterId: ana, createdAt: at(2), qualifiedAt: null });
        await h.referrals.create({ inviteeId: edu, inviterId: bia, createdAt: at(3), qualifiedAt: null });
        await h.referrals.create({ inviteeId: fabi, inviterId: bia, createdAt: at(4), qualifiedAt: null });
        await h.referrals.qualify(edu, at(50));
        assert.deepEqual(await h.referrals.top(10), [
          { inviterId: bia, total: 2, confirmed: 1 },
          { inviterId: ana, total: 2, confirmed: 0 },
        ]);
        await h.setUserStatus(fabi, 'SUSPENDED');
        await h.setUserStatus(edu, 'SUSPENDED');
        assert.deepEqual(await h.referrals.top(10), [{ inviterId: ana, total: 2, confirmed: 0 }]);
        assert.equal((await h.referrals.top(1)).length, 1);
      });
    });

    describe('seguimentos', () => {
      it('salva, lê e atualiza o status preservando a data de criação', async () => {
        const a = await newUser('ana');
        const b = await newUser('bia');
        await h.follows.save({ followerId: a, followeeId: b, status: 'PENDING', createdAt: at(10) });
        const first = (await h.follows.get(a, b))!;
        assert.equal(first.status, 'PENDING');
        assert.equal(first.createdAt.getTime(), at(10).getTime());

        await h.follows.save({ followerId: a, followeeId: b, status: 'ACCEPTED', createdAt: at(99) });
        const second = (await h.follows.get(a, b))!;
        assert.equal(second.status, 'ACCEPTED');
        assert.equal(second.createdAt.getTime(), at(10).getTime(), 'createdAt original preservado');

        assert.equal(await h.follows.get(b, a), undefined, 'o sentido importa');
      });

      it('delete informa se removeu; deleteBetween remove os dois sentidos', async () => {
        const a = await newUser('ana');
        const b = await newUser('bia');
        const c = await newUser('caio');
        await h.follows.save({ followerId: a, followeeId: b, status: 'ACCEPTED', createdAt: at(1) });
        await h.follows.save({ followerId: b, followeeId: a, status: 'PENDING', createdAt: at(2) });
        await h.follows.save({ followerId: c, followeeId: a, status: 'ACCEPTED', createdAt: at(3) });

        assert.equal(await h.follows.delete(a, b), true);
        assert.equal(await h.follows.delete(a, b), false);

        await h.follows.save({ followerId: a, followeeId: b, status: 'ACCEPTED', createdAt: at(4) });
        await h.follows.deleteBetween(a, b);
        assert.equal(await h.follows.get(a, b), undefined);
        assert.equal(await h.follows.get(b, a), undefined);
        assert.ok(await h.follows.get(c, a), 'terceiros intactos');
      });

      it('lista seguidores e seguindo por status, mais recentes primeiro, com paginação e contagem', async () => {
        const alvo = await newUser('alvo');
        const f1 = await newUser('fa');
        const f2 = await newUser('fb');
        const f3 = await newUser('fc');
        const pend = await newUser('fd');
        await h.follows.save({ followerId: f1, followeeId: alvo, status: 'ACCEPTED', createdAt: at(1) });
        await h.follows.save({ followerId: f2, followeeId: alvo, status: 'ACCEPTED', createdAt: at(2) });
        await h.follows.save({ followerId: f3, followeeId: alvo, status: 'ACCEPTED', createdAt: at(3) });
        await h.follows.save({ followerId: pend, followeeId: alvo, status: 'PENDING', createdAt: at(4) });
        await h.follows.save({ followerId: alvo, followeeId: f1, status: 'ACCEPTED', createdAt: at(5) });

        const all = await h.follows.list(alvo, 'followers', 'ACCEPTED', { limit: 10, offset: 0 });
        assert.deepEqual(all.map((f) => f.followerId), [f3, f2, f1]);
        const page = await h.follows.list(alvo, 'followers', 'ACCEPTED', { limit: 2, offset: 1 });
        assert.deepEqual(page.map((f) => f.followerId), [f2, f1]);
        assert.deepEqual(
          (await h.follows.list(alvo, 'followers', 'PENDING', { limit: 10, offset: 0 })).map((f) => f.followerId),
          [pend],
        );
        assert.deepEqual(
          (await h.follows.list(alvo, 'following', 'ACCEPTED', { limit: 10, offset: 0 })).map((f) => f.followeeId),
          [f1],
        );

        assert.equal(await h.follows.count(alvo, 'followers', 'ACCEPTED'), 3);
        assert.equal(await h.follows.count(alvo, 'followers', 'PENDING'), 1);
        assert.equal(await h.follows.count(alvo, 'following', 'ACCEPTED'), 1);
        assert.equal(await h.follows.count(f1, 'followers', 'ACCEPTED'), 1);
      });

      it('acceptAllPending aceita só as pendentes recebidas pelo usuário e informa quantas', async () => {
        const dona = await newUser('dona');
        const outra = await newUser('outra');
        const x = await newUser('xx1');
        const y = await newUser('yy1');
        await h.follows.save({ followerId: x, followeeId: dona, status: 'PENDING', createdAt: at(1) });
        await h.follows.save({ followerId: y, followeeId: dona, status: 'PENDING', createdAt: at(2) });
        await h.follows.save({ followerId: x, followeeId: outra, status: 'PENDING', createdAt: at(3) });

        assert.equal(await h.follows.acceptAllPending(dona), 2);
        assert.equal((await h.follows.get(x, dona))!.status, 'ACCEPTED');
        assert.equal((await h.follows.get(x, outra))!.status, 'PENDING', 'pendência de outra conta não muda');
        assert.equal(await h.follows.acceptAllPending(dona), 0);
      });

      it('listFriendIds: só seguimento mútuo aceito, sem bloqueio em nenhum sentido', async () => {
        const eu = await newUser('eumesmo');
        const amigo = await newUser('amigo');
        const sentido = await newUser('sentido'); // só eu sigo
        const pendente = await newUser('pendente'); // mútuo, mas um lado pendente
        const bloqueado = await newUser('bloqueado'); // mútuo, mas bloqueado
        const bloqueador = await newUser('bloqueador'); // mútuo, mas me bloqueou

        const mutual = async (other: string, ab: 'ACCEPTED' | 'PENDING' = 'ACCEPTED', ba: 'ACCEPTED' | 'PENDING' = 'ACCEPTED') => {
          await h.follows.save({ followerId: eu, followeeId: other, status: ab, createdAt: at(1) });
          await h.follows.save({ followerId: other, followeeId: eu, status: ba, createdAt: at(2) });
        };
        await mutual(amigo);
        await h.follows.save({ followerId: eu, followeeId: sentido, status: 'ACCEPTED', createdAt: at(1) });
        await mutual(pendente, 'ACCEPTED', 'PENDING');
        await mutual(bloqueado);
        await mutual(bloqueador);
        await h.blocks.add(eu, bloqueado, at(3));
        await h.blocks.add(bloqueador, eu, at(3));

        assert.deepEqual(await h.follows.listFriendIds(eu), [amigo]);
        assert.deepEqual(await h.follows.listFriendIds(amigo), [eu], 'vale nos dois sentidos');
        assert.deepEqual(await h.follows.listFriendIds(sentido), []);
        assert.deepEqual(await h.follows.listFriendIds(bloqueado), []);
      });

      it('listFollowingIds: quem eu sigo (aceito), inclusive sem seguir de volta, menos bloqueados', async () => {
        const eu = await newUser('eumesmo');
        const amigo = await newUser('amigo');
        const sentido = await newUser('sentido'); // só eu sigo
        const pendente = await newUser('pendente'); // pedido ainda pendente
        const bloqueado = await newUser('bloqueado');
        await h.follows.save({ followerId: eu, followeeId: amigo, status: 'ACCEPTED', createdAt: at(1) });
        await h.follows.save({ followerId: amigo, followeeId: eu, status: 'ACCEPTED', createdAt: at(1) });
        await h.follows.save({ followerId: eu, followeeId: sentido, status: 'ACCEPTED', createdAt: at(2) });
        await h.follows.save({ followerId: eu, followeeId: pendente, status: 'PENDING', createdAt: at(3) });
        await h.follows.save({ followerId: eu, followeeId: bloqueado, status: 'ACCEPTED', createdAt: at(4) });
        await h.blocks.add(eu, bloqueado, at(5));
        assert.deepEqual((await h.follows.listFollowingIds(eu)).sort(), [amigo, sentido].sort());
        assert.deepEqual(await h.follows.listFollowingIds(sentido), []);
      });
    });

    // ---------- Bloqueios ----------

    describe('bloqueios', () => {
      it('add é idempotente; exists, existsEitherWay e remove se comportam', async () => {
        const a = await newUser('ana');
        const b = await newUser('bia');
        await h.blocks.add(a, b, at(1));
        await h.blocks.add(a, b, at(2));

        assert.equal(await h.blocks.exists(a, b), true);
        assert.equal(await h.blocks.exists(b, a), false);
        assert.equal(await h.blocks.existsEitherWay(a, b), true);
        assert.equal(await h.blocks.existsEitherWay(b, a), true);

        assert.equal(await h.blocks.remove(b, a), false);
        assert.equal(await h.blocks.remove(a, b), true);
        assert.equal(await h.blocks.remove(a, b), false);
        assert.equal(await h.blocks.existsEitherWay(a, b), false);
      });

      it('listBlockedBy e listRelatedIds', async () => {
        const a = await newUser('ana');
        const b = await newUser('bia');
        const c = await newUser('caio');
        const d = await newUser('dani');
        await h.blocks.add(a, b, at(1));
        await h.blocks.add(c, a, at(2));
        await h.blocks.add(a, c, at(3)); // bloqueio nos dois sentidos com c: c aparece uma vez só
        await h.blocks.add(d, b, at(4));

        assert.deepEqual((await h.blocks.listBlockedBy(a)).sort(), [b, c].sort());
        assert.deepEqual((await h.blocks.listRelatedIds(a)).sort(), [b, c].sort());
        assert.deepEqual(await h.blocks.listBlockedBy(b), []);
        assert.deepEqual((await h.blocks.listRelatedIds(b)).sort(), [a, d].sort());
      });
    });

    // ---------- Cadastros pendentes ----------

    describe('cadastros pendentes', () => {
      const sample = (email: string, over: Partial<PendingSignup> = {}): PendingSignup => ({
        email,
        username: 'ana',
        displayName: 'Ana',
        passwordHash: 'hash-senha',
        birthDate: '1990-01-01',
        termsVersion: '2026-10-22',
        codeHash: 'hash-codigo',
        expiresAt: at(600),
        attempts: 0,
        sendCount: 1,
        lastSentAt: at(0),
        createdAt: at(0),
        ...over,
      });

      it('salva, lê, substitui por e-mail e apaga (idempotente)', async () => {
        await h.pending.save(sample('ana@exemplo.com'));
        const first = (await h.pending.find('ana@exemplo.com'))!;
        assert.deepEqual(first, sample('ana@exemplo.com'));

        await h.pending.save(sample('ana@exemplo.com', { username: 'ana.nova', sendCount: 2, codeHash: 'novo', attempts: 0 }));
        const second = (await h.pending.find('ana@exemplo.com'))!;
        assert.equal(second.username, 'ana.nova');
        assert.equal(second.sendCount, 2);
        assert.equal(second.codeHash, 'novo');

        assert.equal(await h.pending.find('outra@exemplo.com'), undefined);
        await h.pending.delete('ana@exemplo.com');
        await h.pending.delete('ana@exemplo.com');
        assert.equal(await h.pending.find('ana@exemplo.com'), undefined);
      });

      it('pedido de nova senha: salva, soma tentativas e apaga', async () => {
        const user = await newUser('reset');
        const rec = { userId: user, channel: 'EMAIL' as const, codeHash: 'h1', expiresAt: new Date(Date.UTC(2030, 0, 1)), attempts: 0, sendCount: 1, lastSentAt: new Date(Date.UTC(2029, 0, 1)) };
        assert.equal(await h.passwordResets.find(user), undefined);
        await h.passwordResets.save(rec);
        assert.deepEqual(await h.passwordResets.find(user), rec);
        assert.equal(await h.passwordResets.incrementAttempts(user), 1);
        assert.equal(await h.passwordResets.incrementAttempts(user), 2);
        await h.passwordResets.save({ ...rec, codeHash: 'h2', sendCount: 2 });
        assert.deepEqual([(await h.passwordResets.find(user))?.codeHash, (await h.passwordResets.find(user))?.attempts], ['h2', 0], 'novo envio substitui tudo, inclusive zera as tentativas');
        await h.users.updatePasswordHash(user, 'novo-hash');
        assert.equal((await h.users.findById(user))?.passwordHash, 'novo-hash');
        await h.passwordResets.delete(user);
        await h.passwordResets.delete(user);
        assert.equal(await h.passwordResets.find(user), undefined);
        assert.equal(await h.passwordResets.incrementAttempts(user), undefined);
      });

      it('permanência: grava, lista só o prazo pedido, apaga por pessoa e por data', async () => {
        const ana = await newUser('dwell_ana');
        const bia = await newUser('dwell_bia');
        const t0 = new Date(Date.UTC(2030, 0, 10, 12));
        const mk = (userId: string, n: number, over: Partial<DwellRecord> = {}): DwellRecord => ({ id: randomUUID(), userId, targetType: 'POST', targetId: `p${n}`, ms: 4000 + n, source: 'FEED', clicked: false, shared: false, createdAt: new Date(t0.getTime() + n * 1000), ...over });
        await h.dwell.addMany([mk(ana, 1), mk(ana, 2, { targetType: 'EVENT', source: 'RECO', clicked: true }), mk(ana, 3, { shared: true }), mk(bia, 4)]);
        await h.dwell.addMany([]);
        const all = await h.dwell.listByUser(ana, new Date(t0.getTime() - 1000), 10);
        assert.deepEqual(all.map((r) => r.targetId), ['p3', 'p2', 'p1'], 'mais novo primeiro');
        assert.equal(all[1]!.targetType, 'EVENT');
        assert.equal(all[1]!.source, 'RECO');
        assert.deepEqual(all.map((r) => r.clicked), [false, true, false], 'guarda o clique');
        assert.deepEqual(all.map((r) => r.shared), [true, false, false], 'guarda o compartilhamento');
        assert.deepEqual((await h.dwell.listAllSince(new Date(t0.getTime() + 1500), 10)).map((r) => r.targetId), ['p4', 'p3', 'p2'], 'todas as pessoas, mais novo primeiro');
        assert.equal((await h.dwell.listAllSince(t0, 2)).length, 2);
        assert.deepEqual((await h.dwell.listByUser(ana, new Date(t0.getTime() + 1500), 10)).map((r) => r.targetId), ['p3', 'p2'], 'respeita o prazo');
        assert.equal((await h.dwell.listByUser(ana, t0, 1)).length, 1, 'respeita o limite');
        assert.equal(await h.dwell.deleteOlderThan(ana, new Date(t0.getTime() + 2500)), 2);
        assert.deepEqual((await h.dwell.listByUser(ana, t0, 10)).map((r) => r.targetId), ['p3']);
        assert.equal(await h.dwell.deleteByUser(ana), 1);
        assert.equal((await h.dwell.listByUser(bia, t0, 10)).length, 1, 'não mexe em outra pessoa');
        assert.equal(await h.dwell.deleteByUser('nao-e-uuid'), 0);
      });

      it('engajamento: curtidas e comentários de uma pessoa, do mais novo ao mais antigo', async () => {
        const ana = await newUser('eng_ana');
        const bia = await newUser('eng_bia');
        const t0 = new Date(Date.UTC(2030, 0, 10, 12));
        const mk = (id: string): PostRecord => ({ id, authorId: bia, caption: 'x', placeName: null, placeAddress: null, eventTitle: null, eventStartsAt: null, eventEndsAt: null, eventKind: 'OTHER', archivedAt: null, editedAt: null, createdAt: t0 });
        const p1 = randomUUID();
        const p2 = randomUUID();
        await h.posts.create(mk(p1), []);
        await h.posts.create(mk(p2), []);
        await h.posts.like(p1, ana, new Date(t0.getTime() + 1000));
        await h.posts.addComment({ id: randomUUID(), postId: p2, authorId: ana, body: 'oi', createdAt: new Date(t0.getTime() + 2000) });
        await h.posts.like(p2, bia, new Date(t0.getTime() + 3000));
        const rows = await h.posts.listEngagement(ana, t0, 10);
        assert.deepEqual(rows.map((r) => [r.postId, r.kind]), [[p2, 'COMMENT'], [p1, 'LIKE']]);
        assert.deepEqual((await h.posts.listEngagement(ana, new Date(t0.getTime() + 1500), 10)).map((r) => r.postId), [p2], 'respeita o prazo');
        assert.equal((await h.posts.listEngagement(ana, t0, 1)).length, 1, 'respeita o limite');
        assert.deepEqual(await h.posts.listEngagement('nao-e-uuid', t0, 10), []);
      });

      it('equipe do local: convite, aceite, lista e remoção', async () => {
        const owner = await newUser('dona-equipe');
        const guest = await newUser('convidada-equipe');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar Equipe', address: null, category: 'bar', lat: 0, lng: 0, isSample: false, ownerId: owner };
        await h.places.createVenue(v);
        const t0 = new Date(Date.UTC(2030, 0, 10, 12));
        assert.equal(await h.places.findVenueManager(v.id, guest), undefined);
        await h.places.saveVenueManager({ venueId: v.id, userId: guest, status: 'PENDING', invitedById: owner, createdAt: t0, acceptedAt: null });
        assert.deepEqual((await h.places.listVenueManagerInvites(guest)).map((i) => [i.venue.id, i.record.status]), [[v.id, 'PENDING']]);
        assert.deepEqual(await h.places.listVenuesManagedBy(guest), [], 'convite pendente não administra');
        await h.places.saveVenueManager({ venueId: v.id, userId: guest, status: 'ACCEPTED', invitedById: owner, createdAt: t0, acceptedAt: new Date(t0.getTime() + 1000) });
        assert.deepEqual(await h.places.listVenueManagerInvites(guest), []);
        assert.deepEqual((await h.places.listVenuesManagedBy(guest)).map((x) => x.id), [v.id]);
        assert.deepEqual((await h.places.listVenueManagers(v.id)).map((m) => [m.userId, m.status]), [[guest, 'ACCEPTED']]);
        assert.equal((await h.places.findVenueManager(v.id, guest))?.acceptedAt?.getTime(), t0.getTime() + 1000);
        assert.equal(await h.places.deleteVenueManager(v.id, guest), true);
        assert.equal(await h.places.deleteVenueManager(v.id, guest), false);
        assert.deepEqual(await h.places.listVenueManagers('nao-e-uuid'), []);
      });

      it('impulsionamento: cria, confirma o pagamento uma única vez e lista só os ativos', async () => {
        const owner = await newUser('impulsiona');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar Boost', address: null, category: 'bar', lat: 0, lng: 0, isSample: false, ownerId: owner };
        await h.places.createVenue(v);
        const t0 = new Date(Date.UTC(2030, 0, 10, 12));
        const mk = (n: number, over: Partial<BoostRecord> = {}): BoostRecord => ({ id: randomUUID(), venueId: v.id, channel: 'WEB', ownerId: owner, target: 'VENUE', eventId: null, days: 3, amountCents: 4500, status: 'PENDING_PAYMENT', chargeId: `ch_${n}_${v.id}`, payCode: 'PIX', payUrl: null, createdAt: new Date(t0.getTime() + n), paidAt: null, startsAt: null, endsAt: null, audience: 'ALL', radiusM: null, matchTags: [], ...over });
        const a = mk(1);
        const b = mk(2, { target: 'EVENT', eventId: randomUUID(), audience: 'MATCH', radiusM: 5000, matchTags: ['rock', 'metal'] });
        await h.boosts.create(a);
        await h.boosts.create(b);
        assert.deepEqual((await h.boosts.listByVenue(v.id)).map((x) => x.id), [b.id, a.id], 'mais novo primeiro');
        assert.equal((await h.boosts.findByChargeId(a.chargeId!))?.id, a.id);
        const stored = await h.boosts.find(b.id);
        assert.deepEqual([stored?.audience, stored?.radiusM, stored?.matchTags], ['MATCH', 5000, ['rock', 'metal']], 'guarda o Match');
        assert.deepEqual([(await h.boosts.find(a.id))?.audience, (await h.boosts.find(a.id))?.radiusM, (await h.boosts.find(a.id))?.matchTags], ['ALL', null, []]);
        assert.equal(await h.boosts.findByChargeId('nao-existe'), undefined);
        assert.deepEqual(await h.boosts.listActive(t0), [], 'sem pagamento não aparece');
        const window = { paidAt: t0, startsAt: t0, endsAt: new Date(t0.getTime() + 3 * 86_400_000) };
        assert.equal(await h.boosts.markPaid(a.id, window), true);
        assert.equal(await h.boosts.markPaid(a.id, window), false, 'aviso repetido não paga de novo');
        const paid = await h.boosts.find(a.id);
        assert.deepEqual([paid?.status, paid?.startsAt?.getTime(), paid?.endsAt?.getTime(), paid?.payCode], ['PAID', window.startsAt.getTime(), window.endsAt.getTime(), null]);
        assert.deepEqual((await h.boosts.listActive(new Date(t0.getTime() + 86_400_000))).map((x) => x.id), [a.id]);
        assert.deepEqual(await h.boosts.listActive(new Date(t0.getTime() + 4 * 86_400_000)), [], 'depois do fim some');
        assert.equal(await h.boosts.transition(b.id, ['PAID'], 'CANCELLED'), false, 'estado de origem errado não muda');
        assert.equal(await h.boosts.transition(b.id, ['PENDING_PAYMENT'], 'CANCELLED'), true);
        assert.equal(await h.boosts.markPaid(b.id, window), false, 'cancelado não paga');
      });

      it('relatório do anúncio: conta cada chave uma vez por dia e tipo, lista por dia e apaga só as marcações velhas', async () => {
        const owner = await newUser('relatorio');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar Relatório', address: null, category: 'bar', lat: 0, lng: 0, isSample: false, ownerId: owner };
        await h.places.createVenue(v);
        const t0 = new Date(Date.UTC(2030, 0, 10, 12));
        const boost: BoostRecord = { id: randomUUID(), venueId: v.id, channel: 'WEB', ownerId: owner, target: 'VENUE', eventId: null, days: 3, amountCents: 3490, status: 'PAID', chargeId: `ch_stats_${v.id}`, payCode: null, payUrl: null, createdAt: t0, paidAt: t0, startsAt: t0, endsAt: new Date(t0.getTime() + 3 * 86_400_000), audience: 'ALL', radiusM: null, matchTags: [] };
        await h.boosts.create(boost);
        const base = { boostId: boost.id, kind: 'IMPRESSION' as const, placement: 'EXPLORE' as const };
        assert.equal(await h.boostStats.countOnce({ ...base, day: '2030-01-10', viewerKey: 'k1' }), true);
        assert.equal(await h.boostStats.countOnce({ ...base, day: '2030-01-10', viewerKey: 'k1' }), false, 'mesma chave no mesmo dia não conta de novo');
        assert.equal(await h.boostStats.countOnce({ ...base, day: '2030-01-10', placement: 'HOME', viewerKey: 'k1' }), false, 'nem em outro lugar do app');
        assert.equal(await h.boostStats.countOnce({ ...base, day: '2030-01-10', placement: 'HOME', viewerKey: 'k2' }), true);
        assert.equal(await h.boostStats.countOnce({ ...base, day: '2030-01-10', kind: 'OPEN', viewerKey: 'k1' }), true, 'outro tipo conta');
        assert.equal(await h.boostStats.countOnce({ ...base, day: '2030-01-11', viewerKey: 'k1' }), true, 'outro dia conta');
        assert.equal(await h.boostStats.wasCounted({ boostId: boost.id, day: '2030-01-10', kind: 'OPEN', viewerKey: 'k1' }), true);
        assert.equal(await h.boostStats.wasCounted({ boostId: boost.id, day: '2030-01-10', kind: 'OPEN', viewerKey: 'k2' }), false);
        assert.deepEqual(
          (await h.boostStats.listByBoost(boost.id)).map((r) => [r.day, r.placement, r.kind, r.count]),
          [['2030-01-10', 'EXPLORE', 'IMPRESSION', 1], ['2030-01-10', 'EXPLORE', 'OPEN', 1], ['2030-01-10', 'HOME', 'IMPRESSION', 1], ['2030-01-11', 'EXPLORE', 'IMPRESSION', 1]],
        );
        assert.equal(await h.boostStats.purgeSeenBefore('2030-01-11'), 3, 'apaga as marcações do dia 10');
        assert.equal(await h.boostStats.wasCounted({ boostId: boost.id, day: '2030-01-11', kind: 'IMPRESSION', viewerKey: 'k1' }), true, 'as do dia 11 ficam');
        assert.equal((await h.boostStats.listByBoost(boost.id)).length, 4, 'os contadores ficam');
        assert.deepEqual(await h.boostStats.listByBoost(randomUUID()), []);
        assert.deepEqual(await h.boostStats.listByBoost('nao-e-uuid'), []);
      });

      it('configurações: sem valor devolve nada; grava, troca e guarda quem mudou', async () => {
        const key = `teste.${randomUUID()}`;
        assert.equal(await h.settings.get(key), undefined);
        const t0 = new Date(Date.UTC(2030, 0, 10, 12));
        const admin = await newUser('config_admin');
        await h.settings.set({ key, value: 'true', updatedAt: t0, updatedBy: admin });
        const first = await h.settings.get(key);
        assert.deepEqual([first?.value, first?.updatedAt.getTime(), first?.updatedBy], ['true', t0.getTime(), admin]);
        await h.settings.set({ key, value: 'false', updatedAt: new Date(t0.getTime() + 1000), updatedBy: null });
        const second = await h.settings.get(key);
        assert.deepEqual([second?.value, second?.updatedAt.getTime(), second?.updatedBy], ['false', t0.getTime() + 1000, null], 'a segunda gravação troca a primeira');
      });

      it('impulsionamento pela loja: guarda o canal e o mesmo recibo não paga dois pedidos', async () => {
        const owner = await newUser('impulsiona_loja');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar Loja', address: null, category: 'bar', lat: 0, lng: 0, isSample: false, ownerId: owner };
        await h.places.createVenue(v);
        const t0 = new Date(Date.UTC(2030, 0, 10, 12));
        const mk = (n: number): BoostRecord => ({ id: randomUUID(), venueId: v.id, channel: 'APPLE', ownerId: owner, target: 'VENUE', eventId: null, days: 1, amountCents: 1500, status: 'PENDING_PAYMENT', chargeId: null, payCode: null, payUrl: null, createdAt: new Date(t0.getTime() + n), paidAt: null, startsAt: null, endsAt: null, audience: 'ALL', radiusM: null, matchTags: [] });
        const a = mk(1);
        const b = mk(2);
        await h.boosts.create(a);
        await h.boosts.create(b);
        assert.equal((await h.boosts.find(a.id))?.channel, 'APPLE');
        const window = { paidAt: t0, startsAt: t0, endsAt: new Date(t0.getTime() + 86_400_000) };
        const receipt = `apple:${randomUUID()}`;
        assert.equal(await h.boosts.markPaid(a.id, { ...window, chargeId: receipt }), true);
        assert.equal((await h.boosts.findByChargeId(receipt))?.id, a.id, 'a compra fica registrada como cobrança');
        assert.equal(await h.boosts.markPaid(b.id, { ...window, chargeId: receipt }), false, 'o mesmo recibo não paga outro pedido');
        assert.equal((await h.boosts.find(b.id))?.status, 'PENDING_PAYMENT', 'o outro pedido continua aguardando');
      });

      it('oferta relâmpago: uma no ar por local, contagem por dia, encerrar e janela', async () => {
        const owner = await newUser('oferta_dono');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar Oferta', address: null, category: 'bar', lat: 0, lng: 0, isSample: false, ownerId: owner };
        await h.places.createVenue(v);
        const t0 = new Date(Date.UTC(2030, 0, 10, 20));
        const H = 3_600_000;
        const mk = (n: number, over: Partial<VenueOfferRecord> = {}): VenueOfferRecord => ({ id: randomUUID(), venueId: v.id, ownerId: owner, text: `Chopp em dobro ${n}`, createdAt: new Date(t0.getTime() + n), startsAt: t0, endsAt: new Date(t0.getTime() + 2 * H), endedAt: null, ...over });
        const a = mk(1);
        await h.offers.create(a, t0);
        assert.equal((await h.offers.find(a.id))?.text, a.text);
        assert.equal((await h.offers.findActiveByVenue(v.id, t0))?.id, a.id);
        await assert.rejects(h.offers.create(mk(2), t0), (e: unknown) => e instanceof DomainError && e.code === 'CONFLICT', 'só uma no ar por local');
        assert.deepEqual((await h.offers.listActive(t0)).filter((o) => o.venueId === v.id).map((o) => o.id), [a.id]);
        assert.equal((await h.offers.listActive(new Date(t0.getTime() + 3 * H))).filter((o) => o.venueId === v.id).length, 0, 'depois do fim some');
        assert.equal(await h.offers.end(a.id, new Date(t0.getTime() + H)), true);
        assert.equal(await h.offers.end(a.id, new Date(t0.getTime() + H)), false, 'já encerrada');
        assert.equal(await h.offers.findActiveByVenue(v.id, new Date(t0.getTime() + H)), undefined);
        assert.ok((await h.offers.find(a.id))?.endedAt);
        const b = mk(3, { endsAt: new Date(t0.getTime() + 3 * H) });
        await h.offers.create(b, new Date(t0.getTime() + H));
        assert.deepEqual((await h.offers.listByVenue(v.id, 10)).map((o) => o.id), [b.id, a.id], 'mais nova primeiro');
        assert.equal((await h.offers.listByVenue(v.id, 1)).length, 1);
        assert.equal(await h.offers.countSince(v.id, t0), 2, 'as encerradas também contam');
        assert.equal(await h.offers.countSince(v.id, new Date(t0.getTime() + 2)), 1);
      });

      it('região: guarda uma por pessoa, troca, apaga e filtra pela caixa', async () => {
        const ana = await newUser('regiao_ana');
        const bia = await newUser('regiao_bia');
        const t0 = new Date(Date.UTC(2030, 0, 10, 12));
        assert.equal(await h.regions.find(ana), undefined);
        await h.regions.upsert({ userId: ana, lat: -23.55, lng: -46.63, updatedAt: t0 });
        await h.regions.upsert({ userId: bia, lat: -22.9, lng: -43.17, updatedAt: t0 });
        await h.regions.upsert({ userId: ana, lat: -23.56, lng: -46.64, updatedAt: new Date(t0.getTime() + 1000) });
        const mine = await h.regions.find(ana);
        assert.deepEqual([mine?.lat, mine?.lng, mine?.updatedAt.getTime()], [-23.56, -46.64, t0.getTime() + 1000], 'troca em vez de duplicar');
        const sp = { minLat: -24, maxLat: -23, minLng: -47, maxLng: -46 };
        assert.deepEqual((await h.regions.listInBox(sp, 10)).map((r) => r.userId), [ana], 'só quem está na caixa');
        assert.equal((await h.regions.listInBox({ minLat: -90, maxLat: 90, minLng: -180, maxLng: 180 }, 1)).length, 1, 'respeita o limite');
        assert.equal(await h.regions.delete(ana), true);
        assert.equal(await h.regions.delete(ana), false);
        assert.equal(await h.regions.delete('nao-e-uuid'), false);
        assert.equal(await h.regions.find('nao-e-uuid'), undefined);
        assert.deepEqual(await h.regions.listInBox(sp, 10), []);
        assert.ok(await h.regions.find(bia), 'não mexe em outra pessoa');
      });

      it('incrementAttempts soma 1, devolve o total e é atômico', async () => {
        assert.equal(await h.pending.incrementAttempts('ninguem@exemplo.com'), undefined);
        await h.pending.save(sample('ana@exemplo.com'));
        assert.equal(await h.pending.incrementAttempts('ana@exemplo.com'), 1);
        assert.equal(await h.pending.incrementAttempts('ana@exemplo.com'), 2);

        const results = await Promise.all(
          Array.from({ length: 10 }, () => h.pending.incrementAttempts('ana@exemplo.com')),
        );
        assert.equal((await h.pending.find('ana@exemplo.com'))!.attempts, 12, 'nenhum incremento perdido');
        assert.equal(new Set(results).size, 10, 'cada chamada recebeu um total diferente');
      });
    });
    describe('disponibilidade', () => {
      const slot = (userId: string, id: string, startMin: number, endMin: number, state: 'AVAILABLE' | 'PARTIAL' | 'UNAVAILABLE' = 'AVAILABLE') => ({
        id,
        userId,
        startsAt: at(startMin * 60),
        endsAt: at(endMin * 60),
        state,
        createdAt: at(0),
      });
      const newId = () => randomUUID();

      it('add e listForUsers: intervalo semiaberto, ordenado, só dos usuários pedidos', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const a2 = slot(ana, newId(), 120, 180);
        const a1 = slot(ana, newId(), 0, 60, 'PARTIAL');
        const b1 = slot(bia, newId(), 0, 60, 'UNAVAILABLE');
        await h.availability.add(a2);
        await h.availability.add(a1);
        await h.availability.add(b1);

        const mine = await h.availability.listForUsers([ana], at(-3600), at(10_000 * 60));
        assert.deepEqual(mine.map((s) => s.id), [a1.id, a2.id]);
        assert.deepEqual(mine[0], a1, 'devolve exatamente o que foi gravado');

        const both = await h.availability.listForUsers([ana, bia], at(0), at(30 * 60));
        assert.deepEqual(both.map((s) => s.id).sort(), [a1.id, b1.id].sort());

        // Quem só encosta na borda não entra: [start, end) é semiaberto.
        assert.equal((await h.availability.listForUsers([ana], at(60 * 60), at(120 * 60))).length, 0);
        assert.equal((await h.availability.listForUsers([ana], at(59 * 60), at(121 * 60))).length, 2);
        assert.deepEqual(await h.availability.listForUsers([], at(0), at(1e6)), []);
      });

      it('recusa horário que se sobrepõe a outro do mesmo usuário, mas aceita encostar e outros usuários', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        await h.availability.add(slot(ana, newId(), 60, 120));
        await assert.rejects(h.availability.add(slot(ana, newId(), 90, 150)), (e: unknown) => e instanceof DomainError && e.code === 'CONFLICT');
        await assert.rejects(h.availability.add(slot(ana, newId(), 30, 61)), (e: unknown) => e instanceof DomainError && e.code === 'CONFLICT');
        await assert.rejects(h.availability.add(slot(ana, newId(), 70, 80)), (e: unknown) => e instanceof DomainError && e.code === 'CONFLICT');
        await h.availability.add(slot(ana, newId(), 120, 180)); // começa onde o outro termina
        await h.availability.add(slot(ana, newId(), 0, 60)); // termina onde o outro começa
        await h.availability.add(slot(bia, newId(), 60, 120)); // outro usuário, mesmo período
        assert.equal((await h.availability.listForUsers([ana], at(0), at(1e6))).length, 3);
      });

      it('delete só remove horário do próprio usuário', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const s = slot(ana, newId(), 0, 60);
        await h.availability.add(s);
        assert.equal(await h.availability.delete(bia, s.id), false);
        assert.equal(await h.availability.delete(ana, randomUUID()), false);
        assert.equal(await h.availability.delete(ana, 'não-é-uuid'), false);
        assert.equal((await h.availability.listForUsers([ana], at(0), at(1e6))).length, 1);
        assert.equal(await h.availability.delete(ana, s.id), true);
        assert.equal(await h.availability.delete(ana, s.id), false);
      });

      it('countActive conta só o que ainda não terminou', async () => {
        const ana = await newUser('ana');
        await h.availability.add(slot(ana, newId(), 0, 60));
        await h.availability.add(slot(ana, newId(), 100, 160));
        assert.equal(await h.availability.countActive(ana, at(0)), 2);
        assert.equal(await h.availability.countActive(ana, at(60 * 60)), 1, 'um que termina exatamente agora já acabou');
        assert.equal(await h.availability.countActive(ana, at(160 * 60)), 0);
        assert.equal(await h.availability.countActive(randomUUID(), at(0)), 0);
      });
    });
    describe('flash', () => {
      const MIN = 60;
      const session = (userId: string, startS: number, endS: number, extra: Partial<{ note: string | null }> = {}) => ({
        id: randomUUID(),
        userId,
        startsAt: at(startS),
        expiresAt: at(endS),
        endedAt: null,
        note: extra.note ?? null,
        area: null,
      });
      const invite = (from: string, to: string, extra: Partial<{ status: 'PENDING' | 'ACCEPTED'; expiresS: number }> = {}) => ({
        id: randomUUID(),
        fromUserId: from,
        toUserId: to,
        status: extra.status ?? ('PENDING' as const),
        createdAt: at(0),
        expiresAt: at(extra.expiresS ?? 15 * MIN),
        respondedAt: null,
        endedAt: null,
      });
      const pos = (inviteId: string, userId: string, lat: number, lng: number, whenS = 0) => ({ inviteId, userId, lat, lng, accuracyM: null, updatedAt: at(whenS) });
      const conflicts = (p: Promise<unknown>) => assert.rejects(p, (e: unknown) => e instanceof DomainError && e.code === 'CONFLICT');

      it('ocultar: grava por pessoa, é idempotente, lista dos dois lados e remove quando zera', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        assert.deepEqual(await h.flash.listHidden(ana), []);
        await h.flash.setHidden({ ownerId: ana, otherId: bia, hideTheirs: true, hideMine: false });
        await h.flash.setHidden({ ownerId: ana, otherId: bia, hideTheirs: true, hideMine: false });
        assert.deepEqual(await h.flash.listHidden(ana), [{ ownerId: ana, otherId: bia, hideTheirs: true, hideMine: false }]);
        assert.deepEqual(await h.flash.listHidden(bia), [{ ownerId: ana, otherId: bia, hideTheirs: true, hideMine: false }]);
        await h.flash.setHidden({ ownerId: ana, otherId: bia, hideTheirs: true, hideMine: true });
        await h.flash.setHidden({ ownerId: bia, otherId: ana, hideTheirs: false, hideMine: true });
        assert.equal((await h.flash.listHidden(ana)).length, 2);
        await h.flash.setHidden({ ownerId: ana, otherId: bia, hideTheirs: false, hideMine: false });
        await h.flash.setHidden({ ownerId: ana, otherId: bia, hideTheirs: false, hideMine: false });
        assert.deepEqual(await h.flash.listHidden(ana), [{ ownerId: bia, otherId: ana, hideTheirs: false, hideMine: true }]);
      });

      it('listas de transmissão: cria, troca, lista só as da dona e apaga', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const list = { id: randomUUID(), ownerId: ana, name: 'Rolê', memberIds: [bia, caio], createdAt: at(0), updatedAt: at(0), lastSentAt: null };
        await h.flash.saveList(list);
        assert.deepEqual(await h.flash.getList(list.id), list);
        assert.deepEqual(await h.flash.listLists(bia), []);
        const changed = { ...list, name: 'Trampo', memberIds: [caio], updatedAt: at(60), lastSentAt: at(60) };
        await h.flash.saveList(changed);
        assert.deepEqual(await h.flash.listLists(ana), [changed]);
        assert.equal(await h.flash.deleteList(list.id), true);
        assert.equal(await h.flash.deleteList(list.id), false);
        assert.equal(await h.flash.getList(list.id), undefined);
      });

      it('sessão: cria, acha só a ativa, expira e encerra', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const s = session(ana, 0, 60 * MIN, { note: 'chopp?' });
        await h.flash.createSession(s, at(0));
        assert.deepEqual(await h.flash.findActiveSession(ana, at(10)), s);
        assert.equal(await h.flash.findActiveSession(bia, at(10)), undefined);
        assert.equal((await h.flash.listActiveSessions([ana, bia], at(10))).length, 1);
        assert.equal(await h.flash.findActiveSession(ana, at(60 * MIN)), undefined, 'no instante de expirar já não está ativa');
        assert.deepEqual(await h.flash.listActiveSessions([], at(10)), []);
        assert.equal(await h.flash.endSession(bia, at(20)), false);
        assert.equal(await h.flash.endSession(ana, at(20)), true);
        assert.equal(await h.flash.endSession(ana, at(21)), false);
        assert.equal(await h.flash.findActiveSession(ana, at(22)), undefined);
      });

      it('sessão: só uma ativa por pessoa; depois de expirada ou encerrada pode criar outra', async () => {
        const ana = await newUser('ana');
        await h.flash.createSession(session(ana, 0, 60 * MIN), at(0));
        await conflicts(h.flash.createSession(session(ana, 10, 70 * MIN), at(10)));
        await h.flash.createSession(session(ana, 61 * MIN, 120 * MIN), at(61 * MIN)); // a primeira expirou
        await h.flash.endSession(ana, at(62 * MIN));
        await h.flash.createSession(session(ana, 63 * MIN, 120 * MIN), at(63 * MIN));
        assert.ok(await h.flash.findActiveSession(ana, at(64 * MIN)));
      });

      it('sessão: lastSessionStart devolve o início mais recente, ligada ou não', async () => {
        const ana = await newUser('ana');
        assert.equal(await h.flash.lastSessionStart(ana), undefined);
        assert.equal(await h.flash.lastSessionStart('não-é-uuid'), undefined);
        await h.flash.createSession(session(ana, 0, 60 * MIN), at(0));
        await h.flash.endSession(ana, at(5));
        await h.flash.createSession(session(ana, 10, 70 * MIN), at(10));
        assert.equal((await h.flash.lastSessionStart(ana))?.getTime(), at(10).getTime());
      });

      it('encontro em grupo: convites para entrar por encontro, aprovação e saída de uma posição só', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const root = { ...invite(ana, bia, { status: 'ACCEPTED', expiresS: 180 * MIN }) };
        await h.flash.createInvite(root, at(0));
        assert.deepEqual(await h.flash.listMeetInvites(root.id), []);
        const join = { ...invite(ana, caio), meetId: root.id, awaitingApproval: true, approvedBy: [] as string[] };
        await h.flash.createInvite(join, at(0));
        const listed = await h.flash.listMeetInvites(root.id);
        assert.equal(listed.length, 1);
        assert.equal(listed[0]!.meetId, root.id);
        assert.equal(listed[0]!.awaitingApproval, true);
        await h.flash.saveInvite({ ...listed[0]!, approvedBy: [bia], awaitingApproval: false });
        assert.deepEqual((await h.flash.getInvite(join.id))!.approvedBy, [bia]);
        const saved = (await h.flash.getInvite(root.id))!;
        await h.flash.saveInvite({ ...saved, fromLeft: true, requireApproval: true, groupConversationId: randomUUID() });
        const again = (await h.flash.getInvite(root.id))!;
        assert.equal(again.fromLeft, true);
        assert.equal(again.requireApproval, true);
        await h.flash.upsertPosition(pos(root.id, ana, 1, 1));
        await h.flash.upsertPosition(pos(root.id, bia, 2, 2));
        await h.flash.deletePosition(root.id, ana);
        assert.deepEqual((await h.flash.listPositions(root.id)).map((p) => p.userId), [bia]);
        await h.flash.saveInvite({ ...(await h.flash.getInvite(join.id))!, status: 'CANCELED', endedAt: at(1) });
        assert.deepEqual(await h.flash.listMeetInvites(root.id), []);
      });

      it('convite: cria, lê e atualiza; só um aberto por par, em qualquer sentido', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const i = invite(ana, bia);
        await h.flash.createInvite(i, at(0));
        assert.deepEqual(await h.flash.getInvite(i.id), i);
        assert.equal(await h.flash.getInvite(randomUUID()), undefined);
        assert.equal(await h.flash.getInvite('não-é-uuid'), undefined);
        await conflicts(h.flash.createInvite(invite(ana, bia), at(1)));
        await conflicts(h.flash.createInvite(invite(bia, ana), at(1)));
        await h.flash.createInvite(invite(ana, caio), at(1)); // outro par

        await h.flash.saveInvite({ ...i, status: 'DECLINED', respondedAt: at(5), endedAt: at(5) });
        const saved = (await h.flash.getInvite(i.id))!;
        assert.equal(saved.status, 'DECLINED');
        assert.deepEqual(saved.respondedAt, at(5));
        await h.flash.createInvite(invite(bia, ana), at(6)); // depois de fechado pode de novo
      });

      it('convite vencido não bloqueia um novo e vira EXPIRED', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const old = invite(ana, bia, { expiresS: 15 * MIN });
        await h.flash.createInvite(old, at(0));
        await h.flash.createInvite(invite(ana, bia), at(20 * MIN));
        assert.equal((await h.flash.getInvite(old.id))!.status, 'EXPIRED');
      });

      it('listOpenInvitesFor: pendentes e aceitos não vencidos, dos dois lados', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const a = invite(ana, bia);
        const b = invite(caio, ana, { status: 'ACCEPTED' });
        const vencido = invite(bia, caio, { expiresS: 5 * MIN });
        await h.flash.createInvite(a, at(0));
        await h.flash.createInvite(b, at(0));
        await h.flash.createInvite(vencido, at(0));
        const mine = await h.flash.listOpenInvitesFor(ana, at(10 * MIN));
        assert.deepEqual(mine.map((x) => x.id).sort(), [a.id, b.id].sort());
        assert.deepEqual((await h.flash.listOpenInvitesFor(bia, at(10 * MIN))).map((x) => x.id), [a.id], 'o vencido não aparece');
        assert.deepEqual(await h.flash.listOpenInvitesFor(randomUUID(), at(0)), []);
      });

      it('posição: guarda só a última por pessoa e some quando o convite deixa de estar aceito', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const i = invite(ana, bia, { status: 'ACCEPTED' });
        await h.flash.createInvite(i, at(0));
        await h.flash.upsertPosition(pos(i.id, ana, 1, 2, 1));
        await h.flash.upsertPosition(pos(i.id, ana, 3, 4, 2));
        await h.flash.upsertPosition(pos(i.id, bia, 5, 6, 2));
        const list = await h.flash.listPositions(i.id);
        assert.equal(list.length, 2);
        const mine = list.find((p) => p.userId === ana)!;
        assert.deepEqual([mine.lat, mine.lng], [3, 4]);
        assert.deepEqual(mine.updatedAt, at(2));
        assert.deepEqual(await h.flash.listPositions(randomUUID()), []);

        await h.flash.saveInvite({ ...i, status: 'ENDED', endedAt: at(10) });
        assert.deepEqual(await h.flash.listPositions(i.id), []);
      });

      it('closeOpenInvitesOf e closeOpenInvitesBetween: pendente vira CANCELED, aceito vira ENDED, posições somem', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const pending = invite(ana, bia);
        const accepted = invite(caio, ana, { status: 'ACCEPTED' });
        await h.flash.createInvite(pending, at(0));
        await h.flash.createInvite(accepted, at(0));
        await h.flash.upsertPosition(pos(accepted.id, caio, 1, 1));

        assert.equal(await h.flash.closeOpenInvitesBetween(ana, bia, at(5)), 1);
        assert.equal((await h.flash.getInvite(pending.id))!.status, 'CANCELED');
        assert.equal((await h.flash.getInvite(accepted.id))!.status, 'ACCEPTED', 'outro par não é afetado');
        assert.equal(await h.flash.closeOpenInvitesBetween(ana, bia, at(6)), 0);

        assert.equal(await h.flash.closeOpenInvitesOf(ana, at(7)), 1);
        const ended = (await h.flash.getInvite(accepted.id))!;
        assert.equal(ended.status, 'ENDED');
        assert.deepEqual(ended.endedAt, at(7));
        assert.deepEqual(await h.flash.listPositions(accepted.id), []);
        assert.equal(await h.flash.closeOpenInvitesOf(randomUUID(), at(8)), 0);
      });

      it('purgeExpired: vence convites, apaga posições órfãs e remove o que fechou há mais de 24 h', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const accepted = invite(ana, bia, { status: 'ACCEPTED', expiresS: 30 * MIN });
        await h.flash.createInvite(accepted, at(0));
        await h.flash.upsertPosition(pos(accepted.id, ana, 1, 1));
        const keep = session(ana, 0, 60 * MIN);
        await h.flash.createSession(keep, at(0));

        const first = await h.flash.purgeExpired(at(31 * MIN));
        assert.equal(first.invites, 1);
        assert.equal((await h.flash.getInvite(accepted.id))!.status, 'ENDED');
        assert.deepEqual(await h.flash.listPositions(accepted.id), []);
        assert.equal(first.removed, 0, 'nada fechado há mais de 24 h ainda');

        const later = await h.flash.purgeExpired(at(26 * 60 * MIN));
        assert.ok(later.removed >= 2, 'convite e sessão antigos saem');
        assert.equal(await h.flash.getInvite(accepted.id), undefined);
      });
    });
    describe('conversas', () => {
      const msg = (conversationId: string, senderId: string, body: string, whenS: number, extra: Partial<{ suggestion: SuggestionCard }> = {}): MessageRecord => ({
        id: randomUUID(),
        conversationId,
        senderId,
        kind: extra.suggestion ? 'SUGGESTION' : 'TEXT',
        body,
        suggestion: extra.suggestion ?? null,
        response: null,
        respondedAt: null,
        meetupId: null,
        createdAt: at(whenS),
      });
      const card: SuggestionCard = { source: 'EVENT', title: 'Jazz', venueName: 'Bar do Zé', lat: -23.55, lng: -46.63, startsAt: '2026-10-13T20:00:00.000Z', endsAt: null, sample: true, externalId: 'event:1' };

      it('getOrCreateDirect é idempotente e não depende da ordem', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const first = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const again = await h.conversations.getOrCreateDirect(bia, ana, randomUUID(), at(5));
        assert.equal(again.id, first.id);
        assert.equal(first.directKey, [ana, bia].sort().join(':'));
        assert.deepEqual(await h.conversations.findById(first.id), first);
        assert.equal(await h.conversations.findById(randomUUID()), undefined);
        assert.equal(await h.conversations.findById('nao-e-uuid'), undefined);
        assert.deepEqual([...(await h.conversations.participantIds(first.id))!].sort(), [ana, bia].sort());
        assert.equal(await h.conversations.participantIds(randomUUID()), undefined);
        const cia = await newUser('cia');
        const other = await h.conversations.getOrCreateDirect(ana, cia, randomUUID(), at(6));
        assert.notEqual(other.id, first.id);
      });

      it('solicitação de mensagem: estado na conversa 1 a 1, findDirect não cria, e a opção de receber de qualquer pessoa', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        assert.equal(await h.conversations.findDirect(ana, bia), undefined);
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        assert.equal((await h.conversations.findDirect(bia, ana))?.id, c.id);
        assert.equal((await h.conversations.findById(c.id))?.requestToId ?? null, null);
        await h.conversations.setRequest(c.id, { requestToId: bia });
        let found = await h.conversations.findById(c.id);
        assert.equal(found?.requestToId, bia);
        assert.equal(found?.requestDeclinedAt ?? null, null);
        await h.conversations.setRequest(c.id, { requestDeclinedAt: at(3) });
        found = await h.conversations.findById(c.id);
        assert.equal(found?.requestToId, bia, 'só o campo informado muda');
        assert.equal(found?.requestDeclinedAt?.getTime(), at(3).getTime());
        await h.conversations.setRequest(c.id, { requestToId: null, requestDeclinedAt: null, acceptedAt: at(5) });
        found = await h.conversations.findDirect(ana, bia);
        assert.equal(found?.requestToId ?? null, null);
        assert.equal(found?.acceptedAt?.getTime(), at(5).getTime());

        assert.equal(await h.conversations.getOpenDms(bia), false);
        await h.conversations.setOpenDms(bia, true);
        assert.equal(await h.conversations.getOpenDms(bia), true);
        assert.equal(await h.conversations.getOpenDms(ana), false);
        await h.conversations.setOpenDms(bia, false);
        assert.equal(await h.conversations.getOpenDms(bia), false);
      });

      it('conversa pela página do local: separada da pessoal, idempotente e segue o dono atual', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const cia = await newUser('cia');
        const venueId = randomUUID();
        await h.places.createVenue({ id: venueId, name: 'Bar', address: null, category: null, lat: 0, lng: 0, isSample: false, ownerId: ana });
        const personal = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const c = await h.conversations.getOrCreateVenueDirect(venueId, bia, ana, randomUUID(), at(1));
        assert.notEqual(c.id, personal.id);
        assert.equal(c.venueId, venueId);
        assert.equal((await h.conversations.findById(c.id))?.venueId, venueId);
        assert.equal((await h.conversations.getOrCreateVenueDirect(venueId, bia, ana, randomUUID(), at(2))).id, c.id);
        assert.equal((await h.conversations.findDirect(ana, bia))?.id, personal.id);
        await h.conversations.getOrCreateVenueDirect(venueId, bia, cia, randomUUID(), at(3));
        assert.deepEqual([...(await h.conversations.participantIds(c.id))!].sort(), [bia, cia].sort());
      });

      it('mensagens: ordem cronológica, limite e paginação para trás', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        for (let i = 1; i <= 5; i++) await h.conversations.addMessage(msg(c.id, i % 2 ? ana : bia, `m${i}`, i));
        assert.deepEqual((await h.conversations.listMessages(c.id, 3)).map((m) => m.body), ['m3', 'm4', 'm5']);
        assert.deepEqual((await h.conversations.listMessages(c.id, 10, at(3))).map((m) => m.body), ['m1', 'm2']);
        assert.deepEqual(await h.conversations.listMessages(randomUUID(), 10), []);
      });

      it('atividade direta: só conversas 1 a 1, sem apagadas nem do sistema, com quem e quem mandou', async () => {
        const ana = await newUser('da_ana');
        const bia = await newUser('da_bia');
        const caio = await newUser('da_caio');
        const direct = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const other = await h.conversations.getOrCreateDirect(bia, caio, randomUUID(), at(0));
        const m1 = msg(direct.id, ana, 'oi', 1);
        const m2 = msg(direct.id, bia, 'oi!', 2);
        const m3 = msg(direct.id, bia, 'apagada', 3);
        const m4 = { ...msg(direct.id, ana, 'sistema', 4), kind: 'SYSTEM' as const };
        for (const m of [m1, m2, m3, m4, msg(other.id, bia, 'de outra dupla', 5)]) await h.conversations.addMessage(m);
        await h.conversations.softDeleteMessage(m3.id, at(6));
        const rows = await h.conversations.directActivity(ana, at(0), 10);
        assert.deepEqual(rows.map((r) => [r.otherId, r.mine]), [[bia, false], [bia, true]], 'mais novo primeiro');
        assert.deepEqual((await h.conversations.directActivity(ana, at(2), 10)).map((r) => r.mine), [false], 'respeita o prazo');
        assert.equal((await h.conversations.directActivity(ana, at(0), 1)).length, 1, 'respeita o limite');
        assert.deepEqual(await h.conversations.directActivity(caio, at(0), 10), [{ otherId: bia, at: at(5), mine: false }]);
        assert.deepEqual(await h.conversations.directActivity('nao-e-uuid', at(0), 10), []);
      });

      it('compartilhados: só voz e textos com link, mais recentes primeiro, respeitando o limite e quem ocultar', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        await h.conversations.addMessage(msg(c.id, ana, 'oi', 1));
        await h.conversations.addMessage(msg(c.id, ana, 'veja https://exemplo.com/a', 2));
        await h.conversations.addMessage(msg(c.id, bia, 'HTTP://OUTRO.com', 3));
        await h.conversations.addMessage(msg(c.id, bia, 'sem link', 4));
        assert.deepEqual((await h.conversations.listShared(c.id, 10)).map((m) => m.body), ['HTTP://OUTRO.com', 'veja https://exemplo.com/a']);
        assert.deepEqual((await h.conversations.listShared(c.id, 1)).map((m) => m.body), ['HTTP://OUTRO.com']);
        assert.deepEqual((await h.conversations.listShared(c.id, 10, [bia])).map((m) => m.body), ['veja https://exemplo.com/a']);
        assert.deepEqual(await h.conversations.listShared(randomUUID(), 10), []);
      });

      it('limpar conversa: só para quem limpou (mensagens, prévia e não lidas); denúncia é uma por pessoa', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        await h.conversations.addMessage(msg(c.id, bia, 'antiga', 1));
        await h.conversations.addMessage(msg(c.id, bia, 'https://velho.com', 2));
        assert.equal(await h.conversations.getCleared(c.id, ana), null);
        await h.conversations.setCleared(c.id, ana, at(3));
        assert.deepEqual(await h.conversations.getCleared(c.id, ana), at(3));
        assert.equal(await h.conversations.getCleared(c.id, bia), null);
        await h.conversations.addMessage(msg(c.id, bia, 'nova', 4));
        assert.deepEqual((await h.conversations.listMessages(c.id, 10, undefined, [], at(3))).map((m) => m.body), ['nova']);
        assert.deepEqual((await h.conversations.listMessages(c.id, 10)).map((m) => m.body), ['antiga', 'https://velho.com', 'nova']);
        assert.deepEqual(await h.conversations.listShared(c.id, 10, [], at(3)), []);
        assert.equal((await h.conversations.listShared(c.id, 10)).length, 1);
        const mine = (await h.conversations.listForUser(ana))[0]!;
        assert.equal(mine.lastMessage?.body, 'nova');
        assert.equal(mine.unread, 1);
        const hers = (await h.conversations.listForUser(bia))[0]!;
        assert.equal(hers.lastMessage?.body, 'nova');
        await h.conversations.setCleared(c.id, ana, at(5));
        const empty = (await h.conversations.listForUser(ana))[0]!;
        assert.equal(empty.lastMessage, null);
        assert.equal(empty.unread, 0);
        assert.deepEqual(empty.clearedAt, at(5), 'a lista informa quando a pessoa limpou (a conversa 1 a 1 limpa some da lista)');
        assert.equal((await h.conversations.listForUser(bia))[0]!.clearedAt ?? null, null);

        const report = { id: randomUUID(), conversationId: c.id, reporterId: ana, reportedUserId: bia, reason: 'SPAM' as const, details: null, evidence: 'x', createdAt: at(6) };
        await h.conversations.addReport(report);
        await h.conversations.addReport({ ...report, id: randomUUID(), reason: 'OTHER', details: 'mudei' });
      });

      it('mensagem de voz: guarda a duração na mensagem e os bytes à parte; some junto com a conversa', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const id = randomUUID();
        const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
        await h.conversations.addMessage({ ...msg(c.id, ana, 'Mensagem de voz', 1), id, kind: 'AUDIO', audioMs: 3400, audioWave: '0'.repeat(24) + 'v'.repeat(24) }, { mime: 'audio/webm', data: bytes });
        const [m] = await h.conversations.listMessages(c.id, 10);
        assert.equal(m!.kind, 'AUDIO');
        assert.equal(m!.audioMs, 3400);
        assert.equal(m!.audioWave, '0'.repeat(24) + 'v'.repeat(24));
        const audio = await h.conversations.findAudio(id);
        assert.equal(audio!.mime, 'audio/webm');
        assert.deepEqual(Array.from(audio!.data), Array.from(bytes));
        assert.equal(await h.conversations.findAudio(randomUUID()), undefined);
        assert.deepEqual(await h.conversations.listAudioPlays([id]), []);
        await h.conversations.markAudioPlayed(id, bia, at(3));
        await h.conversations.markAudioPlayed(id, bia, at(4));
        assert.deepEqual(await h.conversations.listAudioPlays([id]), [{ messageId: id, userId: bia }], 'ouvir de novo não duplica');
        assert.deepEqual(await h.conversations.listAudioPlays([]), []);
        await h.conversations.addMessage(msg(c.id, bia, 'oi', 2));
        const text = (await h.conversations.listMessages(c.id, 10)).at(-1)!;
        assert.equal(await h.conversations.findAudio(text.id), undefined, 'texto não tem áudio');
        assert.ok(!text.audioMs, 'texto não tem duração');
        assert.ok(!text.audioWave, 'texto não tem onda');
      });

      it('foto/vídeo: bytes à parte; resposta; apagar para todos limpa texto, bytes e reações; compartilhados sem apagadas', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const photo = randomUUID();
        const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
        await h.conversations.addMessage({ ...msg(c.id, ana, 'Foto', 1), id: photo, kind: 'IMAGE' }, { mime: 'image/jpeg', data: bytes });
        const video = randomUUID();
        await h.conversations.addMessage({ ...msg(c.id, bia, 'Vídeo', 2), id: video, kind: 'VIDEO', replyToId: photo }, { mime: 'video/mp4', data: new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]) });
        const media = await h.conversations.findMedia(photo);
        assert.equal(media!.mime, 'image/jpeg');
        assert.deepEqual(Array.from(media!.data), Array.from(bytes));
        assert.equal(await h.conversations.findMedia(randomUUID()), undefined);
        assert.equal(await h.conversations.findAudio(photo), undefined, 'foto não é áudio');
        const [first, second] = await h.conversations.listMessages(c.id, 10);
        assert.equal(first!.kind, 'IMAGE');
        assert.equal(first!.replyToId ?? null, null);
        assert.equal(second!.replyToId, photo);
        assert.deepEqual((await h.conversations.listShared(c.id, 10)).map((m) => m.kind).sort(), ['IMAGE', 'VIDEO']);

        await h.conversations.setReaction(photo, bia, '❤️', at(3));
        await h.conversations.setReaction(photo, ana, '😂', at(3));
        await h.conversations.setReaction(photo, bia, '👍', at(4));
        assert.deepEqual((await h.conversations.listReactions([photo, video])).map((r) => [r.userId, r.emoji]).sort(), [[ana, '😂'], [bia, '👍']].sort());
        await h.conversations.setReaction(photo, ana, null, at(5));
        assert.equal((await h.conversations.listReactions([photo])).length, 1);
        assert.deepEqual(await h.conversations.listReactions([]), []);

        assert.equal(await h.conversations.softDeleteMessage(photo, at(6)), true);
        assert.equal(await h.conversations.softDeleteMessage(photo, at(7)), false, 'só apaga uma vez');
        assert.equal(await h.conversations.softDeleteMessage(randomUUID(), at(7)), false);
        const gone = await h.conversations.findMessage(photo);
        assert.deepEqual(gone!.deletedAt, at(6));
        assert.equal(gone!.body, DELETED_BODY);
        assert.equal(await h.conversations.findMedia(photo), undefined);
        assert.deepEqual(await h.conversations.listReactions([photo]), []);
        assert.deepEqual((await h.conversations.listShared(c.id, 10)).map((m) => m.kind), ['VIDEO']);
        // A resposta continua apontando para a mensagem apagada (o app mostra "apagada").
        assert.equal((await h.conversations.findMessage(video))!.replyToId, photo);
      });

      it('fixar e silenciar: por pessoa; contagem de fixadas; quem silenciou', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const cia = await newUser('cia');
        const c1 = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const c2 = await h.conversations.getOrCreateDirect(ana, cia, randomUUID(), at(1));
        assert.deepEqual(await h.conversations.getPrefs(c1.id, ana), { pinnedAt: null, muted: false, color: null, archivedAt: null });
        await h.conversations.setPrefs(c1.id, ana, { pinnedAt: at(5) });
        await h.conversations.setPrefs(c2.id, ana, { pinnedAt: at(6), muted: true, color: null, archivedAt: null });
        await h.conversations.setPrefs(c1.id, bia, { muted: true });
        assert.deepEqual(await h.conversations.getPrefs(c1.id, ana), { pinnedAt: at(5), muted: false, color: null, archivedAt: null });
        assert.deepEqual(await h.conversations.getPrefs(c2.id, ana), { pinnedAt: at(6), muted: true, color: null, archivedAt: null });
        assert.equal(await h.conversations.countPinned(ana), 2);
        assert.equal(await h.conversations.countPinned(bia), 0);
        assert.deepEqual(await h.conversations.mutedUserIds(c1.id), [bia]);
        const list = await h.conversations.listForUser(ana);
        const byId = new Map(list.map((s) => [s.conversation.id, s] as const));
        assert.deepEqual(byId.get(c1.id)!.pinnedAt, at(5));
        assert.equal(byId.get(c2.id)!.muted, true);
        assert.equal((await h.conversations.listForUser(bia))[0]!.pinnedAt ?? null, null);
        await h.conversations.setPrefs(c1.id, ana, { pinnedAt: null });
        assert.equal(await h.conversations.countPinned(ana), 1);
        assert.deepEqual(await h.conversations.getPrefs(c1.id, ana), { pinnedAt: null, muted: false, color: null, archivedAt: null }, 'soltar não mexe no silêncio');
        await h.conversations.setPrefs(c1.id, ana, { color: 'blue' });
        assert.deepEqual(await h.conversations.getPrefs(c1.id, ana), { pinnedAt: null, muted: false, color: 'blue', archivedAt: null }, 'a cor fica guardada');
        assert.equal((await h.conversations.getPrefs(c1.id, bia)).color, null, 'a cor é só de quem escolheu');
        await h.conversations.setPrefs(c1.id, ana, { muted: true });
        assert.equal((await h.conversations.getPrefs(c1.id, ana)).color, 'blue', 'silenciar não mexe na cor');
        await h.conversations.setPrefs(c1.id, ana, { color: null, muted: false });
        // Quem não participa não ganha preferências.
        await h.conversations.setPrefs(c1.id, cia, { muted: true });
        assert.deepEqual(await h.conversations.mutedUserIds(c1.id), [bia]);
        assert.deepEqual(await h.conversations.getPrefs(randomUUID(), ana), { pinnedAt: null, muted: false, color: null, archivedAt: null });
      });

      it('guarda o cartão de sugestão e devolve igual', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const m = msg(c.id, ana, 'Jazz — Bar do Zé', 1, { suggestion: card });
        await h.conversations.addMessage(m);
        await h.conversations.addMessage(msg(c.id, bia, 'oi', 2));
        const [got, text] = await h.conversations.listMessages(c.id, 10);
        assert.equal(got!.kind, 'SUGGESTION');
        assert.deepEqual(got!.suggestion, card);
        assert.equal(text!.kind, 'TEXT');
        assert.equal(text!.suggestion, null);
      });

      it('listForUser: última mensagem, não lidas e ordem; markRead zera só para quem leu', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const cia = await newUser('cia');
        const c1 = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const c2 = await h.conversations.getOrCreateDirect(ana, cia, randomUUID(), at(1));
        await h.conversations.addMessage(msg(c1.id, bia, 'a', 10));
        await h.conversations.addMessage(msg(c1.id, bia, 'b', 11));
        await h.conversations.addMessage(msg(c1.id, ana, 'c', 12));
        const list = await h.conversations.listForUser(ana);
        assert.deepEqual(list.map((s) => s.conversation.id), [c1.id, c2.id], 'mais recente primeiro; sem mensagens usa a criação');
        assert.equal(list[0]!.lastMessage!.body, 'c');
        assert.equal(list[0]!.unread, 2);
        assert.equal(list[1]!.lastMessage, null);
        assert.equal((await h.conversations.listForUser(bia))[0]!.unread, 1, 'só o que a outra pessoa enviou conta');
        await h.conversations.markRead(c1.id, ana, at(20));
        assert.equal((await h.conversations.listForUser(ana))[0]!.unread, 0);
        assert.equal((await h.conversations.listForUser(bia))[0]!.unread, 1);
        await h.conversations.addMessage(msg(c1.id, bia, 'd', 21));
        assert.equal((await h.conversations.listForUser(ana))[0]!.unread, 1);
        assert.deepEqual(await h.conversations.listForUser(randomUUID()), []);
      });

      it('findMessage e setSuggestionResponse: grava uma resposta só, e só em cartão', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const card1 = msg(c.id, ana, 'Jazz — Bar do Zé', 1, { suggestion: card });
        const text = msg(c.id, ana, 'oi', 2);
        await h.conversations.addMessage(card1);
        await h.conversations.addMessage(text);
        const present = (m: object | undefined) => Object.fromEntries(Object.entries(m ?? {}).filter(([, v]) => v !== null && v !== undefined)); // o banco devolve null onde o objeto não tem o campo
        assert.deepEqual(present(await h.conversations.findMessage(card1.id)), present(card1));
        assert.equal(await h.conversations.findMessage(randomUUID()), undefined);
        assert.equal(await h.conversations.findMessage('nao-e-uuid'), undefined);
        assert.equal(await h.conversations.setSuggestionResponse(text.id, 'ACCEPTED', at(5)), false, 'texto não tem resposta');
        assert.equal(await h.conversations.setSuggestionResponse(randomUUID(), 'ACCEPTED', at(5)), false);
        assert.equal(await h.conversations.setSuggestionResponse(card1.id, 'ACCEPTED', at(5)), true);
        assert.equal(await h.conversations.setSuggestionResponse(card1.id, 'DECLINED', at(6)), false, 'a primeira resposta vale');
        const saved = (await h.conversations.findMessage(card1.id))!;
        assert.equal(saved.response, 'ACCEPTED');
        assert.deepEqual(saved.respondedAt, at(5));
        assert.equal((await h.conversations.findMessage(text.id))!.response, null);
      });

      it('countSentSince conta só as mensagens do remetente dentro da janela', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        await h.conversations.addMessage(msg(c.id, ana, 'x', 10));
        await h.conversations.addMessage(msg(c.id, ana, 'y', 50));
        await h.conversations.addMessage(msg(c.id, bia, 'z', 51));
        assert.equal(await h.conversations.countSentSince(ana, at(0)), 2);
        assert.equal(await h.conversations.countSentSince(ana, at(11)), 1);
        assert.equal(await h.conversations.countSentSince(bia, at(0)), 1);
      });
    });

    describe('lugares e eventos', () => {
      const venue = (name: string, lat: number, lng: number, isSample = false): VenueRecord => ({ id: randomUUID(), name, address: null, category: 'bar', lat, lng, isSample });
      const event = (venueId: string, title: string, startS: number, endS: number): PlaceEventRecord => ({ id: randomUUID(), venueId, title, description: null, kind: 'OTHER', isFree: false, imageUrl: null, tags: [], startsAt: at(startS), endsAt: at(endS), isSample: true });
      const centre = { lat: -23.5505, lng: -46.6333 };
      const H = 3600;

      it('filtra por raio exato, por janela de tempo e ordena do mais perto', async () => {
        const near = venue('Perto', -23.5515, -46.6333, true); // ~111 m
        const mid = venue('Médio', -23.5605, -46.6333); // ~1,1 km
        const far = venue('Longe', -23.5905, -46.6333); // ~4,5 km
        for (const v of [near, mid, far]) await h.places.createVenue(v);
        const eNear = event(near.id, 'A', 1 * H, 3 * H);
        const eMid = event(mid.id, 'B', 2 * H, 4 * H);
        const eFar = event(far.id, 'C', 1 * H, 3 * H);
        const eLate = event(near.id, 'Tarde', 30 * H, 32 * H);
        const eOver = event(near.id, 'Acabou', -5 * H, -4 * H);
        const eNow = event(mid.id, 'Em andamento', -1 * H, 1 * H);
        for (const e of [eMid, eFar, eNear, eLate, eOver, eNow]) await h.places.createEvent(e);

        const got = await h.places.findEventsNear(centre, 3000, at(0), at(12 * H), 10);
        assert.deepEqual(got.map((r) => r.event.title), ['A', 'Em andamento', 'B']);
        assert.equal(got[0]!.venue.name, 'Perto');
        assert.equal(got[0]!.venue.isSample, true);
        assert.deepEqual(got[0]!.event.startsAt, at(1 * H));
        assert.deepEqual((await h.places.findEventsNear(centre, 3000, at(0), at(12 * H), 1)).map((r) => r.event.title), ['A']);
        assert.deepEqual((await h.places.findEventsNear(centre, 200, at(0), at(12 * H), 10)).map((r) => r.event.title), ['A']);
        assert.deepEqual(await h.places.findEventsNear({ lat: 40, lng: 40 }, 3000, at(0), at(12 * H), 10), []);
      });

      it('evento que termina exatamente em `from` ou começa em `to` fica de fora', async () => {
        const v = venue('V', centre.lat, centre.lng);
        await h.places.createVenue(v);
        await h.places.createEvent(event(v.id, 'terminou', -2 * H, 0));
        await h.places.createEvent(event(v.id, 'comeca-no-fim', 12 * H, 13 * H));
        assert.deepEqual(await h.places.findEventsNear(centre, 1000, at(0), at(12 * H), 10), []);
      });

      it('link de ingresso: grava, lê, troca e remove', async () => {
        const v = venue('Com ingresso', centre.lat, centre.lng);
        await h.places.createVenue(v);
        const e = { ...event(v.id, 'Show', 1 * H, 2 * H), ticketUrl: 'https://www.sympla.com.br/evento/1' };
        await h.places.createEvent(e);
        assert.equal((await h.places.findEvent(e.id))?.event.ticketUrl, 'https://www.sympla.com.br/evento/1');
        assert.equal(await h.places.updateEvent(v.id, { ...e, ticketUrl: 'https://ingresso.com/2' }), true);
        assert.equal((await h.places.findEvent(e.id))?.event.ticketUrl, 'https://ingresso.com/2');
        await h.places.updateEvent(v.id, { ...e, ticketUrl: null });
        assert.equal((await h.places.findEvent(e.id))?.event.ticketUrl ?? null, null);
      });

      it('searchEvents: tipo, grátis, hashtag, texto sem acento, raio opcional e ordem por horário', async () => {
        const bar = venue('Bar do Zé', -23.5515, -46.6333);
        const far = venue('Casa Distante', -23.6505, -46.6333); // ~11 km
        await h.places.createVenue(bar);
        await h.places.createVenue(far);
        const mk = (v: VenueRecord, title: string, startS: number, over: Partial<PlaceEventRecord>) => ({ ...event(v.id, title, startS, startS + 2 * H), ...over });
        await h.places.createEvent(mk(bar, 'Samba de Raiz', 3 * H, { kind: 'SHOW', isFree: true, tags: ['samba', 'sambarock'] }));
        await h.places.createEvent(mk(bar, 'Cinema ao Ar Livre', 1 * H, { kind: 'CINEMA', tags: ['filme'] }));
        await h.places.createEvent(mk(far, 'Exposição Fotográfica', 2 * H, { kind: 'EXHIBITION', isFree: true }));
        const q = (over: object) => ({ from: at(0), to: at(24 * H), limit: 20, ...over });
        const titles = async (over: object) => (await h.places.searchEvents(q(over))).map((r) => r.event.title);
        assert.deepEqual(await titles({}), ['Cinema ao Ar Livre', 'Exposição Fotográfica', 'Samba de Raiz']);
        assert.deepEqual(await titles({ kind: 'SHOW' }), ['Samba de Raiz']);
        assert.deepEqual(await titles({ freeOnly: true }), ['Exposição Fotográfica', 'Samba de Raiz']);
        assert.deepEqual(await titles({ tagPrefix: 'samb' }), ['Samba de Raiz']);
        assert.deepEqual(await titles({ text: 'exposicao' }), ['Exposição Fotográfica']);
        assert.deepEqual(await titles({ text: 'ze' }), ['Cinema ao Ar Livre', 'Samba de Raiz']);
        assert.deepEqual(await titles({ center: centre, radiusM: 3000 }), ['Cinema ao Ar Livre', 'Samba de Raiz']);
        const withDistance = await h.places.searchEvents(q({ center: centre, radiusM: 50000, limit: 1 }));
        assert.equal(withDistance.length, 1);
        assert.ok((withDistance[0]!.distanceM ?? 0) > 100);
        assert.equal((await h.places.searchEvents(q({}))).every((r) => r.distanceM === null), true);
        assert.deepEqual(await titles({ from: at(10 * H), to: at(20 * H) }), []);
        const first = (await h.places.searchEvents(q({ kind: 'SHOW' })))[0]!;
        assert.deepEqual(first.event.tags, ['samba', 'sambarock']);
        assert.equal((await h.places.findEvent(first.event.id))?.venue.name, 'Bar do Zé');
        assert.equal(await h.places.findEvent('nao-existe'), undefined);
      });

      it('searchEvents: texto, # e tipo do local acham o evento mesmo depois de 600 outros, e a página passa dos 500', async () => {
        const bar = venue('Bar Comum', -23.5515, -46.6333);
        const club = { ...venue('Sampa Club', -23.5515, -46.6333), category: 'Balada' };
        await h.places.createVenue(bar);
        await h.places.createVenue(club);
        for (let i = 0; i < 600; i++) await h.places.createEvent(event(bar.id, `Happy hour ${i}`, 60 + i, 2 * H + i));
        await h.places.createEvent({ ...event(bar.id, 'Noite do Forró', 3 * H, 5 * H), tags: ['forrozeiro'] });
        await h.places.createEvent(event(club.id, 'Sexta Eletrônica', 4 * H, 6 * H));
        const q = (over: object) => ({ from: at(0), to: at(24 * H), limit: 20, ...over });
        const titles = async (over: object) => (await h.places.searchEvents(q(over))).map((r) => r.event.title);
        assert.deepEqual(await titles({ text: 'forro' }), ['Noite do Forró']);
        assert.deepEqual(await titles({ tagPrefix: 'forroz' }), ['Noite do Forró']);
        assert.deepEqual(await titles({ text: 'balada', venueCategories: ['Balada'] }), ['Sexta Eletrônica']);
        assert.deepEqual(await titles({ text: 'balada' }), []);
        assert.deepEqual(await titles({ text: '100%' }), []);
        assert.equal((await h.places.searchEvents(q({ offset: 590, limit: 20 }))).length, 12);
      });

      it('listTags conta por prefixo só de eventos ativos e searchVenues acha por nome', async () => {
        const a = venue('Bar Alfa', -23.5515, -46.6333);
        const b = venue('Boteco Beta', -23.7505, -46.6333); // ~22 km
        await h.places.createVenue(a);
        await h.places.createVenue(b);
        await h.places.createEvent({ ...event(a.id, 'x', 1 * H, 2 * H), tags: ['samba', 'rock'] });
        await h.places.createEvent({ ...event(b.id, 'y', 1 * H, 2 * H), tags: ['samba'] });
        await h.places.createEvent({ ...event(a.id, 'velho', -9 * H, -8 * H), tags: ['samba'] });
        assert.deepEqual(await h.places.listTags('sa', at(0), at(24 * H), 10), [{ tag: 'samba', count: 2 }]);
        assert.deepEqual(await h.places.listTags('', at(0), at(24 * H), 10), [{ tag: 'samba', count: 2 }, { tag: 'rock', count: 1 }]);
        assert.deepEqual((await h.places.searchVenues('BAR', undefined, 0, 10)).map((r) => r.venue.name), ['Bar Alfa']);
        assert.deepEqual((await h.places.searchVenues('bot', centre, 5000, 10)).map((r) => r.venue.name), []);
        assert.deepEqual((await h.places.searchVenues('bot', centre, 30000, 10)).map((r) => r.venue.name), ['Boteco Beta']);
      });
    });

    describe('gestão (painel admin)', () => {
      const H = 3600;
      const page = { limit: 50, offset: 0 };
      const mkPost = (id: string, authorId: string, caption: string, t: number, event?: { title: string }) => ({
        id, authorId, caption, placeName: null, placeAddress: null, eventTitle: event?.title ?? null, eventStartsAt: event ? at(t + 100) : null,
        eventEndsAt: event ? at(t + 200) : null, eventKind: 'OTHER' as const, archivedAt: null, editedAt: null, createdAt: at(t),
      });
      const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);

      it('pessoas: busca por e-mail, @ e nome, filtra por situação, pagina e conta posts e denúncias', async () => {
        const ana = await newUser('ana', { displayName: 'Ana Souza' });
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const postId = randomUUID();
        await h.posts.create(mkPost(postId, ana, 'oi', 1), [{ id: randomUUID(), postId, position: 0, mime: 'image/jpeg', data: jpeg, placePhotoRef: null, placePhotoAuthor: null }]);
        await h.posts.report({ id: randomUUID(), postId, reporterId: bia, reason: 'SPAM', details: null, createdAt: at(2) });
        const conv = await h.conversations.getOrCreateDirect(bia, ana, randomUUID(), at(0));
        await h.conversations.addReport({ id: randomUUID(), conversationId: conv.id, reporterId: bia, reportedUserId: ana, reason: 'OTHER', details: null, evidence: 'x', createdAt: at(3) });

        const all = await h.admin.searchUsers('', undefined, page);
        assert.equal(all.length, 3);
        const row = all.find((r) => r.id === ana)!;
        assert.deepEqual([row.username, row.displayName, row.email, row.status, row.role, row.postsCount, row.reportsCount], ['ana', 'Ana Souza', 'ana@exemplo.com', 'ACTIVE', 'USER', 1, 2]);
        assert.deepEqual((await h.admin.searchUsers('souza', undefined, page)).map((r) => r.id), [ana]);
        assert.deepEqual((await h.admin.searchUsers('CAIO@exemplo', undefined, page)).map((r) => r.id), [caio]);
        assert.equal((await h.admin.searchUsers('', undefined, { limit: 2, offset: 0 })).length, 2);
        assert.equal((await h.admin.searchUsers('', undefined, { limit: 2, offset: 2 })).length, 1);
        assert.equal(await h.admin.setUserStatus(bia, 'SUSPENDED'), true);
        assert.equal(await h.admin.setUserStatus(randomUUID(), 'SUSPENDED'), false);
        assert.equal(await h.admin.setUserStatus('nao-e-uuid', 'SUSPENDED'), false);
        assert.deepEqual((await h.admin.searchUsers('', 'SUSPENDED', page)).map((r) => r.id), [bia]);
        assert.equal((await h.admin.stats()).suspendedUsers, 1);
      });

      it('locais e eventos: busca, dono, remoção e contagem', async () => {
        const ana = await newUser('ana');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar do Ze', address: 'Rua das Flores', category: 'bar', lat: 0, lng: 0, isSample: false };
        const w: VenueRecord = { ...v, id: randomUUID(), name: 'Casa Azul', address: null };
        await h.places.createVenue(v);
        await h.places.createVenue(w);
        await h.places.setVenueOwner(v.id, ana);
        const ev: PlaceEventRecord = { id: randomUUID(), venueId: v.id, title: 'Samba de Roda', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: at(10 * H), endsAt: at(12 * H), isSample: false };
        await h.places.createEvent(ev);
        const rows = await h.admin.searchVenues('', page);
        assert.deepEqual(rows.map((r) => r.name), ['Bar do Ze', 'Casa Azul']);
        assert.deepEqual([rows[0]!.owner, rows[0]!.eventsCount, rows[1]!.owner, rows[1]!.eventsCount], [{ id: ana, username: 'ana' }, 1, null, 0]);
        assert.deepEqual((await h.admin.searchVenues('flores', page)).map((r) => r.id), [v.id]);
        const events = await h.admin.searchPlaceEvents('', page);
        assert.deepEqual([events.length, events[0]!.title, events[0]!.venue.name], [1, 'Samba de Roda', 'Bar do Ze']);
        assert.deepEqual((await h.admin.searchPlaceEvents('ze', page)).map((e) => e.id), [ev.id], 'acha pelo nome do local');
        assert.deepEqual(await h.admin.searchPlaceEvents('xyz', page), []);
        const s = await h.admin.stats();
        assert.deepEqual([s.venues, s.venuesWithOwner, s.placeEvents], [2, 1, 1]);
        assert.equal(s.approvedClaims, 0);
        assert.equal(await h.admin.deletePlaceEvent('nao-e-uuid'), false);
        assert.equal(await h.admin.deletePlaceEvent(ev.id), true);
        assert.equal(await h.admin.deletePlaceEvent(ev.id), false);
        assert.equal((await h.admin.stats()).placeEvents, 0);
      });

      it('posts: busca (texto, @, só eventos), linha com foto e denúncias, e remoção', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const p1 = randomUUID();
        const p2 = randomUUID();
        const img = randomUUID();
        await h.posts.create(mkPost(p1, ana, 'Pôr do sol lindo', 1), [{ id: img, postId: p1, position: 0, mime: 'image/jpeg', data: jpeg, placePhotoRef: null, placePhotoAuthor: null }]);
        await h.posts.create(mkPost(p2, bia, 'Vem!', 2, { title: 'Corrida de rua' }), []);
        await h.posts.report({ id: randomUUID(), postId: p1, reporterId: bia, reason: 'SPAM', details: null, createdAt: at(3) });
        assert.deepEqual((await h.admin.searchPosts('', false, page)).map((r) => r.id), [p2, p1], 'mais novo primeiro');
        assert.deepEqual((await h.admin.searchPosts('', true, page)).map((r) => r.id), [p2]);
        assert.deepEqual((await h.admin.searchPosts('corrida', false, page)).map((r) => r.id), [p2]);
        assert.deepEqual((await h.admin.searchPosts('ANA', false, page)).map((r) => r.id), [p1], 'acha pelo @ do autor');
        const row = (await h.admin.findPostRow(p1))!;
        assert.deepEqual([row.author.username, row.imagesCount, row.firstImageId, row.reportsCount, row.eventTitle, row.archived], ['ana', 1, img, 1, null, false]);
        assert.equal((await h.admin.findPostRow(p2))!.firstImageId, null);
        assert.equal(await h.admin.findPostRow('nao-e-uuid'), undefined);
        assert.equal(await h.admin.findPostRow(randomUUID()), undefined);
        const s = await h.admin.stats();
        assert.deepEqual([s.posts, s.userEvents], [2, 1]);
        assert.equal(await h.admin.deletePost('nao-e-uuid'), false);
        assert.equal(await h.admin.deletePost(p1), true);
        assert.equal(await h.admin.deletePost(p1), false);
        assert.deepEqual((await h.admin.searchPosts('', false, page)).map((r) => r.id), [p2]);
        assert.deepEqual(await h.admin.listPostReports(true, page), [], 'a denúncia sai junto com o post');
      });

      it('denúncias: fila em aberto (mais antiga primeiro), decisão uma vez só, histórico e reabertura', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const p1 = randomUUID();
        await h.posts.create(mkPost(p1, ana, 'ofensivo', 1), []);
        const r1 = randomUUID();
        const r2 = randomUUID();
        await h.posts.report({ id: r2, postId: p1, reporterId: caio, reason: 'OTHER', details: 'depois', createdAt: at(6) });
        await h.posts.report({ id: r1, postId: p1, reporterId: bia, reason: 'SPAM', details: 'x', createdAt: at(5) });
        const open = await h.admin.listPostReports(true, page);
        assert.deepEqual(open.map((r) => r.id), [r1, r2]);
        assert.deepEqual([open[0]!.reporter.username, open[0]!.post.author.username, open[0]!.post.caption, open[0]!.resolvedAt, open[0]!.resolution], ['bia', 'ana', 'ofensivo', null, null]);
        assert.deepEqual(await h.admin.listPostReports(false, page), []);
        assert.equal((await h.admin.findPostReport(r1))?.postId, p1);
        assert.equal(await h.admin.findPostReport('nao-e-uuid'), undefined);
        assert.equal(await h.admin.resolvePostReport('nao-e-uuid', ana, 'DISMISSED', null, at(7)), false);
        assert.equal(await h.admin.resolvePostReport(r1, ana, 'ACTIONED', 'Post removido', at(7)), true);
        assert.equal(await h.admin.resolvePostReport(r1, ana, 'DISMISSED', null, at(8)), false, 'só decide uma vez');
        assert.deepEqual((await h.admin.listPostReports(true, page)).map((r) => r.id), [r2]);
        const done = (await h.admin.listPostReports(false, page))[0]!;
        assert.deepEqual([done.id, done.resolution, done.resolutionNote, done.resolvedAt?.getTime()], [r1, 'ACTIONED', 'Post removido', at(7).getTime()]);
        assert.equal((await h.admin.findPostReport(r1))?.resolvedAt?.getTime(), at(7).getTime());
        assert.equal((await h.admin.stats()).openPostReports, 1);
        // denunciar de novo reabre
        await h.posts.report({ id: randomUUID(), postId: p1, reporterId: bia, reason: 'OTHER', details: 'de novo', createdAt: at(9) });
        assert.equal((await h.admin.listPostReports(true, page)).length, 2);
        assert.deepEqual(await h.admin.listPostReports(false, page), []);

        // conversas
        const conv = await h.conversations.getOrCreateDirect(bia, ana, randomUUID(), at(0));
        const c1 = randomUUID();
        await h.conversations.addReport({ id: c1, conversationId: conv.id, reporterId: bia, reportedUserId: ana, reason: 'OTHER', details: 'me xingou', evidence: 'trecho da conversa', createdAt: at(10) });
        const copen = await h.admin.listConversationReports(true, page);
        assert.deepEqual([copen.length, copen[0]!.reporter.username, copen[0]!.reported?.username, copen[0]!.reported?.status, copen[0]!.evidence, copen[0]!.conversationId], [1, 'bia', 'ana', 'ACTIVE', 'trecho da conversa', conv.id]);
        assert.equal((await h.admin.findConversationReport(c1))?.reportedUserId, ana);
        assert.equal(await h.admin.findConversationReport('nao-e-uuid'), undefined);
        assert.equal(await h.admin.resolveConversationReport(c1, caio, 'DISMISSED', null, at(11)), true);
        assert.equal(await h.admin.resolveConversationReport(c1, caio, 'ACTIONED', null, at(12)), false);
        assert.deepEqual(await h.admin.listConversationReports(true, page), []);
        assert.equal((await h.admin.listConversationReports(false, page))[0]!.resolution, 'DISMISSED');
        assert.equal((await h.admin.stats()).openConversationReports, 0);

        // perfis e comentários
        const u1 = randomUUID();
        await h.users.addReport({ id: u1, kind: 'PROFILE', reporterId: bia, reportedUserId: ana, commentId: null, evidence: 'Ana (@ana) — bio', reason: 'OFFENSIVE', details: null, createdAt: at(20) });
        await h.users.addReport({ id: randomUUID(), kind: 'PROFILE', reporterId: bia, reportedUserId: ana, commentId: null, evidence: 'Ana (@ana) — bio nova', reason: 'SPAM', details: 'de novo', createdAt: at(21) });
        await h.users.addReport({ id: randomUUID(), kind: 'COMMENT', reporterId: bia, reportedUserId: ana, commentId: 'c-1', evidence: 'texto do comentário', reason: 'OTHER', details: null, createdAt: at(22) });
        const uopen = await h.admin.listUserReports(true, page);
        assert.deepEqual(uopen.map((r) => [r.kind, r.reason, r.reporter.username, r.reported.username, r.reported.status]), [['PROFILE', 'SPAM', 'bia', 'ana', 'ACTIVE'], ['COMMENT', 'OTHER', 'bia', 'ana', 'ACTIVE']], 'denunciar o mesmo perfil de novo atualiza, não duplica');
        assert.equal(uopen[0]!.evidence, 'Ana (@ana) — bio nova');
        assert.deepEqual([uopen[0]!.commentId, uopen[0]!.commentExists, uopen[1]!.commentId, uopen[1]!.commentExists], [null, false, 'c-1', false], 'comentário que não existe mais não pode ser apagado');
        assert.equal((await h.admin.stats()).openUserReports, 2);
        assert.equal((await h.admin.findUserReport(uopen[0]!.id))?.reportedUserId, ana);
        assert.equal(await h.admin.findUserReport('nao-e-uuid'), undefined);
        assert.equal(await h.admin.resolveUserReport(uopen[0]!.id, caio, 'ACTIONED', 'ok', at(30)), true);
        assert.equal(await h.admin.resolveUserReport(uopen[0]!.id, caio, 'DISMISSED', null, at(31)), false);
        assert.equal((await h.admin.listUserReports(false, page))[0]!.resolution, 'ACTIONED');
        assert.equal((await h.admin.stats()).openUserReports, 1);
      });

      it('auditoria: guarda quem fez o quê, mais novo primeiro, e pagina', async () => {
        const adm = await newUser('adm');
        const target = randomUUID();
        const rec = (action: 'USER_SUSPENDED' | 'POST_REMOVED' | 'CLAIM_APPROVED', t: number, note: string | null) => ({ id: randomUUID(), adminId: adm, action, targetType: 'USER' as const, targetId: target, note, createdAt: at(t) });
        await h.admin.addAudit(rec('USER_SUSPENDED', 1, 'Spam'));
        await h.admin.addAudit(rec('POST_REMOVED', 2, null));
        await h.admin.addAudit(rec('CLAIM_APPROVED', 3, 'ok'));
        // O banco de teste pode ter registros de outras execuções: confere só os desta.
        const list = (await h.admin.listAudit({ limit: 500, offset: 0 })).filter((r) => r.targetId === target);
        assert.deepEqual(list.map((r) => r.action), ['CLAIM_APPROVED', 'POST_REMOVED', 'USER_SUSPENDED']);
        assert.deepEqual([list[0]!.adminUsername, list[0]!.targetId, list[0]!.note, list[2]!.note], ['adm', target, 'ok', 'Spam']);
        assert.equal((await h.admin.listAudit({ limit: 1, offset: 1 })).length, 1, 'a paginação respeita limite e deslocamento');
      });

      it('auditoria: ação do sistema e de quem usa o app, nome do alvo, antes/depois e filtros', async () => {
        const dono = await newUser('donoaud');
        const target = randomUUID();
        await h.admin.addAudit({ id: randomUUID(), adminId: null, actorKind: 'SYSTEM', action: 'BOOST_PAID', targetType: 'BOOST', targetId: target, targetLabel: 'Bar Auditado', changes: [{ field: 'situação', before: 'aguardando pagamento', after: 'pago' }], note: 'R$ 69,90', createdAt: at(1) });
        await h.admin.addAudit({ id: randomUUID(), adminId: dono, actorKind: 'USER', action: 'BOOST_ORDERED', targetType: 'BOOST', targetId: target, targetLabel: 'Bar Auditado', note: null, createdAt: at(0) });
        const rows = await h.admin.listAudit({ limit: 10, offset: 0 }, { targetId: target });
        assert.deepEqual(rows.map((r) => [r.action, r.actorKind, r.adminUsername]), [['BOOST_PAID', 'SYSTEM', 'sistema'], ['BOOST_ORDERED', 'USER', 'donoaud']]);
        assert.deepEqual(rows[0]!.changes, [{ field: 'situação', before: 'aguardando pagamento', after: 'pago' }]);
        assert.equal(rows[1]!.changes, null);
        assert.equal(await h.admin.countAudit({ targetId: target, actorKind: 'SYSTEM' }), 1);
        assert.equal(await h.admin.countAudit({ targetId: target, text: 'auditado' }), 2, 'busca no nome do alvo');
        assert.equal(await h.admin.countAudit({ targetId: target, text: 'donoaud' }), 1, 'busca no @ de quem fez');
        assert.equal(await h.admin.countAudit({ targetId: target, actorId: dono }), 1);
        assert.equal(await h.admin.countAudit({ targetId: target, from: at(1) }), 1);
      });
    });

    describe('locais com dono e reivindicações', () => {
      const H = 3600;
      it('dono do local: define, lista, edita e apaga eventos só do próprio local', async () => {
        const ana = await newUser('ana');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar do Zé', address: 'Rua A', category: 'bar', lat: -23.58, lng: -46.65, isSample: false };
        const w: VenueRecord = { ...v, id: randomUUID(), name: 'Outro' };
        await h.places.createVenue(v);
        await h.places.createVenue(w);
        assert.equal((await h.places.findVenue(v.id))!.ownerId ?? null, null);
        assert.equal(await h.places.findVenue(randomUUID()), undefined);
        assert.equal(await h.places.findVenue('nao-e-uuid'), undefined);
        assert.equal(await h.places.findEvent('nao-e-uuid'), undefined);
        assert.deepEqual(await h.places.listVenueEvents('nao-e-uuid'), []);
        assert.equal(await h.places.deleteEvent('nao-e-uuid', 'nao-e-uuid'), false);
        assert.deepEqual(await h.places.listVenuesByOwner(ana), []);
        await h.places.setVenueOwner(v.id, ana);
        assert.equal((await h.places.findVenue(v.id))!.ownerId, ana);
        assert.deepEqual((await h.places.listVenuesByOwner(ana)).map((x) => x.id), [v.id]);
        const mk = (venueId: string, title: string, startS: number): PlaceEventRecord => ({ id: randomUUID(), venueId, title, description: null, kind: 'OTHER', isFree: false, imageUrl: null, tags: [], startsAt: at(startS), endsAt: at(startS + 2 * H), isSample: false });
        const e1 = mk(v.id, 'Primeiro', 10 * H);
        const e2 = mk(v.id, 'Segundo', 20 * H);
        const other = mk(w.id, 'De outro', 5 * H);
        for (const e of [e1, e2, other]) await h.places.createEvent(e);
        assert.deepEqual((await h.places.listVenueEvents(v.id)).map((e) => e.title), ['Segundo', 'Primeiro'], 'mais novo primeiro');
        assert.equal(await h.places.updateEvent(v.id, { ...other, title: 'Invadido' }), false, 'evento de outro local não muda');
        assert.equal(await h.places.updateEvent(v.id, { ...e1, title: 'Renomeado', description: 'Nova', kind: 'SHOW', isFree: true, imageUrl: 'https://x.exemplo/a.jpg', tags: ['samba'], startsAt: at(11 * H), endsAt: at(13 * H) }), true);
        const back = (await h.places.findEvent(e1.id))!.event;
        assert.deepEqual([back.title, back.description, back.kind, back.isFree, back.imageUrl, back.tags, back.startsAt.getTime()], ['Renomeado', 'Nova', 'SHOW', true, 'https://x.exemplo/a.jpg', ['samba'], at(11 * H).getTime()]);
        assert.equal((await h.places.findEvent(other.id))!.event.title, 'De outro');
        assert.equal(await h.places.deleteEvent(v.id, other.id), false);
        assert.equal(await h.places.deleteEvent(v.id, e2.id), true);
        assert.equal(await h.places.deleteEvent(v.id, e2.id), false);
        assert.deepEqual((await h.places.listVenueEvents(v.id)).map((e) => e.id), [e1.id]);
        await h.places.setVenueOwner(v.id, null);
        assert.deepEqual(await h.places.listVenuesByOwner(ana), []);
      });

      it('reivindicações: criar, listar, decidir uma vez só e guardar o documento', async () => {
        const ana = await newUser('ana');
        const adm = await newUser('adm');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: null, lat: 0, lng: 0, isSample: false };
        await h.places.createVenue(v);
        const claim = (userId: string, n: number): VenueClaimRecord => ({ id: randomUUID(), venueId: v.id, userId, status: 'PENDING', note: n === 0 ? null : 'oi', documentMime: 'application/pdf', reviewNote: null, reviewedBy: null, reviewedAt: null, createdAt: at(n) });
        const c1 = claim(ana, 1);
        await h.claims.create(c1, new Uint8Array([37, 80, 68, 70, 45]));
        assert.equal(await h.claims.hasPending(v.id, ana), true);
        assert.equal(await h.claims.hasPending(v.id, adm), false);
        const got = (await h.claims.findById(c1.id))!;
        assert.deepEqual([got.status, got.note, got.documentMime, got.reviewedAt], ['PENDING', 'oi', 'application/pdf', null]);
        assert.deepEqual(Array.from((await h.claims.findDocument(c1.id))!.data), [37, 80, 68, 70, 45]);
        assert.equal((await h.claims.findDocument(c1.id))!.mime, 'application/pdf');
        assert.equal(await h.claims.findDocument(randomUUID()), undefined);
        assert.equal(await h.claims.findById('nao-e-uuid'), undefined);
        assert.deepEqual((await h.claims.listByUser(ana)).map((c) => c.id), [c1.id]);
        assert.deepEqual((await h.claims.listByStatus('PENDING', 10)).map((c) => c.id), [c1.id]);
        assert.equal(await h.claims.review(c1.id, 'REJECTED', adm, 'ilegível', at(5)), true);
        assert.equal(await h.claims.review(c1.id, 'APPROVED', adm, null, at(6)), false, 'decidido não muda de novo');
        const done = (await h.claims.findById(c1.id))!;
        assert.deepEqual([done.status, done.reviewNote, done.reviewedBy, done.reviewedAt?.getTime()], ['REJECTED', 'ilegível', adm, at(5).getTime()]);
        assert.equal(await h.claims.hasPending(v.id, ana), false);
        assert.deepEqual(await h.claims.listByStatus('PENDING', 10), []);
        const c2 = claim(ana, 7);
        await h.claims.create(c2, new Uint8Array([1]));
        assert.deepEqual((await h.claims.listByUser(ana)).map((c) => c.id), [c2.id, c1.id], 'mais novo primeiro');
      });
    });

    describe('agenda importada do estabelecimento', () => {
      const draftOf = (venueId: string, occKey: string, startsAtSec: number, extra: Partial<CalendarDraftRecord> = {}): CalendarDraftRecord => ({
        id: randomUUID(), venueId, occKey, title: `Evento ${occKey}`, description: '', startsAt: at(startsAtSec), endsAt: at(startsAtSec + 3600), kind: 'OTHER', isFree: false, imageUrl: null, tags: [], ticketUrl: null,
        publishAt: at(startsAtSec - 600), status: 'WAITING', edited: false, notifiedAt: null, publishedEventId: null, createdAt: at(0), updatedAt: at(0), ...extra,
      });

      it('configuração: salva, troca, lista as atrasadas e apaga junto com os rascunhos que não subiram', async () => {
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: null, lat: 0, lng: 0, isSample: false };
        await h.places.createVenue(v);
        assert.equal(await h.calendars.getConfig(v.id), undefined);
        const cfg: VenueCalendarRecord = { venueId: v.id, url: 'https://exemplo.com/a.ics', leadDays: 7, enabled: true, lastSyncAt: null, lastError: null, lastFound: 0, createdAt: at(0) };
        await h.calendars.saveConfig(cfg);
        assert.deepEqual(await h.calendars.getConfig(v.id), cfg);
        await h.calendars.saveConfig({ ...cfg, leadDays: 3, lastSyncAt: at(100), lastError: 'falhou', lastFound: 4 });
        const got = (await h.calendars.getConfig(v.id))!;
        assert.equal(got.leadDays, 3);
        assert.equal(got.lastSyncAt?.getTime(), at(100).getTime());
        assert.equal(got.lastError, 'falhou');
        assert.equal(got.createdAt.getTime(), at(0).getTime());
        assert.deepEqual((await h.calendars.listToSync(at(200), 10)).map((c) => c.venueId), [v.id]);
        assert.deepEqual(await h.calendars.listToSync(at(100), 10), [], 'lida há pouco: não entra');
        await h.calendars.saveConfig({ ...got, enabled: false });
        assert.deepEqual(await h.calendars.listToSync(at(200), 10), [], 'desligada não entra');
        const waiting = draftOf(v.id, 'a', 5000);
        const published = draftOf(v.id, 'b', 6000, { status: 'PUBLISHED' });
        await h.calendars.createDraft(waiting);
        await h.calendars.createDraft(published);
        await h.calendars.deleteConfig(v.id);
        assert.equal(await h.calendars.getConfig(v.id), undefined);
        assert.deepEqual((await h.calendars.listDrafts(v.id)).map((d) => d.occKey), ['b'], 'o que já subiu fica registrado');
      });

      it('rascunhos: chave única por local, edição, listas por status e travas de mudança', async () => {
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: null, lat: 0, lng: 0, isSample: false };
        const w: VenueRecord = { id: randomUUID(), name: 'Outro', address: null, category: null, lat: 0, lng: 0, isSample: false };
        await h.places.createVenue(v);
        await h.places.createVenue(w);
        await h.calendars.saveConfig({ venueId: v.id, url: 'https://exemplo.com/a.ics', leadDays: 7, enabled: true, lastSyncAt: null, lastError: null, lastFound: 0, createdAt: at(0) });
        const d1 = draftOf(v.id, 'x|1', 5000, { tags: ['samba'], ticketUrl: 'https://t.exemplo/1', kind: 'SHOW', isFree: true, imageUrl: 'https://i.exemplo/1.jpg', description: 'oi' });
        const d2 = draftOf(v.id, 'x|2', 4000);
        await h.calendars.createDraft(d1);
        await h.calendars.createDraft(d2);
        await assert.rejects(h.calendars.createDraft(draftOf(v.id, 'x|1', 9000)), 'mesma ocorrência no mesmo local');
        await h.calendars.createDraft(draftOf(w.id, 'x|1', 9000));
        assert.deepEqual((await h.calendars.findDraft(d1.id))!, d1);
        assert.deepEqual((await h.calendars.findDraftByKey(v.id, 'x|1'))!, d1);
        assert.equal(await h.calendars.findDraft('nao-e-uuid'), undefined);
        assert.equal(await h.calendars.findDraftByKey(v.id, 'nao-existe'), undefined);
        assert.deepEqual((await h.calendars.listDrafts(v.id)).map((d) => d.occKey), ['x|2', 'x|1'], 'por data do evento');
        await h.calendars.updateDraft({ ...d1, title: 'Novo', tags: ['a', 'b'], edited: true, updatedAt: at(10) });
        const upd = (await h.calendars.findDraft(d1.id))!;
        assert.equal(upd.title, 'Novo');
        assert.deepEqual(upd.tags, ['a', 'b']);
        assert.equal(upd.edited, true);
        // Notificar: só os WAITING dentro do prazo.
        assert.deepEqual((await h.calendars.listToNotify(at(4000), 10)).map((d) => d.id), [d2.id]);
        assert.deepEqual((await h.calendars.listToNotify(at(5000), 10)).map((d) => d.id), [d2.id, d1.id], 'mais cedo primeiro');
        assert.equal(await h.calendars.moveDraft(d2.id, ['WAITING'], 'AWAITING', { notifiedAt: at(20), at: at(20) }), true);
        assert.equal(await h.calendars.moveDraft(d2.id, ['WAITING'], 'AWAITING', { notifiedAt: at(21), at: at(21) }), false, 'só decide uma vez');
        assert.equal((await h.calendars.findDraft(d2.id))!.notifiedAt?.getTime(), at(20).getTime());
        assert.deepEqual((await h.calendars.listToNotify(at(9000), 10)).filter((d) => d.venueId === v.id).map((d) => d.id), [d1.id]);
        // Publicar: só APPROVED com a data chegada.
        assert.deepEqual(await h.calendars.listToPublish(at(9000), 10), []);
        assert.equal(await h.calendars.moveDraft(d2.id, ['AWAITING', 'WAITING'], 'APPROVED', { at: at(30) }), true);
        assert.deepEqual(await h.calendars.listToPublish(at(3000), 10), [], 'ainda não chegou a data');
        assert.deepEqual((await h.calendars.listToPublish(at(3400), 10)).map((d) => d.id), [d2.id]);
        assert.equal(await h.calendars.moveDraft(d2.id, ['APPROVED'], 'PUBLISHED', { at: at(40) }), true);
        assert.equal(await h.calendars.moveDraft(d2.id, ['APPROVED'], 'PUBLISHED', { at: at(41) }), false, 'não vira dois eventos');
        await h.calendars.updateDraft({ ...upd, ...(await h.calendars.findDraft(d2.id))!, title: 'tentativa' });
        assert.notEqual((await h.calendars.findDraft(d2.id))!.title, 'tentativa', 'publicado não é editado');
        // Vencidos saem da fila; publicados ficam.
        assert.equal(await h.calendars.expire(at(6000)), 1);
        assert.equal((await h.calendars.findDraft(d1.id))!.status, 'DISMISSED');
        assert.equal((await h.calendars.findDraft(d2.id))!.status, 'PUBLISHED');
        assert.deepEqual((await h.calendars.listDrafts(v.id, ['PUBLISHED'])).map((d) => d.id), [d2.id]);
      });
    });

    describe('perfil do estabelecimento', () => {
      it('edita o perfil, guarda capa, acha pela origem externa e some com a capa ao apagar', async () => {
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: null, lat: -23.5, lng: -46.6, isSample: false, externalKey: 'google:ABC', photoRef: 'places/ABC/photos/p', photoAuthor: 'Maria' };
        await h.places.createVenue(v);
        const got = await h.places.findVenue(v.id);
        assert.equal(got!.externalKey, 'google:ABC');
        assert.equal(got!.photoRef, 'places/ABC/photos/p');
        assert.equal(got!.hours ?? null, null);
        assert.equal((await h.places.findVenueByExternalKey('google:ABC'))!.id, v.id);
        assert.equal(await h.places.findVenueByExternalKey('google:OUTRO'), undefined);
        const hours = [null, { open: '18:00', close: '02:00' }, null, null, null, { open: '12:00', close: '23:30' }, null];
        await h.places.updateVenueProfile(v.id, { name: 'Bar do Zé', address: 'Rua A, 1', category: 'Boteco', description: 'Ao vivo', hours, coverUrl: 'https://x.com/a.jpg', logoUrl: 'https://x.com/l.png' });
        const edited = (await h.places.findVenue(v.id))!;
        assert.equal(edited.name, 'Bar do Zé');
        assert.equal(edited.address, 'Rua A, 1');
        assert.equal(edited.description, 'Ao vivo');
        assert.deepEqual(edited.hours, hours);
        assert.equal(edited.coverUrl, 'https://x.com/a.jpg');
        assert.equal(edited.logoUrl, 'https://x.com/l.png');
        assert.equal(edited.externalKey, 'google:ABC', 'a origem externa não muda ao editar');
        await h.places.updateVenueProfile(v.id, { name: 'Bar do Zé', address: null, category: null, description: null, hours: null, coverUrl: null, logoUrl: null });
        const cleared = (await h.places.findVenue(v.id))!;
        assert.equal(cleared.hours ?? null, null);
        assert.equal(cleared.description ?? null, null);
        // capa enviada
        assert.equal(await h.places.findVenueCover(v.id), undefined);
        await h.places.setVenueCover(v.id, 'image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]));
        await h.places.setVenueCover(v.id, 'image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 2]));
        const cover = (await h.places.findVenueCover(v.id))!;
        assert.equal(cover.mime, 'image/jpeg');
        assert.deepEqual([...cover.data], [0xff, 0xd8, 0xff, 2]);
        await h.places.clearVenueCover(v.id);
        assert.equal(await h.places.findVenueCover(v.id), undefined);
        assert.equal(await h.places.findVenueLogo(v.id), undefined);
        await h.places.setVenueLogo(v.id, 'image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]));
        await h.places.setVenueLogo(v.id, 'image/webp', new Uint8Array([1, 2, 3]));
        const logo = (await h.places.findVenueLogo(v.id))!;
        assert.equal(logo.mime, 'image/webp');
        assert.deepEqual([...logo.data], [1, 2, 3]);
        assert.equal(await h.places.findVenueCover(v.id), undefined, 'logo e capa são independentes');
        await h.places.clearVenueLogo(v.id);
        assert.equal(await h.places.findVenueLogo(v.id), undefined);
        assert.equal(await h.places.findVenueLogo('nao-e-uuid'), undefined);
        assert.equal(await h.places.findVenueCover('nao-e-uuid'), undefined);
      });

      it('seguidores do local: seguir é idempotente, conta, lista e desfaz', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: null, lat: -23.5, lng: -46.6, isSample: false };
        const w: VenueRecord = { ...v, id: randomUUID(), name: 'Outro' };
        await h.places.createVenue(v);
        await h.places.createVenue(w);
        await h.places.followVenue(ana, v.id, at(1));
        await h.places.followVenue(ana, v.id, at(2));
        await h.places.followVenue(bia, v.id, at(3));
        await h.places.followVenue(ana, w.id, at(4));
        await h.places.followVenue(ana, randomUUID(), at(5));
        assert.equal(await h.places.countVenueFollowers(v.id), 2);
        assert.equal(await h.places.isFollowingVenue(ana, v.id), true);
        assert.equal(await h.places.isFollowingVenue(bia, w.id), false);
        assert.deepEqual((await h.places.listFollowedVenueIds(ana)).sort(), [v.id, w.id].sort());
        await h.places.unfollowVenue(ana, v.id);
        assert.equal(await h.places.countVenueFollowers(v.id), 1);
        assert.equal(await h.places.isFollowingVenue(ana, v.id), false);
        assert.equal(await h.places.isFollowingVenue('nao-e-uuid', v.id), false);
        assert.deepEqual(await h.places.listFollowedVenueIds('nao-e-uuid'), []);
      });

      it('sininho do local: só liga para quem segue, lista quem ligou e some ao deixar de seguir', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const v: VenueRecord = { id: randomUUID(), name: 'Bateria', address: 'Campus', category: 'Bateria', lat: -19.8, lng: -43.9, isSample: false, isOrganization: true };
        await h.places.createVenue(v);
        assert.equal((await h.places.findVenue(v.id))?.isOrganization, true);
        assert.equal(await h.places.setVenueNotify(ana, v.id, true), false, 'sem seguir, não liga');
        await h.places.followVenue(ana, v.id, at(1));
        await h.places.followVenue(bia, v.id, at(2));
        assert.equal(await h.places.isVenueNotifyOn(ana, v.id), false, 'seguir começa desligado');
        assert.equal(await h.places.setVenueNotify(ana, v.id, true), true);
        assert.equal(await h.places.isVenueNotifyOn(ana, v.id), true);
        assert.deepEqual(await h.places.listVenueNotifyFollowers(v.id), [ana]);
        await h.places.followVenue(ana, v.id, at(3));
        assert.equal(await h.places.isVenueNotifyOn(ana, v.id), true, 'seguir de novo não desliga');
        await h.places.unfollowVenue(ana, v.id);
        await h.places.followVenue(ana, v.id, at(4));
        assert.equal(await h.places.isVenueNotifyOn(ana, v.id), false, 'deixar de seguir apaga o sininho');
        assert.deepEqual(await h.places.listVenueNotifyFollowers(v.id), []);
        assert.deepEqual(await h.places.listVenueNotifyFollowers('nao-e-uuid'), []);
        assert.equal(await h.places.setVenueNotify('nao-e-uuid', v.id, true), false);
      });

      it('organização sem dono fica fora da busca de locais', async () => {
        const owner = await newUser('dono');
        const tag = randomUUID().slice(0, 8);
        const pending: VenueRecord = { id: randomUUID(), name: `Atletica ${tag}`, address: null, category: null, lat: 0, lng: 0, isSample: false, isOrganization: true };
        const owned: VenueRecord = { ...pending, id: randomUUID(), name: `Atletica ${tag} Dois`, ownerId: owner };
        await h.places.createVenue(pending);
        await h.places.createVenue(owned);
        assert.deepEqual((await h.places.searchVenues(`atletica ${tag}`, undefined, 0, 10)).map((r) => r.venue.id), [owned.id]);
      });

      it('avaliação do local: uma nota por pessoa, soma, troca e remove', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: null, lat: -23.5, lng: -46.6, isSample: false };
        await h.places.createVenue(v);
        assert.deepEqual(await h.places.venueRating(v.id, ana), { count: 0, sum: 0, mine: null });
        await h.places.rateVenue(ana, v.id, 5, at(1));
        await h.places.rateVenue(bia, v.id, 3, at(2));
        await h.places.rateVenue(ana, v.id, 4, at(3));
        await h.places.rateVenue(ana, randomUUID(), 4, at(4));
        assert.deepEqual(await h.places.venueRating(v.id, ana), { count: 2, sum: 7, mine: 4 });
        assert.deepEqual(await h.places.venueRating(v.id, randomUUID()), { count: 2, sum: 7, mine: null });
        await h.places.clearVenueRating(ana, v.id);
        assert.deepEqual(await h.places.venueRating(v.id, ana), { count: 1, sum: 3, mine: null });
        assert.deepEqual(await h.places.venueRating('nao-e-uuid', ana), { count: 0, sum: 0, mine: null });
      });

      it('check-in por QR: código do local (trocável) e contagem de check-ins por pessoa', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: null, lat: -23.5, lng: -46.6, isSample: false };
        await h.places.createVenue(v);
        assert.equal(await h.places.venueCheckinCode(v.id), undefined);
        await h.places.setVenueCheckinCode(v.id, 'codigo-um', at(1));
        assert.equal(await h.places.venueCheckinCode(v.id), 'codigo-um');
        await h.places.setVenueCheckinCode(v.id, 'codigo-dois', at(2));
        assert.equal(await h.places.venueCheckinCode(v.id), 'codigo-dois');
        assert.equal(await h.places.lastVenueCheckin(v.id, ana), undefined);
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: v.id, userId: ana, createdAt: at(3) });
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: v.id, userId: ana, createdAt: at(5) });
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: v.id, userId: bia, createdAt: at(4) });
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: randomUUID(), userId: bia, createdAt: at(4) });
        assert.equal((await h.places.lastVenueCheckin(v.id, ana))?.getTime(), at(5).getTime());
        const counts = (await h.places.countVenueCheckinsByUser(v.id)).sort((a, b) => b.count - a.count);
        assert.deepEqual(counts, [{ userId: ana, count: 2 }, { userId: bia, count: 1 }]);
        assert.deepEqual(await h.places.countVenueCheckinsByUser('nao-e-uuid'), []);
        const other: VenueRecord = { ...v, id: randomUUID(), name: 'Outro bar' };
        await h.places.createVenue(other);
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: other.id, userId: ana, createdAt: at(4) });
        assert.deepEqual(await h.places.listCheckinVenueIds(ana, 10), [v.id, other.id], 'locais diferentes, do check-in mais recente primeiro');
        assert.deepEqual(await h.places.listCheckinVenueIds(ana, 1), [v.id]);
        assert.deepEqual(await h.places.listCheckinVenueIds('nao-e-uuid', 10), []);
      });

      it('"Quero ir": salvar, listar, quem mais quer e aviso de match uma vez por par', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false };
        const w: VenueRecord = { ...v, id: randomUUID(), name: 'Outro' };
        await h.places.createVenue(v);
        await h.places.createVenue(w);
        assert.equal(await h.discovery.addWish(ana, v.id, at(1)), true);
        assert.equal(await h.discovery.addWish(ana, v.id, at(2)), false, 'já estava');
        assert.equal(await h.discovery.addWish(ana, w.id, at(3)), true);
        assert.equal(await h.discovery.addWish(ana, randomUUID(), at(3)), false, 'local que não existe');
        assert.equal(await h.discovery.addWish(bia, v.id, at(4)), true);
        assert.deepEqual((await h.discovery.listWishes(ana, 10)).map((x) => x.venueId), [w.id, v.id], 'mais recente primeiro');
        assert.equal((await h.discovery.listWishes(ana, 1)).length, 1);
        assert.equal(await h.discovery.countWishes(ana), 2);
        assert.equal(await h.discovery.hasWish(bia, v.id), true);
        assert.equal(await h.discovery.hasWish(bia, w.id), false);
        assert.deepEqual(await h.discovery.listWishersAmong(v.id, [bia, caio, 'nao-e-uuid']), [bia]);
        assert.equal(await h.discovery.claimWishMatch(v.id, ana, bia, at(5)), true);
        assert.equal(await h.discovery.claimWishMatch(v.id, bia, ana, at(6)), false, 'o par vale nos dois sentidos');
        assert.equal(await h.discovery.claimWishMatch(w.id, ana, bia, at(6)), true, 'outro local é outro match');
        assert.equal(await h.discovery.removeWish(ana, v.id), true);
        assert.equal(await h.discovery.removeWish(ana, v.id), false);
        assert.equal(await h.discovery.hasWish(ana, v.id), false);
      });

      it('"Já fui": marcar, conferir e tirar', async () => {
        const ana = await newUser('ana');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false };
        await h.places.createVenue(v);
        assert.equal(await h.discovery.hasBeen(ana, v.id), false);
        assert.equal(await h.discovery.addBeen(ana, v.id, at(1)), true);
        assert.equal(await h.discovery.addBeen(ana, v.id, at(2)), false, 'já estava');
        assert.equal(await h.discovery.addBeen(ana, randomUUID(), at(2)), false, 'local que não existe');
        assert.equal(await h.discovery.hasBeen(ana, v.id), true);
        assert.equal(await h.discovery.removeBeen(ana, v.id), true);
        assert.equal(await h.discovery.removeBeen(ana, v.id), false);
        assert.equal(await h.discovery.hasBeen(ana, v.id), false);
      });

      it('dicas dos locais: com e sem foto, mais nova primeiro, contagem por pessoa e apagar', async () => {
        const ana = await newUser('ana');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false };
        await h.places.createVenue(v);
        const a = { id: randomUUID(), venueId: v.id, authorId: ana, text: 'Peça o drink da casa', photoMime: null, createdAt: at(1) };
        const b = { id: randomUUID(), venueId: v.id, authorId: ana, text: 'Mesa na varanda', photoMime: 'image/jpeg', createdAt: at(2) };
        await h.discovery.createTip(a, null);
        await h.discovery.createTip(b, { mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, 1]) });
        assert.deepEqual((await h.discovery.listTips(v.id, 10)).map((x) => x.id), [b.id, a.id]);
        assert.equal((await h.discovery.findTip(a.id))?.text, a.text);
        assert.deepEqual([...((await h.discovery.findTipPhoto(b.id))?.data ?? [])], [0xff, 0xd8, 0xff, 1]);
        assert.equal(await h.discovery.findTipPhoto(a.id), undefined);
        assert.equal(await h.discovery.countTipsSince(ana, at(2)), 1);
        assert.equal(await h.discovery.deleteTip(b.id), true);
        assert.equal(await h.discovery.deleteTip(b.id), false);
        assert.equal(await h.discovery.findTipPhoto(b.id), undefined, 'a foto vai junto');
        assert.equal(await h.discovery.findTip('nao-e-uuid'), undefined);
      });

      it('check-ins por período: quem estava no local, os da pessoa e os do local', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false };
        const other: VenueRecord = { ...v, id: randomUUID(), name: 'Outro' };
        await h.places.createVenue(v);
        await h.places.createVenue(other);
        const t0 = new Date('2026-10-10T23:00:00Z');
        const at = (h0: number) => new Date(t0.getTime() + h0 * 3_600_000);
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: v.id, userId: ana, createdAt: at(0) });
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: v.id, userId: ana, createdAt: at(1) });
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: v.id, userId: bia, createdAt: at(2) });
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: v.id, userId: bia, createdAt: at(30) });
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: other.id, userId: ana, createdAt: at(3) });
        assert.deepEqual(await h.discovery.listCheckinUserIds(v.id, at(-1), at(5), 10), [ana, bia]);
        assert.deepEqual(await h.discovery.listCheckinUserIds(v.id, at(1.5), at(5), 10), [bia]);
        assert.deepEqual((await h.discovery.listCheckinsOf(ana, at(0.5), 10)).map((c) => c.venueId), [other.id, v.id]);
        assert.deepEqual((await h.discovery.listVenueCheckinsSince(v.id, at(1), 10)).map((c) => [c.userId, c.createdAt.toISOString()]), [[bia, at(30).toISOString()], [bia, at(2).toISOString()], [ana, at(1).toISOString()]]);
      });

      it('cardápio: texto, arquivos em ordem, teto e apagar só do próprio local', async () => {
        const v: VenueRecord = { id: randomUUID(), name: 'Com cardápio', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false };
        const other: VenueRecord = { ...v, id: randomUUID(), name: 'Outro' };
        await h.places.createVenue(v);
        await h.places.createVenue(other);
        assert.equal(await h.discovery.getMenu(v.id), undefined);
        const t = new Date('2026-10-10T20:00:00Z');
        await h.discovery.setMenuText(v.id, 'Drinks\nCaipirinha 25', t);
        const pdf = new Uint8Array(Buffer.from('%PDF-1.4 x'));
        const a = randomUUID();
        const b = randomUUID();
        assert.equal(await h.discovery.addMenuFile({ id: a, venueId: v.id, mime: 'application/pdf', createdAt: t }, pdf, 2), true);
        assert.equal(await h.discovery.addMenuFile({ id: b, venueId: v.id, mime: 'image/png', createdAt: new Date(t.getTime() + 1000) }, new Uint8Array([1, 2, 3]), 2), true);
        assert.equal(await h.discovery.addMenuFile({ id: randomUUID(), venueId: v.id, mime: 'image/png', createdAt: t }, new Uint8Array([1]), 2), false, 'teto');
        const menu = await h.discovery.getMenu(v.id);
        assert.equal(menu?.text, 'Drinks\nCaipirinha 25');
        assert.deepEqual(menu?.files.map((f) => [f.id, f.mime, f.size, f.position]), [[a, 'application/pdf', pdf.length, 1], [b, 'image/png', 3, 2]]);
        assert.deepEqual([...(await h.discovery.findMenuFile(a))!.data], [...pdf]);
        assert.equal(await h.discovery.deleteMenuFile(other.id, a, t), false, 'não é do outro local');
        assert.equal(await h.discovery.deleteMenuFile(v.id, a, t), true);
        assert.equal(await h.discovery.findMenuFile(a), undefined);
        await h.discovery.setMenuText(v.id, null, t);
        assert.equal((await h.discovery.getMenu(v.id))?.text, null);
        assert.equal((await h.discovery.getMenu(v.id))?.files.length, 1);
      });

      it('visitas à página do local: uma por pessoa e dia, mais nova primeiro, e quantos querem ir', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const v: VenueRecord = { id: randomUUID(), name: 'Visitado', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false };
        await h.places.createVenue(v);
        const t = new Date('2026-10-10T20:00:00Z');
        assert.equal(await h.discovery.recordVenueVisit({ venueId: v.id, userId: ana, day: '2026-10-10', at: t, closed: true }), true);
        assert.equal(await h.discovery.recordVenueVisit({ venueId: v.id, userId: ana, day: '2026-10-10', at: new Date(t.getTime() + 1000), closed: false }), false);
        assert.equal(await h.discovery.recordVenueVisit({ venueId: v.id, userId: bia, day: '2026-10-11', at: new Date(t.getTime() + 86_400_000), closed: false }), true);
        const list = await h.discovery.listVenueVisitsSince(v.id, t, 10);
        assert.deepEqual(list.map((x) => [x.userId, x.closed]), [[bia, false], [ana, true]]);
        assert.equal((await h.discovery.listVenueVisitsSince(v.id, new Date(t.getTime() + 1), 10)).length, 1);
        assert.equal(await h.discovery.countVenueWishers(v.id), 0);
        await h.discovery.addWish(ana, v.id, t);
        assert.equal(await h.discovery.countVenueWishers(v.id), 1);
      });

      it('ficha do local (acessibilidade, público, lotação) grava e volta igual', async () => {
        const details = { accessibility: ['WHEELCHAIR_ENTRANCE' as const], accessibilityNotes: 'Rampa na lateral', minAge: 18, ageRanges: ['25-34' as const], audience: ['LGBT_FRIENDLY' as const], capacity: 120, structure: ['OUTDOOR_AREA' as const], structureNotes: null };
        const v: VenueRecord = { id: randomUUID(), name: 'Com ficha', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false, details };
        await h.places.createVenue(v);
        assert.deepEqual((await h.places.findVenue(v.id))?.details, details);
        await h.places.updateVenueProfile(v.id, { name: 'Com ficha', address: null, category: 'bar', description: null, hours: null, coverUrl: null, logoUrl: null });
        assert.deepEqual((await h.places.findVenue(v.id))?.details, details, 'ausente mantém');
        await h.places.updateVenueProfile(v.id, { name: 'Com ficha', address: null, category: 'bar', description: null, hours: null, coverUrl: null, logoUrl: null, details: null });
        assert.equal((await h.places.findVenue(v.id))?.details ?? null, null);
      });

      it('locais com horário perto e candidatos do Top 10', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const hours = [null, null, null, null, null, { open: '18:00', close: '02:00' }, { open: '18:00', close: '02:00' }];
        const near: VenueRecord = { id: randomUUID(), name: 'Perto', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false };
        const far: VenueRecord = { ...near, id: randomUUID(), name: 'Longe', lat: -22.9 };
        const noHours: VenueRecord = { ...near, id: randomUUID(), name: 'Sem horário' };
        const sample: VenueRecord = { ...near, id: randomUUID(), name: 'Exemplo', isSample: true };
        for (const x of [near, far, noHours, sample]) await h.places.createVenue(x);
        for (const x of [near, far, sample]) await h.places.updateVenueProfile(x.id, { name: x.name, address: null, category: 'bar', description: null, hours, coverUrl: null, logoUrl: null, instagram: null });
        assert.deepEqual((await h.discovery.listVenuesWithHoursNear({ lat: -23.5, lng: -46.6 }, 2000, 10)).map((x) => x.id), [near.id]);

        await h.places.rateVenue(ana, near.id, 5, at(1));
        await h.places.rateVenue(bia, near.id, 4, at(1));
        await h.places.rateVenue(ana, sample.id, 5, at(1));
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: noHours.id, userId: ana, createdAt: at(10) });
        await h.places.addVenueCheckin({ id: randomUUID(), venueId: noHours.id, userId: ana, createdAt: at(1) });
        await h.discovery.addWish(bia, noHours.id, at(2));
        const top = await h.discovery.topCandidates(at(5), 10);
        assert.deepEqual(top.map((c) => [c.venue.name, c.ratingCount, c.ratingSum, c.checkins, c.wishes]), [['Perto', 2, 9, 0, 0], ['Sem horário', 0, 0, 1, 1]], 'sem exemplo; só check-ins desde `since`');
      });

      it('posts em nome do local só entram pelo local, nunca pelo perfil de quem postou', async () => {
        const ana = await newUser('ana');
        const v: VenueRecord = { id: randomUUID(), name: 'Bar', address: null, category: null, lat: -23.5, lng: -46.6, isSample: false, ownerId: ana };
        await h.places.createVenue(v);
        const mk = (n: number, venueId: string | null) => {
          const id = randomUUID();
          return { post: { id, authorId: ana, caption: `p${n}`, placeName: null, placeAddress: null, eventTitle: null, eventStartsAt: null, eventEndsAt: null, eventKind: 'OTHER' as const, archivedAt: null, editedAt: null, createdAt: at(n), venueId }, images: [{ id: randomUUID(), postId: id, position: 0, mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, n]), placePhotoRef: null, placePhotoAuthor: null }] };
        };
        const mine = mk(1, null), venuePost = mk(2, v.id);
        for (const p of [mine, venuePost]) await h.posts.create(p.post, p.images);
        assert.equal((await h.posts.findById(venuePost.post.id))!.post.venueId, v.id);
        assert.equal((await h.posts.findById(mine.post.id))!.post.venueId ?? null, null);
        const page = { limit: 10, offset: 0 };
        assert.deepEqual((await h.posts.listFor([ana], [ana], page)).map((r) => r.post.caption), ['p1'], 'perfil pessoal sem o post do local');
        assert.equal(await h.posts.countFor(ana), 1);
        assert.deepEqual((await h.posts.listFor([], [], page, undefined, { venueIds: [v.id] })).map((r) => r.post.caption), ['p2']);
        assert.deepEqual((await h.posts.listFor([ana], [ana], page, undefined, { venueIds: [v.id] })).map((r) => r.post.caption), ['p2', 'p1'], 'feed: pessoal e local, mais novo primeiro');
        assert.deepEqual(await h.posts.listFor([], [], page, undefined, { venueIds: [] }), []);
      });
    });

    describe('grupos e encontros', () => {
      const H = 3600;
      const setup = async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const v: VenueRecord = { id: randomUUID(), name: 'Parque', address: null, category: 'park', lat: -23.58, lng: -46.65, isSample: true };
        await h.places.createVenue(v);
        const e: PlaceEventRecord = { id: randomUUID(), venueId: v.id, title: 'Piquenique', description: null, kind: 'OTHER', isFree: true, imageUrl: null, tags: [], startsAt: at(2 * H), endsAt: at(5 * H), isSample: true };
        await h.places.createEvent(e);
        return { ana, bia, caio, e, v };
      };
      const meetup = (organizerId: string, conversationId: string, eventId: string, guests: string[]): MeetupRecord => ({
        id: randomUUID(), organizerId, conversationId, eventId, eventPostId: null, title: 'Piquenique', startsAt: at(2 * H), endsAt: at(5 * H), status: 'ACTIVE', createdAt: at(0),
        participants: [{ userId: organizerId, status: 'CONFIRMED', respondedAt: at(0) }, ...guests.map((userId) => ({ userId, status: 'INVITED' as const, respondedAt: null }))],
      });

      it('grupo começa só com quem organiza e cada aceite entra (sem repetir)', async () => {
        const { ana, bia, caio } = await setup();
        const g = await h.conversations.createGroup({ id: randomUUID(), name: 'Grupo da fofoca', ownerId: ana, now: at(1) });
        assert.equal(g.type, 'GROUP');
        assert.equal(g.name, 'Grupo da fofoca');
        assert.equal(g.ownerId, ana);
        assert.equal(g.directKey, null);
        assert.deepEqual(await h.conversations.participantIds(g.id), [ana]);
        await h.conversations.addParticipant(g.id, bia, at(2));
        await h.conversations.addParticipant(g.id, bia, at(3));
        assert.deepEqual([...(await h.conversations.participantIds(g.id))!].sort(), [ana, bia].sort());
        assert.deepEqual(await h.conversations.findById(g.id), g);
        assert.equal((await h.conversations.listForUser(caio)).length, 0);
        const mine = await h.conversations.listForUser(bia);
        assert.equal(mine.length, 1);
        assert.equal(mine[0]!.conversation.name, 'Grupo da fofoca');
        assert.equal(mine[0]!.participantIds.length, 2);
        await h.conversations.addMessage({ id: randomUUID(), conversationId: g.id, senderId: ana, kind: 'TEXT', body: 'oi grupo', suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: at(4) });
        assert.equal((await h.conversations.listForUser(bia))[0]!.unread, 1);
      });

      it('encontro: criar, ler, responder uma vez, contar e listar por conversa', async () => {
        const { ana, bia, caio, e } = await setup();
        const g = await h.conversations.createGroup({ id: randomUUID(), name: 'G', ownerId: ana, now: at(1) });
        const m = meetup(ana, g.id, e.id, [bia, caio]);
        await h.meetups.create(m);
        const found = (await h.meetups.find(m.id))!;
        assert.equal(found.organizerId, ana);
        assert.equal(found.eventId, e.id);
        assert.deepEqual(found.startsAt, at(2 * H));
        assert.deepEqual(found.participants.map((p) => [p.userId, p.status]).sort(), [[ana, 'CONFIRMED'], [bia, 'INVITED'], [caio, 'INVITED']].sort());
        assert.equal(await h.meetups.find(randomUUID()), undefined);
        assert.equal(await h.meetups.find('nao-e-uuid'), undefined);
        assert.equal(await h.meetups.respond(m.id, bia, 'CONFIRMED', at(10)), true);
        assert.equal(await h.meetups.respond(m.id, bia, 'DECLINED', at(11)), false, 'só uma resposta');
        assert.equal(await h.meetups.respond(m.id, ana, 'DECLINED', at(11)), false, 'quem organiza não responde');
        assert.equal(await h.meetups.respond(m.id, randomUUID(), 'CONFIRMED', at(11)), false);
        assert.equal(await h.meetups.respond(m.id, caio, 'DECLINED', at(12)), true);
        const after = (await h.meetups.find(m.id))!;
        assert.equal(after.participants.find((p) => p.userId === bia)!.status, 'CONFIRMED');
        assert.deepEqual(after.participants.find((p) => p.userId === bia)!.respondedAt, at(10));
        assert.equal(after.participants.find((p) => p.userId === caio)!.status, 'DECLINED');
        assert.deepEqual((await h.meetups.listForConversation(g.id)).map((x) => x.id), [m.id]);
        assert.deepEqual(await h.meetups.listForConversation(randomUUID()), []);
        assert.equal(await h.meetups.countCreatedSince(ana, at(0)), 1);
        assert.equal(await h.meetups.countCreatedSince(ana, at(5)), 0);
        assert.equal(await h.meetups.countCreatedSince(bia, at(0)), 0);
        await h.meetups.remove(m.id);
        assert.equal(await h.meetups.find(m.id), undefined, 'apagado some');
        assert.deepEqual(await h.meetups.listForUser(bia, 10), []);
        await h.meetups.remove(randomUUID());
        await h.meetups.remove('nao-e-uuid');
      });

      it('mensagem de encontro guarda o id e volta na leitura', async () => {
        const { ana, bia, e } = await setup();
        const c = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(0));
        const m = meetup(ana, c.id, e.id, [bia]);
        await h.meetups.create(m);
        await h.conversations.addMessage({ id: randomUUID(), conversationId: c.id, senderId: ana, kind: 'MEETUP', body: 'Encontro: Piquenique', suggestion: null, response: null, respondedAt: null, meetupId: m.id, createdAt: at(1) });
        const [got] = await h.conversations.listMessages(c.id, 10);
        assert.equal(got!.kind, 'MEETUP');
        assert.equal(got!.meetupId, m.id);
        assert.equal(got!.suggestion, null);
      });

      it('gestão do grupo: remover, mudar nome/foto/dono, ordem de entrada e mensagens sem certos remetentes', async () => {
        const { ana, bia, caio } = await setup();
        const g = await h.conversations.createGroup({ id: randomUUID(), name: 'G', ownerId: ana, now: at(1) });
        await h.conversations.addParticipant(g.id, caio, at(2));
        await h.conversations.addParticipant(g.id, bia, at(3));
        assert.deepEqual(await h.conversations.participantIds(g.id), [ana, caio, bia], 'ordem de entrada');
        // Administradores: só membros viram admin; o dono não; sair ou virar dono limpa o papel.
        assert.deepEqual(await h.conversations.adminIds(g.id), []);
        await h.conversations.setAdmin(g.id, bia, true);
        await h.conversations.setAdmin(g.id, ana, true);
        assert.deepEqual(await h.conversations.adminIds(g.id), [bia], 'o dono não vira admin');
        await h.conversations.setAdmin(g.id, bia, false);
        assert.deepEqual(await h.conversations.adminIds(g.id), []);
        await h.conversations.setAdmin(g.id, caio, true);
        await h.conversations.updateGroup(g.id, { ownerId: caio });
        assert.deepEqual(await h.conversations.adminIds(g.id), [], 'quem vira dono deixa de ser admin');
        await h.conversations.updateGroup(g.id, { ownerId: ana });
        await h.conversations.updateGroup(g.id, { name: 'Novo', imageUrl: 'data:image/jpeg;base64,/9j/4A==', ownerId: caio });
        const got = (await h.conversations.findById(g.id))!;
        assert.equal(got.name, 'Novo');
        assert.equal(got.imageUrl, 'data:image/jpeg;base64,/9j/4A==');
        assert.equal(got.ownerId, caio);
        await h.conversations.updateGroup(g.id, { imageUrl: null });
        assert.equal((await h.conversations.findById(g.id))!.imageUrl, null);
        const msg = (senderId: string, body: string, s: number): MessageRecord => ({ id: randomUUID(), conversationId: g.id, senderId, kind: 'TEXT', body, suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: at(s) });
        await h.conversations.addMessage(msg(ana, 'a', 10));
        await h.conversations.addMessage(msg(caio, 'c', 11));
        await h.conversations.addMessage({ ...msg(caio, 'Caio saiu', 12), kind: 'SYSTEM' });
        assert.deepEqual((await h.conversations.listMessages(g.id, 10)).map((m) => m.body), ['a', 'c', 'Caio saiu']);
        assert.deepEqual((await h.conversations.listMessages(g.id, 10, undefined, [caio])).map((m) => m.body), ['a']);
        const summary = (await h.conversations.listForUser(bia, [caio])).find((x) => x.conversation.id === g.id)!;
        assert.equal(summary.lastMessage?.body, 'a');
        assert.equal(summary.unread, 1);
        assert.equal((await h.conversations.listForUser(bia)).find((x) => x.conversation.id === g.id)!.unread, 3);
        await h.conversations.removeParticipant(g.id, caio);
        await h.conversations.removeParticipant(g.id, caio);
        assert.deepEqual(await h.conversations.participantIds(g.id), [ana, bia]);
        assert.equal((await h.conversations.listForUser(caio)).length, 0);
      });

      it('apagar grupo: leva conversa, mensagens e membros; não mexe em conversa 1 a 1', async () => {
        const { ana, bia, caio } = await setup();
        const g = await h.conversations.createGroup({ id: randomUUID(), name: 'G', ownerId: ana, now: at(1) });
        await h.conversations.addParticipant(g.id, bia, at(2));
        await h.conversations.addMessage({ id: randomUUID(), conversationId: g.id, senderId: bia, kind: 'TEXT', body: 'oi', suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: at(3) });
        await h.conversations.setCleared(g.id, bia, at(4));
        const direct = await h.conversations.getOrCreateDirect(ana, caio, randomUUID(), at(0));
        await h.conversations.deleteGroup(direct.id);
        assert.ok((await h.conversations.listForUser(ana)).some((x) => x.conversation.id === direct.id), 'a 1 a 1 continua');
        await h.conversations.deleteGroup(g.id);
        await h.conversations.deleteGroup(g.id);
        for (const u of [ana, bia]) assert.equal((await h.conversations.listForUser(u)).some((x) => x.conversation.id === g.id), false);
        assert.deepEqual(await h.conversations.listMessages(g.id, 10), []);
        assert.deepEqual((await h.conversations.participantIds(g.id)) ?? [], []);
      });

      it('grupo de amigos: convites, sair guardando o histórico, excluir e eventos do grupo', async () => {
        const { ana, bia, caio } = await setup();
        const g = await h.conversations.createGroup({ id: randomUUID(), name: 'Turma', ownerId: ana, now: at(1), community: true });
        assert.equal(g.community, true);
        assert.equal((await h.conversations.findById(g.id))?.community, true);
        assert.equal(await h.conversations.addGroupInvite(g.id, bia, ana, at(2), false), true);
        assert.equal(await h.conversations.addGroupInvite(g.id, bia, ana, at(3), true), false, 'o primeiro convite vale');
        await h.conversations.addGroupInvite(g.id, caio, ana, at(4), true);
        assert.deepEqual((await h.conversations.listGroupInvites(g.id)).map((i) => [i.userId, i.invitedById, i.shareHistory]), [[bia, ana, false], [caio, ana, true]]);
        assert.deepEqual((await h.conversations.listGroupInvitesForUser(bia)).map((i) => i.conversationId), [g.id]);
        assert.equal(await h.conversations.removeGroupInvite(g.id, caio), true);
        assert.equal(await h.conversations.removeGroupInvite(g.id, caio), false);
        assert.deepEqual(await h.conversations.listGroupInvitesForUser(caio), []);

        await h.conversations.addParticipant(g.id, bia, at(5));
        await h.conversations.addMessage({ id: randomUUID(), conversationId: g.id, senderId: ana, kind: 'TEXT', body: 'antes', suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: at(6) });
        await h.conversations.markLeft(g.id, bia, at(7));
        await h.conversations.addMessage({ id: randomUUID(), conversationId: g.id, senderId: ana, kind: 'TEXT', body: 'depois', suggestion: null, response: null, respondedAt: null, meetupId: null, createdAt: at(8) });
        assert.deepEqual(await h.conversations.participantIds(g.id), [ana], 'quem saiu não é mais membro');
        assert.equal((await h.conversations.leftAt(g.id, bia))?.getTime(), at(7).getTime());
        assert.equal(await h.conversations.leftAt(g.id, ana), null);
        const mine = (await h.conversations.listForUser(bia)).find((x) => x.conversation.id === g.id)!;
        assert.equal(mine.leftAt?.getTime(), at(7).getTime(), 'continua na lista de quem saiu');
        assert.equal(mine.lastMessage?.body, 'antes', 'só até sair');
        assert.equal(mine.unread, 1);
        assert.deepEqual(mine.participantIds, [ana]);
        assert.deepEqual((await h.conversations.listReads(g.id)).map((r) => r.userId), [ana]);
        assert.equal((await h.conversations.listForUser(ana)).find((x) => x.conversation.id === g.id)?.participantIds.length, 1);
        // Voltar (convite aceito de novo): é membro outra vez.
        await h.conversations.addParticipant(g.id, bia, at(9));
        assert.equal(await h.conversations.leftAt(g.id, bia), null);
        assert.equal((await h.conversations.listForUser(bia)).find((x) => x.conversation.id === g.id)?.leftAt ?? null, null);
        // Excluir só vale para quem saiu; sem ninguém, o grupo some.
        await h.conversations.forget(g.id, bia);
        assert.ok((await h.conversations.participantIds(g.id))?.includes(bia), 'membro não é excluído por aqui');
        await h.conversations.markLeft(g.id, bia, at(10));
        await h.conversations.markLeft(g.id, ana, at(10));
        await h.conversations.forget(g.id, bia);
        assert.equal((await h.conversations.listForUser(bia)).some((x) => x.conversation.id === g.id), false);
        assert.ok(await h.conversations.findById(g.id), 'ana ainda guarda o histórico');
        await h.conversations.forget(g.id, ana);
        assert.equal(await h.conversations.findById(g.id), undefined);

        // Eventos criados no grupo.
        const g2 = await h.conversations.createGroup({ id: randomUUID(), name: 'Vôlei', ownerId: ana, now: at(20), community: true });
        const p1 = randomUUID();
        const p2 = randomUUID();
        await h.posts.create({ id: p1, authorId: ana, caption: null, placeName: null, placeAddress: null, eventTitle: 'Treino', eventStartsAt: at(100), eventEndsAt: at(101), eventKind: 'OTHER', eventPrivate: true, archivedAt: null, editedAt: null, createdAt: at(21), originGroupId: g2.id }, []);
        await h.posts.create({ id: p2, authorId: ana, caption: null, placeName: null, placeAddress: null, eventTitle: 'Jogo', eventStartsAt: at(200), eventEndsAt: at(201), eventKind: 'OTHER', eventPrivate: true, archivedAt: null, editedAt: null, createdAt: at(22), originGroupId: g2.id }, []);
        assert.deepEqual((await h.posts.listByOriginGroup(g2.id)).map((r) => r.post.id), [p2, p1]);
        assert.equal((await h.posts.findById(p1))?.post.originGroupId, g2.id);
        assert.deepEqual(await h.posts.listByOriginGroup(randomUUID()), []);
      });

      it('encontro: convidar de novo, mudar título/estado e sair dos encontros do grupo', async () => {
        const { ana, bia, caio, e } = await setup();
        const g = await h.conversations.createGroup({ id: randomUUID(), name: 'G', ownerId: ana, now: at(1) });
        const m = meetup(ana, g.id, e.id, [bia]);
        await h.meetups.create(m);
        await h.meetups.respond(m.id, bia, 'CONFIRMED', at(5));
        assert.deepEqual(await h.meetups.invite(m.id, [bia, caio]), [caio], 'quem já confirmou fica como está');
        await h.meetups.respond(m.id, caio, 'DECLINED', at(6));
        assert.deepEqual(await h.meetups.invite(m.id, [caio]), [caio], 'quem recusou volta a ser convidado');
        assert.equal((await h.meetups.find(m.id))!.participants.find((p) => p.userId === caio)!.status, 'INVITED');
        await h.meetups.update(m.id, { title: 'Outro nome', status: 'CANCELLED' });
        const after = (await h.meetups.find(m.id))!;
        assert.equal(after.title, 'Outro nome');
        assert.equal(after.status, 'CANCELLED');
        await h.meetups.update(m.id, { status: 'ACTIVE' });
        assert.equal((await h.meetups.find(m.id))!.status, 'ACTIVE');
        await h.meetups.declineAllFor(g.id, bia, at(8));
        await h.meetups.declineAllFor(g.id, ana, at(8));
        const final = (await h.meetups.find(m.id))!;
        assert.equal(final.participants.find((p) => p.userId === bia)!.status, 'DECLINED');
        assert.equal(final.participants.find((p) => p.userId === ana)!.status, 'CONFIRMED', 'quem organiza continua');
        assert.equal(final.participants.find((p) => p.userId === caio)!.status, 'INVITED');
      });

      it('avisos: criar, listar do mais novo ao mais antigo, contar, juntar por chave e marcar como lido', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const n = (id: string, userId: string, s: number, dedupeKey: string | null = null) => ({ id, userId, type: 'MESSAGE' as const, title: 'T' + id.slice(-1), body: 'B', url: '/conversas', dedupeKey, readAt: null, createdAt: at(s) });
        const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004'];
        await h.notifications.create(n(ids[0]!, ana, 1, 'k1'));
        await h.notifications.create(n(ids[1]!, ana, 2));
        await h.notifications.create(n(ids[2]!, ana, 3, 'k2'));
        await h.notifications.create(n(ids[3]!, bia, 4, 'k1'));
        assert.deepEqual((await h.notifications.listForUser(ana, 10)).map((x) => x.id), [ids[2], ids[1], ids[0]]);
        assert.equal((await h.notifications.listForUser(ana, 2)).length, 2);
        assert.equal((await h.notifications.listForUser(ana, 10))[0]!.dedupeKey, 'k2');
        assert.equal(await h.notifications.unreadCount(ana), 3);
        assert.equal(await h.notifications.hasUnread(ana, 'k1'), true);
        assert.equal(await h.notifications.hasUnread(ana, 'k9'), false);
        assert.deepEqual(await h.notifications.getMuteSettings(ana), { all: false, chats: false, events: false, nudges: false }, 'padrão: nada silenciado');
        await h.notifications.setMuteSettings(ana, { all: false, chats: true, events: false, nudges: false }, at(9));
        await h.notifications.setMuteSettings(ana, { all: false, chats: true, events: true, nudges: false }, at(9));
        assert.deepEqual(await h.notifications.getMuteSettings(ana), { all: false, chats: true, events: true, nudges: false });
        assert.deepEqual(await h.notifications.getMuteSettings(bia), { all: false, chats: false, events: false, nudges: false }, 'é de cada pessoa');
        assert.equal((await h.notifications.getEventReminderSettings([ana, bia])).size, 0, 'lembretes: quem nunca mexeu segue o padrão');
        await h.notifications.setEventReminderSettings(ana, { reminders: ['1d', '30m'], timeZone: 'America/Manaus' }, at(9));
        await h.notifications.setEventReminderSettings(bia, { reminders: [], timeZone: null }, at(9));
        const reminderSettings = await h.notifications.getEventReminderSettings([ana, bia]);
        assert.deepEqual(reminderSettings.get(ana), { reminders: ['1d', '30m'], timeZone: 'America/Manaus' });
        assert.deepEqual(reminderSettings.get(bia), { reminders: [], timeZone: null }, 'lista vazia: nenhum lembrete');
        await h.notifications.setEventReminderSettings(ana, { reminders: null, timeZone: 'America/Manaus' }, at(9));
        assert.deepEqual((await h.notifications.getEventReminderSettings([ana])).get(ana), { reminders: null, timeZone: 'America/Manaus' }, 'volta ao padrão e guarda o fuso');
        assert.deepEqual(await h.notifications.getMuteSettings(ana), { all: false, chats: true, events: true, nudges: false }, 'não mexe no silenciar');
        assert.equal(await h.notifications.markRead(ana, at(10), [ids[0]!, ids[3]!]), 1, 'só marca o que é da pessoa');
        assert.equal(await h.notifications.hasUnread(ana, 'k1'), false, 'lido não segura novos avisos');
        assert.equal(await h.notifications.hasUnread(bia, 'k1'), true);
        assert.equal((await h.notifications.listForUser(ana, 10)).find((x) => x.id === ids[0])!.readAt?.getTime(), at(10).getTime());
        assert.equal(await h.notifications.markRead(ana, at(11)), 2);
        assert.equal(await h.notifications.unreadCount(ana), 0);
        assert.equal(await h.notifications.markRead(ana, at(12)), 0);
        const e = (id: string, userId: string, url: string) => ({ ...n(id, userId, 13), type: 'EVENT_REMINDER' as const, url });
        const ev = '00000000-0000-4000-8000-0000000000e1';
        await h.notifications.create(e('00000000-0000-4000-8000-000000000011', ana, `/eventos/${ev}`));
        await h.notifications.create(e('00000000-0000-4000-8000-000000000012', bia, `/eventos/${ev}?aba=album&foi=1`));
        await h.notifications.create(e('00000000-0000-4000-8000-000000000013', bia, `/posts/${ev}?comentarios=1`));
        await h.notifications.create(e('00000000-0000-4000-8000-000000000014', bia, `/eventos/${ev}0`));
        assert.equal(await h.notifications.deleteByPaths([`/eventos/${ev}`, `/posts/${ev}`]), 3, 'apaga de todo mundo os avisos que levam ao evento');
        assert.deepEqual((await h.notifications.listForUser(bia, 10)).map((x) => x.url).filter((u) => u.includes(ev)), [`/eventos/${ev}0`], 'outra página com o mesmo começo fica');
        assert.equal(await h.notifications.deleteByPaths([]), 0);
      });

      it('inscrições de push: uma por endpoint, troca de dono, remoção por dono', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const sub = (userId: string, endpoint: string, s: number) => ({ userId, endpoint, p256dh: 'pk', auth: 'au', createdAt: at(s) });
        await h.pushSubscriptions.upsert(sub(ana, 'https://p/1', 1));
        await h.pushSubscriptions.upsert(sub(ana, 'https://p/2', 2));
        await h.pushSubscriptions.upsert({ ...sub(ana, 'https://p/1', 9), p256dh: 'novo' });
        const list = await h.pushSubscriptions.listForUser(ana);
        assert.deepEqual(list.map((x) => x.endpoint), ['https://p/1', 'https://p/2']);
        assert.equal(list[0]!.p256dh, 'novo');
        await h.pushSubscriptions.upsert(sub(bia, 'https://p/1', 10));
        assert.deepEqual((await h.pushSubscriptions.listForUser(ana)).map((x) => x.endpoint), ['https://p/2'], 'o aparelho passa para quem entrou por último');
        await h.pushSubscriptions.remove('https://p/1', ana);
        assert.equal((await h.pushSubscriptions.listForUser(bia)).length, 1, 'outra pessoa não remove');
        await h.pushSubscriptions.remove('https://p/1', bia);
        assert.equal((await h.pushSubscriptions.listForUser(bia)).length, 0);
        await h.pushSubscriptions.remove('https://p/2');
        assert.equal((await h.pushSubscriptions.listForUser(ana)).length, 0);
      });

      it('perfil: foto guardada, trocada e removida; eventos postados com contagem e paginação', async () => {
        const { ana, bia, e } = await setup();
        assert.equal(await h.users.findPhoto(ana), undefined);
        await h.users.setPhoto(ana, { mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), updatedAt: at(1) });
        const got = (await h.users.findPhoto(ana))!;
        assert.equal(got.mime, 'image/jpeg');
        assert.deepEqual([...got.data], [0xff, 0xd8, 0xff, 1, 2, 3]);
        await h.users.setPhoto(ana, { mime: 'image/png', data: new Uint8Array([9, 9]), updatedAt: at(2) });
        assert.equal((await h.users.findPhoto(ana))!.mime, 'image/png');
        assert.equal(await h.users.findPhoto(bia), undefined, 'foto é de cada pessoa');
        await h.users.setPhoto(ana, null);
        assert.equal(await h.users.findPhoto(ana), undefined);
        await h.users.setPhoto(ana, null);

        const e2: PlaceEventRecord = { ...e, id: randomUUID(), title: 'Outro' };
        const e3: PlaceEventRecord = { ...e, id: randomUUID(), title: 'Mais um' };
        await h.places.createEvent(e2);
        await h.places.createEvent(e3);
        assert.equal(await h.profileEvents.add(ana, e.id, at(10)), true);
        assert.equal(await h.profileEvents.add(ana, e.id, at(11)), false, 'já postado');
        await h.profileEvents.add(ana, e2.id, at(12));
        await h.profileEvents.add(ana, e3.id, at(13));
        await h.profileEvents.add(bia, e.id, at(14));
        assert.equal(await h.profileEvents.count(ana), 3);
        assert.equal(await h.profileEvents.has(ana, e.id), true);
        assert.equal(await h.profileEvents.has(bia, e2.id), false);
        assert.deepEqual((await h.profileEvents.list(ana, { limit: 10, offset: 0 })).map((r) => r.eventId), [e3.id, e2.id, e.id], 'mais recente primeiro');
        assert.deepEqual((await h.profileEvents.list(ana, { limit: 1, offset: 1 })).map((r) => r.eventId), [e2.id]);
        assert.deepEqual((await h.profileEvents.listPlaceReposts([ana, bia], 10)).map((r) => [r.userId, r.eventId]), [[bia, e.id], [ana, e3.id], [ana, e2.id], [ana, e.id]], 'eventos de local de várias pessoas, mais recente primeiro');
        assert.deepEqual((await h.profileEvents.listPlaceReposts([bia], 10)).map((r) => r.eventId), [e.id]);
        assert.equal((await h.profileEvents.listPlaceReposts([ana, bia], 2)).length, 2);
        assert.deepEqual(await h.profileEvents.listPlaceReposts([], 10), []);
        assert.equal(await h.profileEvents.remove(ana, e2.id), true);
        assert.equal(await h.profileEvents.remove(ana, e2.id), false);
        assert.equal(await h.profileEvents.count(ana), 2);

        // Evento criado por outra pessoa e repostado no perfil.
        const postId = randomUUID();
        await h.posts.create({ id: postId, authorId: bia, caption: null, placeName: 'Praça', placeAddress: null, eventTitle: 'Corrida', eventStartsAt: at(100), eventEndsAt: at(103), eventKind: 'OTHER', eventPrivate: true, archivedAt: null, editedAt: null, createdAt: at(1) }, []);
        assert.equal((await h.posts.findById(postId))?.post.eventPrivate, true);
        assert.equal(await h.profileEvents.addPost(ana, postId, at(20)), true);
        assert.equal(await h.profileEvents.addPost(ana, postId, at(21)), false);
        assert.equal(await h.profileEvents.hasPost(ana, postId), true);
        assert.equal(await h.profileEvents.hasPost(bia, postId), false);
        assert.equal(await h.profileEvents.count(ana), 3);
        const mixed = await h.profileEvents.list(ana, { limit: 10, offset: 0 });
        assert.equal(mixed[0]!.eventId, postId, 'o repost mais recente vem primeiro');
        assert.equal(mixed[0]!.postId, postId);
        assert.equal(mixed.length, 3);
        await h.profileEvents.addPost(bia, postId, at(22));
        assert.deepEqual((await h.profileEvents.listPostReposts([ana, bia], 10)).map((r) => [r.userId, r.postId]), [[bia, postId], [ana, postId]], 'reposts de várias pessoas, mais recente primeiro');
        assert.deepEqual((await h.profileEvents.listPostReposts([ana, bia], 1)).map((r) => r.userId), [bia]);
        assert.deepEqual(await h.profileEvents.listPostReposts([], 10), []);
        assert.equal((await h.profileEvents.listPostReposts([ana], 10))[0]!.createdAt.getTime(), at(20).getTime());
        await h.profileEvents.removePost(bia, postId);
        assert.deepEqual(await h.posts.hiddenAmong(ana, [postId]), []);
        await h.posts.hide(postId, ana);
        assert.deepEqual(await h.posts.hiddenAmong(ana, [postId, randomUUID()]), [postId]);
        assert.deepEqual(await h.posts.hiddenAmong(bia, [postId]), []);
        assert.equal(await h.profileEvents.removePost(ana, postId), true);
        assert.equal(await h.profileEvents.count(ana), 2);

        // Cartão do evento numa conversa: quem está nela tem acesso; quem não está, não.
        const convo = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(30));
        await h.conversations.addMessage({ id: randomUUID(), conversationId: convo.id, senderId: bia, kind: 'EVENT', body: 'Evento: Corrida', suggestion: null, response: null, respondedAt: null, meetupId: null, eventId: null, postEventId: postId, createdAt: at(31) });
        assert.equal(await h.conversations.hasPostEventAccess(ana, postId), true);
        const stranger = await newUser('estranho');
        assert.equal(await h.conversations.hasPostEventAccess(stranger, postId), false);
      });

      it('posts: criar com fotos enviadas e do lugar, listar por autores, contar, apagar só do autor', async () => {
        const { ana, bia } = await setup();
        const mk = (authorId: string, n: number, id = randomUUID()) => {
          const postId = id;
          return {
            post: { id: postId, authorId, caption: n === 1 ? null : `legenda ${n}`, placeName: null, placeAddress: null, eventTitle: null, eventStartsAt: null, eventEndsAt: null, eventKind: 'OTHER' as const, archivedAt: null, editedAt: null, createdAt: at(n) },
            images: [
              { id: randomUUID(), postId, position: 0, mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, n]), placePhotoRef: null, placePhotoAuthor: null },
              { id: randomUUID(), postId, position: 1, mime: null, data: null, placePhotoRef: 'places/x/photos/y', placePhotoAuthor: 'Maria' },
            ],
          };
        };
        const p1 = mk(ana, 1), p2 = mk(ana, 2), p3 = mk(bia, 3);
        for (const p of [p1, p2, p3]) await h.posts.create(p.post, p.images);
        const found = (await h.posts.findById(p1.post.id))!;
        assert.equal(found.post.caption, null);
        assert.deepEqual(found.images.map((i) => [i.position, i.isUpload, i.placePhotoRef, i.placePhotoAuthor]), [[0, true, null, null], [1, false, 'places/x/photos/y', 'Maria']]);
        assert.equal(await h.posts.findById(randomUUID()), undefined);
        assert.deepEqual((await h.posts.listFor([ana], [], { limit: 10, offset: 0 })).map((r) => r.post.id), [p2.post.id, p1.post.id], 'mais recente primeiro');
        assert.deepEqual((await h.posts.listFor([ana, bia], [], { limit: 10, offset: 0 })).map((r) => r.post.id), [p3.post.id, p2.post.id, p1.post.id]);
        assert.deepEqual((await h.posts.listFor([ana, bia], [], { limit: 1, offset: 1 })).map((r) => r.post.id), [p2.post.id]);
        assert.deepEqual(await h.posts.listFor([], [], { limit: 10, offset: 0 }), []);
        assert.equal(await h.posts.countFor(ana), 2);
        const img = (await h.posts.findImage(p1.images[0]!.id))!;
        assert.equal(img.mime, 'image/jpeg');
        assert.deepEqual([...img.data], [0xff, 0xd8, 0xff, 1]);
        assert.equal(await h.posts.findImage(p1.images[1]!.id), undefined, 'foto do lugar não tem bytes');
        // marcações: pendente não conta; aceita entra em listFor/countFor da pessoa marcada
        await h.posts.createTags(p2.post.id, [bia], at(20));
        await h.posts.createTags(p2.post.id, [bia], at(21));
        assert.deepEqual((await h.posts.tagsFor([p2.post.id])).map((t) => [t.userId, t.status]), [[bia, 'PENDING']], 'idempotente');
        assert.deepEqual((await h.posts.listPendingTags(bia, { limit: 10, offset: 0 })).map((r) => r.post.id), [p2.post.id]);
        assert.equal(await h.posts.countFor(bia), 1, 'pendente não conta');
        assert.equal(await h.posts.respondTag(p2.post.id, bia, 'ACCEPTED'), true);
        assert.equal(await h.posts.respondTag(p2.post.id, randomUUID(), 'ACCEPTED'), false, 'só marcado responde');
        assert.equal(await h.posts.countFor(bia), 2);
        assert.deepEqual((await h.posts.listFor([], [bia], { limit: 10, offset: 0 })).map((r) => r.post.id), [p2.post.id]);
        assert.deepEqual((await h.posts.listFor([bia], [bia], { limit: 10, offset: 0 })).map((r) => r.post.id), [p3.post.id, p2.post.id], 'sem repetir');
        assert.equal((await h.posts.listPendingTags(bia, { limit: 10, offset: 0 })).length, 0);
        await h.posts.respondTag(p2.post.id, bia, 'DECLINED');
        assert.equal(await h.posts.countFor(bia), 1, 'recusada sai');
        // ponto numa foto (como no álbum): põe, tira e apaga a marcação
        const spotImg = p2.images[0]!.id;
        assert.equal(await h.posts.setTagSpot(p2.post.id, bia, { imageId: spotImg, x: 0.25, y: 0.75 }), true);
        assert.deepEqual((await h.posts.tagsFor([p2.post.id]))[0]!.spot, { imageId: spotImg, x: 0.25, y: 0.75 });
        assert.equal(await h.posts.setTagSpot(p2.post.id, randomUUID(), { imageId: spotImg, x: 0.5, y: 0.5 }), false, 'sem marcação, sem ponto');
        assert.equal(await h.posts.setTagSpot(p2.post.id, bia, null), true);
        assert.equal((await h.posts.tagsFor([p2.post.id]))[0]!.spot ?? null, null);
        assert.equal(await h.posts.removeTag(p2.post.id, bia), true);
        assert.equal(await h.posts.removeTag(p2.post.id, bia), false);
        assert.deepEqual(await h.posts.tagsFor([p2.post.id]), []);
        await h.posts.createTags(p2.post.id, [bia], at(22));
        await h.posts.respondTag(p2.post.id, bia, 'DECLINED');
        assert.equal(await h.posts.delete(p1.post.id, bia), false, 'só o autor apaga');
        assert.equal(await h.posts.delete(p1.post.id, ana), true);
        assert.equal(await h.posts.delete(p1.post.id, ana), false);
        assert.equal(await h.posts.findImage(p1.images[0]!.id), undefined, 'as fotos vão junto');
        assert.equal(await h.posts.countFor(ana), 1);
      });

      it('posts: curtir, comentar, denunciar, esconder, editar, ajustar foto e arquivar', async () => {
        const { ana, bia } = await setup();
        const postId = randomUUID();
        const imgId = randomUUID();
        const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
        await h.posts.create(
          { id: postId, authorId: ana, caption: 'a', placeName: null, placeAddress: null, eventTitle: null, eventStartsAt: null, eventEndsAt: null, eventKind: 'OTHER' as const, archivedAt: null, editedAt: null, createdAt: at(1) },
          [{ id: imgId, postId, position: 0, mime: 'image/jpeg', data: jpeg, placePhotoRef: null, placePhotoAuthor: null }],
        );
        const page = { limit: 10, offset: 0 };
        // curtidas
        await h.posts.like(postId, bia, at(2));
        await h.posts.like(postId, bia, at(3));
        await h.posts.like(postId, ana, at(4));
        assert.deepEqual(await h.posts.likeStats([postId], bia), [{ postId, count: 2, liked: true }]);
        assert.deepEqual(await h.posts.listLikers(postId, page), [ana, bia]);
        assert.deepEqual(await h.posts.listLikers(postId, { limit: 1, offset: 1 }), [bia]);
        await h.posts.unlike(postId, bia);
        assert.deepEqual(await h.posts.likeStats([postId], bia), [{ postId, count: 1, liked: false }]);
        // comentários
        const c1 = { id: randomUUID(), postId, authorId: bia, body: 'primeiro', createdAt: at(5) };
        const c2 = { id: randomUUID(), postId, authorId: ana, body: 'segundo', createdAt: at(6) };
        await h.posts.addComment(c2);
        await h.posts.addComment(c1);
        assert.deepEqual((await h.posts.listComments(postId, page)).map((c) => c.body), ['primeiro', 'segundo'], 'mais antigo primeiro');
        assert.deepEqual((await h.posts.listComments(postId, { limit: 1, offset: 1 })).map((c) => c.body), ['segundo']);
        assert.equal((await h.posts.findComment(c1.id))?.authorId, bia);
        assert.deepEqual(await h.posts.commentCounts([postId]), [{ postId, count: 2 }]);
        // curtidas de comentário: sem duplicar, contagem e "eu curti"
        await h.posts.likeComment(c1.id, ana, at(5));
        await h.posts.likeComment(c1.id, ana, at(5));
        await h.posts.likeComment(c1.id, bia, at(5));
        const byId = (rows: { commentId: string; count: number; liked: boolean }[], id: string) => rows.find((r) => r.commentId === id);
        const stats = await h.posts.commentLikeStats([c1.id, c2.id], ana);
        assert.deepEqual([byId(stats, c1.id)?.count, byId(stats, c1.id)?.liked], [2, true]);
        assert.deepEqual([byId(stats, c2.id)?.count ?? 0, byId(stats, c2.id)?.liked ?? false], [0, false]);
        await h.posts.unlikeComment(c1.id, ana);
        assert.deepEqual([byId(await h.posts.commentLikeStats([c1.id], ana), c1.id)?.count, byId(await h.posts.commentLikeStats([c1.id], ana), c1.id)?.liked], [1, false]);
        await h.posts.deleteComment(c1.id);
        assert.equal(await h.posts.findComment(c1.id), undefined);
        assert.equal((await h.posts.commentLikeStats([c1.id], bia)).filter((r) => r.count > 0).length, 0, 'curtidas saem junto');
        // denúncia: uma por pessoa
        await h.posts.report({ id: randomUUID(), postId, reporterId: bia, reason: 'SPAM', details: null, createdAt: at(7) });
        await h.posts.report({ id: randomUUID(), postId, reporterId: bia, reason: 'OTHER', details: 'x', createdAt: at(8) });
        // "não tenho interesse"
        assert.equal((await h.posts.listFor([ana], [], page, undefined, { hideFor: bia })).length, 1);
        await h.posts.hide(postId, bia);
        await h.posts.hide(postId, bia);
        assert.equal((await h.posts.listFor([ana], [], page, undefined, { hideFor: bia })).length, 0, 'some para quem escondeu');
        assert.equal((await h.posts.listFor([ana], [], page, undefined, { hideFor: ana })).length, 1, 'e só para ela');
        assert.equal((await h.posts.listFor([ana], [], page)).length, 1, 'perfil sem filtro de escondidos');
        // editar
        const patch = { caption: 'novo', placeName: 'Bar', placeAddress: null, eventTitle: 'Show', eventStartsAt: at(30), eventEndsAt: at(40), eventKind: 'SPORT' as const, editedAt: at(9) };
        assert.equal(await h.posts.update(postId, bia, patch), false, 'só o autor edita');
        assert.equal(await h.posts.update(postId, ana, patch), true);
        const edited = (await h.posts.findById(postId))!.post;
        assert.deepEqual([edited.caption, edited.placeName, edited.eventTitle, edited.editedAt?.getTime()], ['novo', 'Bar', 'Show', at(9).getTime()]);
        // ajustar foto
        assert.equal(await h.posts.replaceImage(postId, randomUUID(), randomUUID(), 'image/jpeg', jpeg), false);
        assert.equal(await h.posts.replaceImage(randomUUID(), imgId, randomUUID(), 'image/jpeg', jpeg), false, 'foto de outro post não vale');
        const newImg = randomUUID();
        assert.equal(await h.posts.replaceImage(postId, imgId, newImg, 'image/png', new Uint8Array([9, 9, 9])), true);
        assert.equal(await h.posts.findImage(imgId), undefined, 'o endereço antigo deixa de existir');
        const swapped = (await h.posts.findImage(newImg))!;
        assert.deepEqual([swapped.mime, Array.from(swapped.data)], ['image/png', [9, 9, 9]]);
        assert.deepEqual((await h.posts.findById(postId))!.images.map((i) => i.id), [newImg], 'continua na mesma posição');
        // vídeo no item da foto
        assert.equal(await h.posts.attachVideo(postId, randomUUID(), 'video/mp4', new Uint8Array([1])), false);
        assert.equal(await h.posts.attachVideo(randomUUID(), newImg, 'video/mp4', new Uint8Array([1])), false, 'item de outro post não vale');
        assert.equal(await h.posts.attachVideo(postId, newImg, 'video/mp4', new Uint8Array([7, 8, 9])), true);
        const vid = (await h.posts.findVideo(newImg))!;
        assert.deepEqual([vid.mime, Array.from(vid.data)], ['video/mp4', [7, 8, 9]]);
        assert.equal((await h.posts.findById(postId))!.images[0]!.videoMime, 'video/mp4');
        assert.equal((await h.posts.findImage(newImg))!.mime, 'image/png', 'a capa continua sendo a imagem');
        // arquivar
        assert.equal(await h.posts.setArchived(postId, bia, at(10)), false, 'só o autor arquiva');
        assert.equal(await h.posts.setArchived(postId, ana, at(10)), true);
        assert.equal((await h.posts.listFor([ana], [], page)).length, 0, 'arquivado sai das listas');
        assert.equal(await h.posts.countFor(ana), 0);
        assert.deepEqual((await h.posts.listArchived(ana, page)).map((r) => r.post.id), [postId]);
        assert.equal((await h.posts.listArchived(bia, page)).length, 0);
        assert.equal((await h.posts.listFor([ana], [], page, undefined, { archived: true })).length, 1);
        assert.equal(await h.posts.setArchived(postId, ana, null), true);
        assert.equal(await h.posts.countFor(ana), 1);
        // apagar leva tudo junto
        assert.equal(await h.posts.delete(postId, ana), true);
        assert.deepEqual(await h.posts.commentCounts([postId]), [{ postId, count: 0 }]);
        assert.deepEqual(await h.posts.likeStats([postId], ana), [{ postId, count: 0, liked: false }]);
      });

      it('presença e posts de evento: confirmar, contar, listar, apagar e publicação aberta', async () => {
        const { ana, bia, caio, e } = await setup();
        const postId = randomUUID();
        await h.posts.create(
          { id: postId, authorId: ana, caption: null, placeName: 'Parque', placeAddress: null, eventTitle: 'Piquenique', eventStartsAt: at(5), eventEndsAt: at(9), eventKind: 'OUTDOOR' as const, archivedAt: null, editedAt: null, createdAt: at(1) },
          [],
        );
        const user = { source: 'USER' as const, id: postId };
        const place = { source: 'PLACE' as const, id: e.id };
        assert.equal(await h.eventRoom.addGoing(user, bia, at(2)), true);
        assert.equal(await h.eventRoom.addGoing(user, bia, at(3)), false, 'confirmar de novo não duplica');
        assert.equal(await h.eventRoom.addGoing(user, ana, at(4)), true);
        assert.equal(await h.eventRoom.addGoing(place, bia, at(5)), true, 'o mesmo usuário vai a eventos diferentes');
        assert.deepEqual((await h.eventRoom.listGoing(user)).map((r) => r.userId), [bia, ana], 'ordem da confirmação');
        assert.equal(await h.eventRoom.isGoing(user, bia), true);
        assert.equal(await h.eventRoom.isGoing(user, caio), false);
        const counts = await h.eventRoom.countGoing([user, place]);
        assert.deepEqual([counts.get(postId), counts.get(e.id)], [2, 1]);
        const perUser = (await h.eventRoom.countGoingByUser([user, place])).sort((a, b) => b.count - a.count || (a.userId < b.userId ? -1 : 1));
        assert.deepEqual(perUser.map((r) => r.count).sort(), [1, 2], 'bia foi a 2, ana a 1; caio não aparece');
        assert.equal(perUser.find((r) => r.userId === bia)?.count, 2);
        assert.deepEqual(await h.eventRoom.countGoingByUser([place]), [{ userId: bia, count: 1 }]);
        assert.deepEqual(await h.eventRoom.countGoingByUser([]), []);
        assert.equal(await h.eventRoom.markReminded(place, ana, '30m', at(1)), true, 'primeiro lembrete marca');
        assert.equal(await h.eventRoom.markReminded(place, ana, '30m', at(2)), false, 'o segundo não repete');
        assert.equal(await h.eventRoom.markReminded(place, ana, 'manha', at(2)), true, 'outro tipo de lembrete, outra marca');
        assert.equal(await h.eventRoom.markReminded(user, ana, '30m', at(1)), true, 'outro evento, outro lembrete');
        // presenças de eventos que começam na janela, com o começo do evento
        const soon = (await h.eventRoom.listGoingStartingBetween(at(0), at(10), 10)).map((g) => [g.ref.source, g.userId, g.startsAt.getTime()]).sort();
        assert.deepEqual(soon, [['USER', ana, at(5).getTime()], ['USER', bia, at(5).getTime()]].sort(), 'só o evento de pessoa começa nos primeiros 10 s');
        const later = await h.eventRoom.listGoingStartingBetween(at(10), at(3 * H), 10);
        assert.deepEqual(later.map((g) => [g.ref.id, g.userId, g.createdAt.getTime(), g.startsAt.getTime()]), [[e.id, bia, at(5).getTime(), at(2 * H).getTime()]]);
        // lembretes escolhidos só para um evento
        assert.equal(await h.eventRoom.getReminderChoice(user, bia), undefined, 'sem escolha: segue a geral');
        await h.eventRoom.setReminderChoice(user, bia, ['1h', '15m'], at(6));
        await h.eventRoom.setReminderChoice(user, ana, [], at(6));
        await h.eventRoom.setReminderChoice(place, bia, ['1d'], at(6));
        assert.deepEqual(await h.eventRoom.getReminderChoice(user, bia), ['1h', '15m']);
        assert.deepEqual(await h.eventRoom.getReminderChoice(user, ana), [], 'lista vazia: nenhum lembrete');
        const choices = (await h.eventRoom.listReminderChoices([user])).map((c) => [c.userId, c.reminders.join()]).sort();
        assert.deepEqual(choices, [[ana, ''], [bia, '1h,15m']].sort(), 'só os do evento pedido');
        await h.eventRoom.setReminderChoice(user, bia, null, at(7));
        assert.equal(await h.eventRoom.getReminderChoice(user, bia), undefined, 'null volta a seguir a geral');
        assert.deepEqual((await h.eventRoom.listReminderChoices([place])).map((c) => c.reminders), [['1d']]);
        // stories: só os que ainda estão no ar, do mais antigo ao mais novo; a mídia vem à parte
        const storyA = { id: randomUUID(), ref: user, userId: bia, mime: 'image/jpeg', video: false, data: new Uint8Array([1, 2, 3]), createdAt: at(1), expiresAt: at(30) };
        const storyB = { id: randomUUID(), ref: user, userId: ana, mime: 'video/mp4', video: true, data: new Uint8Array([4, 5]), createdAt: at(2), expiresAt: at(3) };
        const storyP = { id: randomUUID(), ref: place, userId: bia, mime: 'image/png', video: false, data: new Uint8Array([6]), createdAt: at(1), expiresAt: at(30) };
        for (const st of [storyB, storyA, storyP]) await h.eventRoom.addStory(st);
        assert.deepEqual((await h.eventRoom.listStories(user, at(2))).map((x) => x.id), [storyA.id, storyB.id], 'no ar: expiresAt depois de agora');
        assert.deepEqual((await h.eventRoom.listStories(user, at(4))).map((x) => x.id), [storyA.id], 'o que expirou sai da lista');
        assert.deepEqual((await h.eventRoom.listStories(place, at(4))).map((x) => [x.id, x.userId, x.video]), [[storyP.id, bia, false]]);
        assert.deepEqual((await h.eventRoom.findStory(storyB.id))?.video, true);
        assert.deepEqual([...(await h.eventRoom.findStoryMedia(storyA.id))!.data], [1, 2, 3]);
        assert.equal((await h.eventRoom.findStoryMedia(storyA.id))!.mime, 'image/jpeg');
        const rep = { id: randomUUID(), storyId: storyA.id, reporterId: ana, reason: 'SPAM' as const, details: null, createdAt: at(3) };
        assert.equal(await h.eventRoom.reportStory(rep), true);
        assert.equal(await h.eventRoom.reportStory({ ...rep, id: randomUUID() }), false, 'uma denúncia por pessoa');
        assert.deepEqual([...(await h.eventRoom.reportedStoryIds(ana, [storyA.id, storyP.id]))], [storyA.id]);
        assert.deepEqual([...(await h.eventRoom.reportedStoryIds(bia, [storyA.id]))], []);
        // curtidas: uma por pessoa; curtir de novo ou descurtir o que não curtiu não muda nada
        assert.equal(await h.eventRoom.setStoryLike(storyA.id, bia, true, at(4)), true);
        assert.equal(await h.eventRoom.setStoryLike(storyA.id, bia, true, at(5)), false);
        assert.deepEqual([...(await h.eventRoom.likedStoryIds(bia, [storyA.id, storyP.id]))], [storyA.id]);
        assert.deepEqual([...(await h.eventRoom.likedStoryIds(ana, [storyA.id]))], []);
        assert.equal(await h.eventRoom.setStoryLike(storyA.id, bia, false, at(6)), true);
        assert.equal(await h.eventRoom.setStoryLike(storyA.id, bia, false, at(6)), false);
        assert.equal(await h.eventRoom.setStoryLike(randomUUID(), bia, true, at(6)), false, 'flash que não existe');
        // ocultação de stories: uma linha por dono; tudo desligado apaga
        assert.deepEqual(await h.eventRoom.listStoryHidden(ana), []);
        await h.eventRoom.setStoryHidden({ ownerId: ana, otherId: bia, hideTheirs: true, hideMine: false });
        await h.eventRoom.setStoryHidden({ ownerId: ana, otherId: bia, hideTheirs: true, hideMine: false });
        assert.deepEqual(await h.eventRoom.listStoryHidden(bia), [{ ownerId: ana, otherId: bia, hideTheirs: true, hideMine: false }]);
        await h.eventRoom.setStoryHidden({ ownerId: bia, otherId: ana, hideTheirs: false, hideMine: true });
        assert.equal((await h.eventRoom.listStoryHidden(ana)).length, 2);
        await h.eventRoom.setStoryHidden({ ownerId: ana, otherId: bia, hideTheirs: false, hideMine: false });
        assert.deepEqual(await h.eventRoom.listStoryHidden(ana), [{ ownerId: bia, otherId: ana, hideTheirs: false, hideMine: true }]);
        await h.eventRoom.setStoryHidden({ ownerId: bia, otherId: ana, hideTheirs: false, hideMine: false });
        await h.eventRoom.deleteStory(storyP.id);
        assert.equal(await h.eventRoom.findStory(storyP.id), undefined);
        const mine = await h.eventRoom.listGoingByUser(bia, 10);
        assert.deepEqual(mine.map((r) => [r.ref.source, r.ref.id]), [['PLACE', e.id], ['USER', postId]], 'do confirmado mais recente ao mais antigo');
        assert.equal((await h.eventRoom.listGoingByUser(bia, 1)).length, 1, 'respeita o limite');
        // escolha do perfil no "Eu vou": padrão fora do perfil, dá para mudar depois
        assert.deepEqual(mine.map((r) => r.onProfile), [false, false]);
        assert.equal(await h.eventRoom.goingOnProfile({ source: 'PLACE', id: e.id }, bia), false);
        assert.equal(await h.eventRoom.setGoingOnProfile({ source: 'PLACE', id: e.id }, bia, true), true);
        assert.equal(await h.eventRoom.goingOnProfile({ source: 'PLACE', id: e.id }, bia), true);
        assert.equal((await h.eventRoom.listGoingByUser(bia, 10))[0]?.onProfile, true);
        assert.equal(await h.eventRoom.setGoingOnProfile({ source: 'PLACE', id: e.id }, caio, true), false, 'sem presença não muda nada');
        assert.equal(await h.eventRoom.goingOnProfile({ source: 'PLACE', id: e.id }, caio), undefined);
        assert.deepEqual(await h.eventRoom.listGoingByUser(caio, 10), []);
        assert.equal(await h.eventRoom.removeGoing(user, bia), true);
        assert.equal(await h.eventRoom.removeGoing(user, bia), false);
        assert.equal((await h.eventRoom.countGoing([user])).get(postId), 1);
        // apagar o evento leva a presença junto
        assert.equal(await h.posts.delete(postId, ana), true);
        assert.equal((await h.eventRoom.countGoing([user])).get(postId), 0);
        assert.equal((await h.eventRoom.listGoing(place)).length, 1, 'o evento do local segue');
      });

      it('feed: regra de publicação, publicações com fotos, pendentes, reações e comentários', async () => {
        const { ana, bia, caio, e, v } = await setup();
        const userEventId = randomUUID();
        await h.posts.create({ id: userEventId, authorId: ana, caption: null, placeName: 'Casa', placeAddress: null, eventTitle: 'Festa', eventStartsAt: at(5), eventEndsAt: at(9), eventKind: 'OTHER' as const, archivedAt: null, editedAt: null, createdAt: at(1) }, []);
        const placeT = { type: 'PLACE_EVENT' as const, id: e.id };
        const userT = { type: 'USER_EVENT' as const, id: userEventId };
        const venueT = { type: 'VENUE' as const, id: v.id };
        // regra: padrão só o dono; muda por alvo; alvo inexistente não muda
        assert.equal(await h.feed.getPolicy(placeT), 'OWNER_ONLY');
        assert.equal(await h.feed.setPolicy(placeT, 'MODERATED'), true);
        assert.equal(await h.feed.setPolicy(userT, 'OPEN'), true);
        assert.equal(await h.feed.setPolicy(venueT, 'OPEN'), true);
        assert.equal(await h.feed.setPolicy({ type: 'VENUE', id: randomUUID() }, 'OPEN'), false);
        assert.equal(await h.feed.setPolicy({ type: 'VENUE', id: 'nao-e-uuid' }, 'OPEN'), false);
        assert.deepEqual([await h.feed.getPolicy(placeT), await h.feed.getPolicy(userT), await h.feed.getPolicy(venueT)], ['MODERATED', 'OPEN', 'OPEN']);
        // publicações: mais recentes primeiro, com as fotos em ordem
        const mk = (id: string, target: typeof placeT | typeof userT | typeof venueT, n: number, status: 'PUBLISHED' | 'PENDING' = 'PUBLISHED') => ({ id, target, authorId: n % 2 ? bia : ana, kind: 'POST' as const, body: `p${n}`, status, asVenue: false, createdAt: at(10 + n), reviewedAt: null });
        const [p1, p2, p3, p4, pv] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
        const img1 = randomUUID();
        const img2 = randomUUID();
        await h.feed.createPost(mk(p1, placeT, 1), [{ id: img1, mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 1]) }, { id: img2, mime: 'image/png', data: new Uint8Array([2]) }]);
        await h.feed.createPost(mk(p2, placeT, 2), []);
        await h.feed.createPost(mk(p3, placeT, 3), []);
        await h.feed.createPost(mk(p4, placeT, 4, 'PENDING'), []);
        await h.feed.createPost({ ...mk(pv, venueT, 5), kind: 'NOTICE', asVenue: true }, []);
        const first = await h.feed.listPosts(placeT, { status: 'PUBLISHED', limit: 2 });
        assert.deepEqual(first.map((p) => p.post.body), ['p3', 'p2']);
        const last = first[first.length - 1]!.post;
        const next = await h.feed.listPosts(placeT, { status: 'PUBLISHED', limit: 2, before: { createdAt: last.createdAt, id: last.id } });
        assert.deepEqual(next.map((p) => [p.post.body, p.imageIds]), [['p1', [img1, img2]]], 'a página seguinte começa depois do cursor');
        assert.deepEqual((await h.feed.listPosts(placeT, { status: 'PENDING', limit: 10 })).map((p) => p.post.id), [p4]);
        assert.equal(await h.feed.countPosts(placeT, 'PENDING'), 1);
        assert.equal(await h.feed.countPosts(placeT, 'PUBLISHED'), 3);
        const venuePost = (await h.feed.findPost(pv))!;
        assert.deepEqual([venuePost.post.target, venuePost.post.kind, venuePost.post.asVenue], [venueT, 'NOTICE', true]);
        assert.deepEqual(Array.from((await h.feed.findImage(img1))!.data), [0xff, 0xd8, 1]);
        assert.equal((await h.feed.findImage(img2))!.mime, 'image/png');
        // aprovar só vale para pendente
        assert.equal(await h.feed.approvePost(p4, at(30)), true);
        assert.equal(await h.feed.approvePost(p4, at(31)), false);
        assert.equal((await h.feed.findPost(p4))!.post.status, 'PUBLISHED');
        assert.equal((await h.feed.findPost(p4))!.post.reviewedAt?.getTime(), at(30).getTime());
        // reações: uma por pessoa, trocar substitui
        await h.feed.setReaction(p1, ana, '❤️', at(20));
        await h.feed.setReaction(p1, bia, '❤️', at(21));
        await h.feed.setReaction(p1, caio, '😂', at(22));
        await h.feed.setReaction(p1, caio, '❤️', at(23));
        const [stat, empty] = await h.feed.reactionStats([p1, p2], caio);
        assert.deepEqual(stat, { id: p1, counts: [{ emoji: '❤️', count: 3 }], mine: '❤️' });
        assert.deepEqual(empty, { id: p2, counts: [], mine: null });
        await h.feed.removeReaction(p1, caio);
        assert.deepEqual((await h.feed.reactionStats([p1], caio))[0], { id: p1, counts: [{ emoji: '❤️', count: 2 }], mine: null });
        // comentários: do mais antigo ao mais novo, com cursor
        const c1 = { id: randomUUID(), postId: p1, authorId: bia, body: 'oi @ana', createdAt: at(40) };
        const c2 = { id: randomUUID(), postId: p1, authorId: caio, body: 'bora', createdAt: at(41) };
        await h.feed.addComment(c2);
        await h.feed.addComment(c1);
        assert.deepEqual((await h.feed.listComments(p1, { limit: 1 })).map((c) => c.body), ['oi @ana']);
        assert.deepEqual((await h.feed.listComments(p1, { limit: 5, after: { createdAt: c1.createdAt, id: c1.id } })).map((c) => c.body), ['bora']);
        assert.deepEqual(await h.feed.commentCounts([p1, p2]), new Map([[p1, 2], [p2, 0]]));
        assert.equal((await h.feed.findComment(c1.id))!.authorId, bia);
        await h.feed.setCommentReaction(c1.id, ana, '😂', at(42));
        await h.feed.setCommentReaction(c1.id, ana, '👍', at(43));
        assert.deepEqual(await h.feed.commentReactionStats([c1.id, c2.id], ana), [{ id: c1.id, counts: [{ emoji: '👍', count: 1 }], mine: '👍' }, { id: c2.id, counts: [], mine: null }]);
        await h.feed.removeCommentReaction(c1.id, ana);
        assert.deepEqual((await h.feed.commentReactionStats([c1.id], ana))[0]!.counts, []);
        assert.equal(await h.feed.deleteComment(c2.id), true);
        assert.equal(await h.feed.deleteComment(c2.id), false);
        assert.equal(await h.feed.findComment(c2.id), undefined);
        // apagar a publicação leva fotos e comentários; apagar o evento leva o feed dele
        assert.equal(await h.feed.deletePost(p1), true);
        assert.equal(await h.feed.deletePost(p1), false);
        assert.equal(await h.feed.findImage(img1), undefined);
        assert.equal(await h.feed.findComment(c1.id), undefined);
        await h.feed.createPost(mk(randomUUID(), userT, 6), []);
        assert.equal(await h.feed.countPosts(userT, 'PUBLISHED'), 1);
        // sininho: só em evento, sem repetir, na ordem em que ligaram; apagar o evento leva junto
        assert.equal(await h.feed.setBell(userT, bia, true, at(50)), true);
        assert.equal(await h.feed.setBell(userT, bia, true, at(51)), true);
        assert.equal(await h.feed.setBell(userT, caio, true, at(52)), true);
        assert.equal(await h.feed.setBell(placeT, caio, true, at(53)), true);
        assert.equal(await h.feed.setBell(venueT, caio, true, at(54)), false);
        assert.equal(await h.feed.setBell({ type: 'PLACE_EVENT', id: randomUUID() }, caio, true, at(55)), false);
        assert.deepEqual(await h.feed.listBellUsers(userT, 10), [bia, caio]);
        assert.deepEqual(await h.feed.listBellUsers(userT, 1), [bia]);
        assert.deepEqual([await h.feed.hasBell(userT, bia), await h.feed.hasBell(placeT, bia), await h.feed.hasBell(placeT, caio)], [true, false, true]);
        assert.equal(await h.feed.setBell(userT, bia, false, at(56)), true);
        assert.deepEqual(await h.feed.listBellUsers(userT, 10), [caio]);
        assert.equal(await h.posts.delete(userEventId, ana), true);
        assert.equal(await h.feed.countPosts(userT, 'PUBLISHED'), 0);
        assert.deepEqual(await h.feed.listBellUsers(userT, 10), []);
        assert.equal(await h.feed.findPost('nao-e-uuid'), undefined);
      });

      it('lista VIP: liga e ajusta, nomes com acompanhantes, limite, sair, marcar entrada e cascata', async () => {
        const { ana, bia, caio, e } = await setup();
        assert.equal(await h.guestLists.get(e.id), undefined);
        assert.equal(await h.guestLists.upsert({ eventId: randomUUID(), limit: null, closesAt: null, maxCompanions: 0, createdAt: at(1) }), false, 'evento inexistente');
        assert.equal(await h.guestLists.upsert({ eventId: e.id, limit: 2, closesAt: at(3), maxCompanions: 2, createdAt: at(1) }), true);
        assert.deepEqual(await h.guestLists.get(e.id), { eventId: e.id, limit: 2, closesAt: at(3), maxCompanions: 2, createdAt: at(1) });
        assert.equal(await h.guestLists.upsert({ eventId: e.id, limit: null, closesAt: null, maxCompanions: 1, createdAt: at(9) }), true);
        const adjusted = (await h.guestLists.get(e.id))!;
        assert.deepEqual([adjusted.limit, adjusted.closesAt, adjusted.maxCompanions, adjusted.createdAt.getTime()], [null, null, 1, at(1).getTime()], 'ajustar mantém a data em que a lista nasceu');
        await h.guestLists.upsert({ eventId: e.id, limit: 2, closesAt: null, maxCompanions: 3, createdAt: at(1) });
        assert.equal(await h.guestLists.join({ eventId: e.id, userId: ana, companions: 1, at: at(10) }, 2), 'created');
        assert.equal(await h.guestLists.join({ eventId: e.id, userId: bia, companions: 0, at: at(11) }, 2), 'created');
        assert.equal(await h.guestLists.join({ eventId: e.id, userId: caio, companions: 0, at: at(12) }, 2), 'full');
        assert.equal(await h.guestLists.join({ eventId: e.id, userId: ana, companions: 3, at: at(13) }, 2), 'updated', 'quem já está muda os acompanhantes mesmo com a lista cheia');
        assert.equal(await h.guestLists.count(e.id), 2);
        assert.deepEqual((await h.guestLists.list(e.id)).map((r) => [r.userId, r.companions, r.checkedInAt]), [[ana, 3, null], [bia, 0, null]], 'ordem de chegada');
        assert.equal((await h.guestLists.find(e.id, ana))?.createdAt.getTime(), at(10).getTime(), 'mudar não troca a data de entrada');
        assert.equal(await h.guestLists.find(e.id, caio), undefined);
        assert.equal(await h.guestLists.setCheckedIn(e.id, bia, at(20)), true);
        assert.equal((await h.guestLists.find(e.id, bia))?.checkedInAt?.getTime(), at(20).getTime());
        assert.equal(await h.guestLists.setCheckedIn(e.id, bia, null), true);
        assert.equal((await h.guestLists.find(e.id, bia))?.checkedInAt, null);
        assert.equal(await h.guestLists.setCheckedIn(e.id, caio, at(20)), false, 'quem não está na lista');
        assert.equal(await h.guestLists.leave(e.id, bia), true);
        assert.equal(await h.guestLists.leave(e.id, bia), false);
        assert.equal(await h.guestLists.join({ eventId: e.id, userId: caio, companions: 0, at: at(14) }, 2), 'created', 'a vaga voltou');
        assert.equal(await h.guestLists.remove(e.id), true, 'desligar apaga a lista e os nomes');
        assert.deepEqual([await h.guestLists.get(e.id), await h.guestLists.count(e.id), await h.guestLists.find(e.id, ana)], [undefined, 0, undefined]);
        assert.equal(await h.guestLists.remove(e.id), false);
        // apagar o evento leva a lista junto, como no banco
        await h.guestLists.upsert({ eventId: e.id, limit: null, closesAt: null, maxCompanions: 0, createdAt: at(1) });
        await h.guestLists.join({ eventId: e.id, userId: ana, companions: 0, at: at(10) }, null);
        await h.places.deleteEvent(e.venueId, e.id);
        assert.equal(await h.guestLists.get(e.id), undefined);
      });

      it('lista de compras: liga, itens, gastos com anexo, permissões e cascata ao apagar o evento', async () => {
        const { ana, bia } = await setup();
        const postId = randomUUID();
        await h.posts.create({ id: postId, authorId: ana, caption: null, placeName: 'Casa', placeAddress: null, eventTitle: 'Churras', eventStartsAt: at(5), eventEndsAt: at(9), eventKind: 'OTHER' as const, archivedAt: null, editedAt: null, createdAt: at(1) }, []);
        assert.equal(await h.eventShopping.get(postId), undefined);
        assert.equal(await h.eventShopping.upsert({ eventPostId: randomUUID(), membersCanAdd: true, membersCanCheck: true, splitExcludedIds: [], createdAt: at(1) }), false, 'evento inexistente');
        assert.equal(await h.eventShopping.upsert({ eventPostId: postId, membersCanAdd: false, membersCanCheck: true, splitExcludedIds: [bia], createdAt: at(2) }), true);
        assert.deepEqual(await h.eventShopping.get(postId), { eventPostId: postId, membersCanAdd: false, membersCanCheck: true, splitExcludedIds: [bia], createdAt: at(2) });
        const item = { id: randomUUID(), eventPostId: postId, title: 'Carvão', quantity: '2 sacos', createdById: ana, boughtById: null, boughtAt: null, createdAt: at(3) };
        await h.eventShopping.addItem(item);
        assert.equal(await h.eventShopping.updateItem(item.id, { boughtById: bia, boughtAt: at(4) }), true);
        assert.deepEqual(await h.eventShopping.listItems(postId), [{ ...item, boughtById: bia, boughtAt: at(4) }]);
        const expense = { id: randomUUID(), eventPostId: postId, uploaderId: bia, fileName: 'nota.pdf', mime: 'application/pdf', size: 5, amountCents: null, payerId: null, note: null, createdAt: at(5) };
        await h.eventShopping.addExpense(expense, new Uint8Array([37, 80, 68, 70, 45]));
        assert.equal(await h.eventShopping.updateExpense(expense.id, { amountCents: 12345, payerId: bia }), true);
        assert.deepEqual(await h.eventShopping.findExpense(expense.id), { ...expense, amountCents: 12345, payerId: bia });
        assert.deepEqual(await h.eventShopping.expenseFile(expense.id), { mime: 'application/pdf', name: 'nota.pdf', data: new Uint8Array([37, 80, 68, 70, 45]) });
        assert.equal(await h.eventShopping.deleteItem(item.id), true);
        assert.equal(await h.eventShopping.deleteItem(item.id), false);
        assert.equal(await h.eventShopping.remove(postId), true, 'desligar apaga itens e gastos');
        assert.deepEqual([await h.eventShopping.get(postId), await h.eventShopping.listExpenses(postId), await h.eventShopping.findExpense(expense.id)], [undefined, [], undefined]);
        await h.eventShopping.upsert({ eventPostId: postId, membersCanAdd: true, membersCanCheck: true, splitExcludedIds: [], createdAt: at(6) });
        assert.equal(await h.posts.delete(postId, ana), true);
        assert.equal(await h.eventShopping.get(postId), undefined, 'apagar o evento leva a lista junto');
      });

      it('mensagem de evento guarda o evento; encontros do usuário listados do mais recente', async () => {
        const { ana, bia, caio, e } = await setup();
        const conv = await h.conversations.getOrCreateDirect(ana, bia, randomUUID(), at(1));
        const m: MessageRecord = { id: randomUUID(), conversationId: conv.id, senderId: ana, kind: 'EVENT', body: 'Evento: Piquenique', suggestion: null, response: null, respondedAt: null, meetupId: null, eventId: e.id, createdAt: at(2) };
        await h.conversations.addMessage(m);
        const back = (await h.conversations.listMessages(conv.id, 10))[0]!;
        assert.equal(back.kind, 'EVENT');
        assert.equal(back.eventId, e.id);
        const text = (await h.conversations.listMessages(conv.id, 10)).length;
        assert.equal(text, 1);

        const g = await h.conversations.createGroup({ id: randomUUID(), name: 'G', ownerId: ana, now: at(1) });
        const m1 = { ...meetup(ana, g.id, e.id, [bia]), id: randomUUID(), startsAt: at(5 * H), endsAt: at(6 * H) };
        const m2 = { ...meetup(bia, conv.id, e.id, [ana]), id: randomUUID(), startsAt: at(8 * H), endsAt: at(9 * H) };
        await h.meetups.create(m1);
        await h.meetups.create(m2);
        assert.deepEqual((await h.meetups.listForUser(ana, 10)).map((x) => x.id), [m2.id, m1.id]);
        assert.deepEqual((await h.meetups.listForUser(bia, 1)).map((x) => x.id), [m2.id]);
        assert.deepEqual(await h.meetups.listForUser(caio, 10), []);
      });

      it('votação de datas: votos únicos, edição, propostas, uma aberta por vez e confirmações', async () => {
        const { ana, bia, caio } = await setup();
        const g = await h.conversations.createGroup({ id: randomUUID(), name: 'G', ownerId: ana, now: at(1) });
        const poll = {
          id: randomUUID(), conversationId: g.id, organizerId: ana, title: 'Churrasco', schedulingMode: 'BEST_DATE' as const,
          rangeStart: '2026-11-01', rangeEnd: '2026-11-10', durationMinutes: 180, preferredTimeStart: '19:00', timezone: 'America/Sao_Paulo',
          votingDeadline: at(5 * H), confirmationPolicy: 'MAJORITY' as const, greenMin: 80, orangeMin: 50, minCoverage: 50,
          status: 'VOTING' as const, finalProposalId: null, meetupId: null, createdAt: at(1),
        };
        await h.scheduling.create(poll, [ana, bia, caio], at(1));
        const found = (await h.scheduling.find(poll.id))!;
        assert.equal(found.title, 'Churrasco');
        assert.equal(found.rangeStart, '2026-11-01');
        assert.equal(found.preferredTimeStart, '19:00');
        assert.deepEqual(found.votingDeadline, at(5 * H));
        assert.equal(await h.scheduling.find(randomUUID()), undefined);
        assert.equal(await h.scheduling.find('nao-e-uuid'), undefined);
        assert.deepEqual((await h.scheduling.listParticipants(poll.id)).map((p) => p.userId).sort(), [ana, bia, caio].sort());
        assert.deepEqual((await h.scheduling.listForConversation(g.id)).map((p) => p.id), [poll.id]);
        assert.deepEqual((await h.scheduling.listOpenForUser(bia, 10)).map((p) => p.id), [poll.id]);
        // Prazo vencido e ainda sem aviso: aparece uma vez; depois de marcada, não volta.
        assert.deepEqual(await h.scheduling.listDeadlinePassed(at(4 * H), 10), []);
        assert.deepEqual((await h.scheduling.listDeadlinePassed(at(6 * H), 10)).map((p) => p.id), [poll.id]);
        await h.scheduling.updatePoll(poll.id, { deadlineNotifiedAt: at(6 * H) });
        assert.deepEqual(await h.scheduling.listDeadlinePassed(at(7 * H), 10), []);
        assert.deepEqual((await h.scheduling.find(poll.id))!.deadlineNotifiedAt, at(6 * H));

        await h.scheduling.setVotes(poll.id, bia, ['2026-11-02', '2026-11-03'], 'YES', at(2));
        await h.scheduling.setVotes(poll.id, bia, ['2026-11-03'], 'MAYBE', at(3));
        await h.scheduling.setVotes(poll.id, caio, ['2026-11-03'], 'NO', at(3));
        const votes = (await h.scheduling.listVotes(poll.id)).map((v) => `${v.userId === bia ? 'bia' : 'caio'} ${v.date} ${v.status}`);
        assert.deepEqual([...votes].sort(), ['bia 2026-11-02 YES', 'bia 2026-11-03 MAYBE', 'caio 2026-11-03 NO']);
        await h.scheduling.setVotes(poll.id, bia, ['2026-11-02'], null, at(4));
        assert.equal((await h.scheduling.listVotes(poll.id)).length, 2);

        await h.scheduling.setFinished(poll.id, bia, at(5));
        assert.deepEqual((await h.scheduling.listParticipants(poll.id)).find((p) => p.userId === bia)!.finishedAt, at(5));
        await h.scheduling.setFinished(poll.id, bia, null);
        assert.equal((await h.scheduling.listParticipants(poll.id)).find((p) => p.userId === bia)!.finishedAt, null);

        const proposal = { id: randomUUID(), pollId: poll.id, candidateDate: '2026-11-03', candidateStartAt: at(10 * H), candidateEndAt: at(13 * H), compatibilityScore: 25, coverageScore: 67, availableCount: 0, maybeCount: 1, unavailableCount: 1, unansweredCount: 1, status: 'OPEN' as const, createdAt: at(6) };
        await h.scheduling.createProposal(proposal);
        await assert.rejects(h.scheduling.createProposal({ ...proposal, id: randomUUID(), candidateDate: '2026-11-04' }), (e: unknown) => e instanceof DomainError && e.code === 'CONFLICT');
        const p1 = (await h.scheduling.findProposal(proposal.id))!;
        assert.equal(p1.compatibilityScore, 25);
        assert.deepEqual(p1.candidateStartAt, at(10 * H));
        await h.scheduling.setConfirmation(proposal.id, poll.id, bia, 'ADJUST', at(7));
        await h.scheduling.setConfirmation(proposal.id, poll.id, bia, 'CONFIRMED', at(8));
        await h.scheduling.setConfirmation(proposal.id, poll.id, caio, 'DECLINED', at(8));
        assert.deepEqual((await h.scheduling.listConfirmations(proposal.id)).map((c) => [c.userId === bia ? 'bia' : 'caio', c.status]), [['bia', 'CONFIRMED'], ['caio', 'DECLINED']].sort((a, b) => ((a[0] === 'bia' ? bia : caio) < (b[0] === 'bia' ? bia : caio) ? -1 : 1)));
        await h.scheduling.updateProposal(proposal.id, { status: 'REJECTED' });
        await h.scheduling.createProposal({ ...proposal, id: randomUUID(), candidateDate: '2026-11-04', createdAt: at(9) });
        assert.deepEqual((await h.scheduling.listProposals(poll.id)).map((p) => p.status), ['OPEN', 'REJECTED']);
        await h.scheduling.updatePoll(poll.id, { status: 'FINALIZED', finalProposalId: proposal.id, meetupId: null });
        const done = (await h.scheduling.find(poll.id))!;
        assert.equal(done.status, 'FINALIZED');
        assert.equal(done.finalProposalId, proposal.id);
        assert.deepEqual(await h.scheduling.listOpenForUser(bia, 10), []);
      });
    });
    // ---------- Álbuns dos encontros ----------

    describe('álbuns', () => {
      it('cria uma vez por encontro, guarda quem foi, as fotos e o aviso do dia seguinte', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const album = { id: randomUUID(), kind: 'EVENT' as const, refId: `PLACE:${randomUUID()}`, title: 'Samba', placeName: 'Bar do Zé', startedAt: at(100), createdAt: at(100) };
        const created = await h.albums.ensure(album);
        assert.deepEqual(created, album);
        const again = await h.albums.ensure({ ...album, id: randomUUID(), title: 'outro' });
        assert.equal(again.id, album.id, 'mesmo encontro, mesmo álbum');
        assert.equal(again.title, 'Samba');
        assert.deepEqual(await h.albums.find(album.id), album);
        assert.equal(await h.albums.find(randomUUID()), undefined);
        assert.equal(await h.albums.find('nao-e-uuid'), undefined);

        await h.albums.addMembers(album.id, [bia, ana], at(101));
        await h.albums.addMembers(album.id, [ana, caio], at(102));
        assert.deepEqual(await h.albums.listMembers(album.id), [ana, bia, caio].sort((a, b) => (a < b ? -1 : 1)).filter((id) => id !== caio).concat(caio), 'ordem de entrada; quem já estava não muda');
        assert.equal(await h.albums.isMember(album.id, caio), true);
        assert.equal(await h.albums.isMember(album.id, randomUUID()), false);

        const other = await h.albums.ensure({ id: randomUUID(), kind: 'FLASH', refId: randomUUID(), title: null, placeName: null, startedAt: at(500), createdAt: at(500) });
        await h.albums.addMembers(other.id, [ana], at(500));
        assert.deepEqual((await h.albums.listForUser(ana, at(0), 10)).map((a) => a.id), [other.id, album.id], 'o mais recente primeiro');
        assert.deepEqual((await h.albums.listForUser(ana, at(200), 10)).map((a) => a.id), [other.id]);
        assert.deepEqual(await h.albums.listForUser(bia, at(200), 10), []);
        assert.deepEqual((await h.albums.listStartedBetween(at(100), at(500), 10)).map((a) => a.id), [other.id], 'exclui o início, inclui o fim');

        const photo = { id: randomUUID(), albumId: album.id, authorId: bia, mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, 1, 2]), createdAt: at(110) };
        await h.albums.addPhoto(photo);
        await h.albums.addPhoto({ ...photo, id: randomUUID(), authorId: ana, createdAt: at(111) });
        assert.deepEqual((await h.albums.listPhotos(album.id)).map((p) => [p.id, p.authorId]), [[photo.id, bia], [(await h.albums.listPhotos(album.id))[1]!.id, ana]]);
        assert.equal(await h.albums.countPhotos(album.id), 2);
        assert.equal(await h.albums.countPhotos(album.id, bia), 1);
        const found = (await h.albums.findPhoto(album.id, photo.id))!;
        assert.deepEqual([found.mime, [...found.data], found.authorId], ['image/jpeg', [0xff, 0xd8, 0xff, 1, 2], bia]);
        assert.equal(await h.albums.findPhoto(other.id, photo.id), undefined, 'a foto é daquele álbum');
        assert.equal(await h.albums.deletePhoto(album.id, photo.id, ana), false, 'só o autor apaga');
        assert.equal(await h.albums.deletePhoto(album.id, photo.id, bia), true);
        assert.equal(await h.albums.countPhotos(album.id), 1);

        assert.equal(await h.albums.markSummarized(album.id, bia, at(900)), true);
        assert.equal(await h.albums.markSummarized(album.id, bia, at(901)), false, 'nunca avisa duas vezes');
        assert.equal(await h.albums.markSummarized(album.id, ana, at(901)), true);
      });

      it('tira da lista de uma pessoa e apaga para todos (não volta)', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const album = await h.albums.ensure({ id: randomUUID(), kind: 'FLASH', refId: randomUUID(), title: null, placeName: null, startedAt: at(100), createdAt: at(100) });
        await h.albums.addMembers(album.id, [ana, bia], at(100));
        assert.equal(await h.albums.hideForUser(album.id, randomUUID(), at(101)), false, 'só quem está no álbum');
        assert.equal(await h.albums.hideForUser(album.id, ana, at(101)), true);
        assert.deepEqual(await h.albums.listForUser(ana, at(0), 10), []);
        assert.deepEqual((await h.albums.listForUser(bia, at(0), 10)).map((a) => a.id), [album.id]);
        assert.equal(await h.albums.isMember(album.id, ana), true, 'continua no álbum');

        assert.equal(await h.albums.markRecapOpened(album.id, randomUUID(), at(101)), false, 'só quem está no álbum abre pelo cartão');
        assert.deepEqual(await h.albums.listRecapOpened(bia, [album.id]), []);
        assert.equal(await h.albums.markRecapOpened(album.id, bia, at(101)), true);
        assert.equal(await h.albums.markRecapOpened(album.id, bia, at(102)), true, 'abrir de novo não falha');
        assert.deepEqual(await h.albums.listRecapOpened(bia, [album.id]), [album.id]);
        assert.deepEqual(await h.albums.listRecapOpened(ana, [album.id]), [], 'é por pessoa');

        await h.albums.addPhoto({ id: randomUUID(), albumId: album.id, authorId: bia, mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, 1]), createdAt: at(102) });
        await h.albums.deleteAlbum(album.id, at(103));
        assert.equal(await h.albums.find(album.id), undefined);
        assert.equal(await h.albums.findByRef('FLASH', album.refId), undefined);
        assert.deepEqual(await h.albums.listForUser(bia, at(0), 10), []);
        assert.deepEqual(await h.albums.listStartedBetween(at(0), at(200), 10).then((l) => l.filter((a) => a.id === album.id)), []);
        assert.equal(await h.albums.countPhotos(album.id), 0);
        const again = await h.albums.ensure({ ...album, id: randomUUID() });
        assert.ok(again.id === album.id && again.deletedAt, 'ensure devolve o apagado, para quem chama não recriar');
      });
    });

    // ---------- Stories de locais ----------

    describe('flashes de locais', () => {
      it('guarda, lista os que estão no ar, denuncia uma vez por pessoa e apaga junto das denúncias', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const caio = await newUser('caio');
        const mk = async (name: string) => {
          const v: VenueRecord = { id: randomUUID(), name, address: null, category: 'bar', lat: -23.55, lng: -46.63, isSample: false };
          await h.places.createVenue(v);
          return v.id;
        };
        const venueId = await mk('Bar A');
        const other = await mk('Bar B');
        const story = { id: randomUUID(), venueId, authorId: ana, mime: 'image/jpeg', video: false, data: new Uint8Array([0xff, 0xd8, 1]), createdAt: at(10), expiresAt: at(1000) };
        await h.venueStories.add(story);
        await h.venueStories.add({ ...story, id: randomUUID(), createdAt: at(20), expiresAt: at(50), video: true, mime: 'video/mp4' });
        await h.venueStories.add({ ...story, id: randomUUID(), venueId: other, createdAt: at(30) });
        assert.deepEqual((await h.venueStories.listLive([venueId], at(40))).map((s) => s.createdAt.getTime() - at(0).getTime()), [10000, 20000]);
        assert.deepEqual((await h.venueStories.listLive([venueId], at(60))).map((s) => s.id), [story.id], 'o vencido sai');
        assert.equal((await h.venueStories.listLive([venueId, other], at(60))).length, 2);
        assert.deepEqual(await h.venueStories.listLive([], at(60)), []);
        const meta = (await h.venueStories.find(story.id))!;
        assert.deepEqual([meta.venueId, meta.authorId, meta.video, 'data' in meta], [venueId, ana, false, false]);
        const media = (await h.venueStories.findMedia(story.id))!;
        assert.deepEqual([media.mime, [...media.data]], ['image/jpeg', [0xff, 0xd8, 1]]);
        assert.equal(await h.venueStories.find('nao-e-uuid'), undefined);

        const report = (id: string, storyId: string, reporterId: string, createdAt: Date) => ({ id, storyId, reporterId, reason: 'SPAM' as const, details: null, createdAt, resolvedAt: null, resolution: null, resolutionNote: null });
        const r1 = randomUUID();
        assert.equal(await h.venueStories.report(report(r1, story.id, bia, at(100))), true);
        assert.equal(await h.venueStories.report(report(randomUUID(), story.id, bia, at(101))), false, 'uma denúncia por pessoa');
        assert.equal(await h.venueStories.report(report(randomUUID(), randomUUID(), bia, at(101))), false, 'flash que não existe');
        assert.equal(await h.venueStories.report(report(randomUUID(), story.id, caio, at(102))), true);
        assert.deepEqual([...(await h.venueStories.reportedIds(bia, [story.id, meta.id]))], [story.id]);
        assert.equal(await h.venueStories.countOpenReporters(venueId, at(0)), 2);
        assert.equal(await h.venueStories.countOpenReporters(venueId, at(101)), 1, 'só desde a data');
        assert.equal(await h.venueStories.countOpenReporters(other, at(0)), 0);
        assert.deepEqual((await h.venueStories.listReports(true, { limit: 10, offset: 0 })).map((r) => r.reporterId), [bia, caio], 'as mais antigas primeiro');
        assert.equal((await h.venueStories.findReport(r1))?.storyId, story.id);
        assert.equal(await h.venueStories.resolveReport(r1, ana, 'DISMISSED', 'ok', at(200)), true);
        assert.equal(await h.venueStories.resolveReport(r1, ana, 'ACTIONED', null, at(201)), false, 'decide uma vez só');
        assert.equal(await h.venueStories.countOpenReporters(venueId, at(0)), 1, 'denúncia decidida não conta');
        assert.equal((await h.venueStories.listReports(false, { limit: 10, offset: 0 })).length, 1);
        assert.equal((await h.venueStories.listReports(true, { limit: 10, offset: 1 })).length, 0);

        assert.equal(await h.venueStories.delete(story.id), true);
        assert.equal(await h.venueStories.delete(story.id), false);
        assert.equal(await h.venueStories.findReport(r1), undefined, 'as denúncias vão junto');
      });

      it('silencia locais e guarda a preferência de não ver flashes de locais', async () => {
        const ana = await newUser('ana');
        const bia = await newUser('bia');
        const mk = async (name: string) => {
          const v: VenueRecord = { id: randomUUID(), name, address: null, category: 'bar', lat: -23.55, lng: -46.63, isSample: false };
          await h.places.createVenue(v);
          return v.id;
        };
        const v1 = await mk('Bar A');
        const v2 = await mk('Bar B');
        assert.deepEqual(await h.venueStories.getPrefs(ana), { hideAll: false });
        await h.venueStories.setMuted(ana, v1, true);
        await h.venueStories.setMuted(ana, v1, true);
        await h.venueStories.setMuted(ana, v2, true);
        await h.venueStories.setMuted(bia, v1, true);
        assert.deepEqual(await h.venueStories.listMuted(ana), [v1, v2].sort());
        await h.venueStories.setMuted(ana, v1, false);
        assert.deepEqual(await h.venueStories.listMuted(ana), [v2]);
        await h.venueStories.setPrefs(ana, { hideAll: true });
        assert.deepEqual(await h.venueStories.getPrefs(ana), { hideAll: true });
        assert.deepEqual(await h.venueStories.getPrefs(bia), { hideAll: false });
        await h.venueStories.setPrefs(ana, { hideAll: false });
        assert.deepEqual(await h.venueStories.getPrefs(ana), { hideAll: false });
      });
    });
  });
}
