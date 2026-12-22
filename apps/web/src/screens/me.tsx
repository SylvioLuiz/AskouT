import { useEffect, useState } from 'react';
import { WhoWasThereToggle } from './discovery.tsx';
import { NOW_RADIUS_CHOICES_KM, nowRadiusKm, setNowRadiusKm } from '../lib/now-radius.ts';
import type { CSSProperties, FormEvent, ReactNode } from 'react';
import { Avatar, Button, Confirm, EmptyState, ErrorState, Field, Loading, Notice, PageHead, PersonRow } from '../components/ui.tsx';
import { MuteCard, PushCard, PushTestCard, SoundCard } from '../components/notifications.tsx';
import { EventReminderCard } from '../components/event-reminders.tsx';
import { api } from '../client.ts';
import { useAuthContext, useUser } from '../auth.tsx';
import { useAsync, useTitle } from '../hooks.ts';
import { formatWhen } from '../lib/chat.ts';
import { readPersonalize, savePersonalize } from '../lib/dwell.ts';
import { toApiError } from '../lib/errors.ts';
import { roundCoordinate } from '../lib/boost.ts';
import { pluralize } from '../lib/format.ts';
import { statusLabel } from '../lib/meetup.ts';
import type { RegionView } from '../lib/types.ts';
import { applyTheme, readTheme, saveTheme, syncWidgetTheme, THEME_LABELS } from '../lib/theme.ts';
import { MUSIC_GENRES, saveThemes, themeLabel, THEMES, userThemes } from '../lib/themes.ts';
import { useThemes } from '../lib/use-themes.ts';
import type { ThemeId } from '../lib/themes.ts';
import { GenreChecklist, GenrePicker, TasteChecklist, TastePicker, toggleTaste } from '../components/tastes.tsx';
import type { ThemeChoice } from '../lib/theme.ts';
import { BIO_MAX, bioProblem, compact, displayNameProblem } from '../lib/validation.ts';
import { InviteSheet } from '../components/invite.tsx';
import { ONLINE_CHANGED_EVENT } from '../components/online-presence.tsx';
import { ConnectContactsCard } from '../components/connect-contacts.tsx';
import { PeopleSearch } from '../components/people-search.tsx';
import { matchesPerson } from '../lib/people-search.ts';
import { ActivityKindIcon, ActivityLog } from '../components/activity-log.tsx';
import { PastFlashes } from '../components/past-flashes.tsx';
import { INTERACTIONS_TABS, interactionsPath, tabFromSlug, type InteractionsTab } from '../lib/activity-log.ts';
import { PhotoPickerSheet } from '../components/photo-picker.tsx';
import { AvatarCropper } from '../components/avatar-cropper.tsx';
import { AvatarViewer } from '../components/photo-viewer.tsx';
import { AlertIcon, BellIcon, BlockIcon, BoltIcon, CalendarIcon, CameraIcon, HeartIcon, ChevronLeftIcon, ChevronRightIcon, DocIcon, GlobeIcon, HelpIcon, LinkIcon, ListIcon, LockIcon, LogoutIcon, MoonIcon, ShieldIcon, SunIcon, TagIcon, UserIcon, UsersIcon } from '../components/icons.tsx';
import { formatPhone, normalizePhone } from '../lib/phone.ts';
import { supportMailto } from '../lib/help-mailto.ts';
import { downloadJson } from '../lib/account.ts';
import { birthDateProblem, MIN_ACCOUNT_AGE, ageOnDate, todayIso } from '../lib/age.ts';
import { Link, navigate, useSearch } from '../router.tsx';
import { LOCALES, chooseLocale, getLocale, intlLocale, t } from '../lib/i18n/index.ts';

/** Versão mostrada no rodapé das configurações. */
const APP_VERSION = (import.meta.env['VITE_APP_VERSION'] as string | undefined) ?? '0.1.0';

type Message = { tone: 'ok' | 'error'; text: string } | undefined;

/** Foto escolhida que ainda não foi salva: já enquadrada no círculo (data URL JPEG), ou o pedido de remover. */
type PendingPhoto = { image: string } | 'remove' | undefined;

/**
 * Editar perfil: foto, nome, descrição, celular e data de nascimento num formulário só.
 * Nada é gravado até tocar em "Salvar alterações"; aí vai tudo o que mudou de uma vez.
 */
export function EditProfileScreen() {
  useTitle(t('Editar perfil'));
  const user = useUser();
  const { setOwnProfile } = useAuthContext();
  const view = useAsync(() => Promise.all([api.getProfile(user.profile.username), api.getPhone(), api.ageStatus()]), [user.profile.username]);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [phone, setPhone] = useState('');
  const [birth, setBirth] = useState('');
  const [photo, setPhoto] = useState<PendingPhoto>();
  const [photoOpen, setPhotoOpen] = useState(false);
  const [cropFile, setCropFile] = useState<File>();
  const [viewOpen, setViewOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<Message>();
  const [saving, setSaving] = useState(false);
  // O que está salvo no servidor, para mandar só o que mudou.
  const [saved, setSaved] = useState<{ displayName: string; bio: string; phone: string; birth: string; avatarUrl: string | null } | undefined>();

  const loaded = view.data;
  useEffect(() => {
    if (!loaded) return;
    const [profileView, phoneView, age] = loaded;
    const now = { displayName: profileView.profile.displayName, bio: profileView.profile.bio ?? '', phone: phoneView.phone ? formatPhone(phoneView.phone) : '', birth: age.birthDate ?? '', avatarUrl: profileView.profile.avatarUrl };
    setSaved(now);
    setDisplayName(now.displayName);
    setBio(now.bio);
    setPhone(now.phone);
    setBirth(now.birth);
    setPhoto(undefined);
  }, [loaded]);

  if (view.loading && !loaded) return <Loading shape="profile" />;
  if (view.error && !loaded) return <ErrorState message={view.error.message} onRetry={view.reload} />;
  if (!loaded || !saved) return null;
  const age = loaded[2];
  const support = supportMailto(import.meta.env['VITE_SUPPORT_EMAIL'] as string | undefined, user.profile.username);

  const shownAvatar = photo === 'remove' ? null : photo ? photo.image : saved.avatarUrl;
  const changed = photo !== undefined || displayName !== saved.displayName || bio !== saved.bio || phone !== saved.phone || (!age.locked && birth !== saved.birth);

  function problems(): Record<string, string> {
    const birthProblem =
      age.locked || birth === saved!.birth
        ? undefined
        : (birthDateProblem(birth, new Date()) ?? (ageOnDate(birth, new Date()) < MIN_ACCOUNT_AGE ? t('O AskouT é para quem tem {MIN_ACCOUNT_AGE} anos ou mais', { MIN_ACCOUNT_AGE }) : undefined));
    const phoneProblem = phone.trim() !== '' && phone !== saved!.phone && !normalizePhone(phone) ? t('Informe o celular com DDD, ex.: (99) 99999-9999') : undefined;
    return compact({ displayName: displayNameProblem(displayName, true), bio: bioProblem(bio), phone: phoneProblem, birthDate: birthProblem });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const found = problems();
    setErrors(found);
    setMessage(undefined);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    const next = { ...saved! };
    try {
      if (photo !== undefined) {
        const image = photo === 'remove' ? null : photo.image;
        const updated = await api.setProfilePhoto(image);
        next.avatarUrl = updated.avatarUrl;
        setPhoto(undefined);
      }
      if (displayName !== saved!.displayName || bio !== saved!.bio || photo !== undefined) {
        const updated = await api.updateProfile({ displayName: displayName.trim(), bio: bio.trim() });
        setOwnProfile({ userId: updated.userId, username: updated.username, displayName: updated.displayName, avatarUrl: updated.avatarUrl, isPrivate: updated.isPrivate });
        next.displayName = updated.displayName;
        next.bio = updated.bio ?? '';
        next.avatarUrl = updated.avatarUrl;
      }
      if (phone !== saved!.phone) {
        const result = await api.setPhone(phone.trim() === '' ? null : phone);
        next.phone = result.phone ? formatPhone(result.phone) : '';
      }
      if (!age.locked && birth !== saved!.birth) {
        const result = await api.correctBirthDate(birth);
        next.birth = result.birthDate ?? '';
      }
      setSaved(next);
      setDisplayName(next.displayName);
      setBio(next.bio);
      setPhone(next.phone);
      setBirth(next.birth);
      setMessage({ tone: 'ok', text: t('Perfil atualizado.') });
    } catch (failure) {
      // O que já foi gravado antes do erro continua salvo.
      setSaved(next);
      const error = toApiError(failure);
      setErrors(error.fields);
      setMessage(Object.keys(error.fields).length === 0 ? { tone: 'error', text: error.message } : undefined);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Cabeçalho fixo como em apps nativos: voltar · título · Salvar sempre à vista. */}
      <header className="edithead">
        <Link to="/perfil" className="pagehead__back" aria-label={t('Voltar')}>
          <ChevronLeftIcon />
        </Link>
        <h1 className="edithead__title">{t('Editar perfil')}</h1>
        <button type="submit" form="edit-profile" className="edithead__save" disabled={!changed || saving} aria-busy={saving || undefined}>
          {saving ? t('Salvando…') : t('Salvar')}
        </button>
      </header>
      {photoOpen ? (
        <PhotoPickerSheet
          hasPhoto={shownAvatar !== null}
          onPick={setCropFile}
          onRemove={() => setPhoto(saved.avatarUrl ? 'remove' : undefined)}
          onView={() => setViewOpen(true)}
          onClose={() => setPhotoOpen(false)}
        />
      ) : null}
      {cropFile ? (
        <AvatarCropper
          file={cropFile}
          onCancel={() => setCropFile(undefined)}
          onDone={(image) => {
            setPhoto({ image });
            setCropFile(undefined);
          }}
        />
      ) : null}
      {viewOpen && shownAvatar ? <AvatarViewer url={shownAvatar} onClose={() => setViewOpen(false)} /> : null}
      <form id="edit-profile" className="form form--flat" onSubmit={save} noValidate>
        <div className="photoedit">
          <button type="button" className="avatarbtn" onClick={() => setPhotoOpen(true)} aria-label={t('Editar foto')} aria-haspopup="dialog">
            <Avatar profile={{ userId: user.profile.userId, username: user.profile.username, displayName: displayName || user.profile.displayName, avatarUrl: shownAvatar }} size={96} />
          </button>
          <button type="button" className="photoedit__link" onClick={() => setPhotoOpen(true)} aria-haspopup="dialog">
            {t('Editar foto')}
          </button>
          {photo !== undefined ? <span className="muted photoedit__note">{t('A foto muda quando você salvar.')}</span> : null}
        </div>
        <Field label={t('Nome')} value={displayName} onChange={setDisplayName} error={errors['displayName']} maxLength={60} autoComplete="name" />
        <Field label={t('Descrição')} value={bio} onChange={setBio} error={errors['bio']} hint={`${Array.from(bio).length}/${BIO_MAX}`} multiline maxLength={BIO_MAX + 20} />
        <Field
          label={t('Celular')}
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={setPhone}
          error={errors['phone']}
          autoComplete="tel"
          maxLength={25}
          placeholder="(99) 99999-9999"
          hint={t('Não aparece para ninguém. Serve para seus amigos acharem você pela agenda do celular.')}
        />
        {age.locked ? (
          <p className="muted">
            {t('Pela data cadastrada, você ainda não tem 18 anos, então não dá para trocá-la por aqui. Se foi um erro de digitação,')}{' '}
            {support ? <a href={support}>{t('fale com o suporte')}</a> : t('fale com o suporte')}.
          </p>
        ) : (
          <Field
            label={t('Data de nascimento')}
            type="date"
            value={birth}
            onChange={setBirth}
            error={errors['birthDate']}
            max={todayIso()}
            autoComplete="bday"
            hint={age.declared ? t('Ela não aparece para ninguém. Serve para confirmar que você tem 18 anos ou mais.') : t('Você ainda não informou. Precisamos dela para confirmar que você tem 18 anos ou mais.')}
          />
        )}
        <Link to="/perfil/editar/gostos" className="menulist__item editlink">
          <span className="menulist__lead" aria-hidden="true">
            <HeartIcon />
          </span>
          <span className="menulist__label">{t('Personalizar o seu gosto')}</span>
          <ChevronRightIcon />
        </Link>
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      </form>
    </>
  );
}

/**
 * Editar perfil › Personalizar o seu gosto, em duas telas: primeiro a lista de tipos (um check por tipo, sem juntar) e,
 * depois de escolher, a lista de estilos musicais. Só grava na conta ao salvar a segunda.
 */
export function EditTastesScreen() {
  useTitle(t('Personalizar o seu gosto'));
  const user = useUser();
  const { setSessionUser } = useAuthContext();
  useThemes();
  const [step, setStep] = useState<0 | 1>(0);
  const [chosen, setChosen] = useState<ReadonlySet<ThemeId>>(() => new Set(userThemes(safeLocalStorage(), user)));
  const [genres, setGenres] = useState<ReadonlySet<string>>(() => new Set(user.musicGenres ?? []));
  const [message, setMessage] = useState<Message>();
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    setMessage(undefined);
    try {
      const saved = await api.setTastes(THEMES.map((x) => x.id).filter((x) => chosen.has(x)), MUSIC_GENRES.map((g) => g.id).filter((x) => genres.has(x)));
      saveThemes(safeLocalStorage(), user.id, saved.tastes as ThemeId[]);
      setSessionUser({ ...user, tastes: saved.tastes, musicGenres: saved.musicGenres ?? [] });
      navigate('/perfil/editar');
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
      setSaving(false);
    }
  }
  return (
    <>
      <PageHead title={t('Personalizar o seu gosto')} back="/perfil/editar" />
      {step === 0 ? (
        <>
          <p className="setting__help">{t('Marque os tipos de rolê que você curte. O Explorar já abre filtrado por eles. Sem nenhum marcado, mostramos tudo.')}</p>
          <TasteChecklist chosen={chosen} onToggle={(id) => setChosen((cur) => toggleTaste(cur, id) as Set<ThemeId>)} />
          <div className="checklist__actions">
            <Button onClick={() => setStep(1)}>{t('Continuar')}</Button>
          </div>
        </>
      ) : (
        <>
          <p className="setting__help">{t('Agora o estilo musical que você curte.')}</p>
          <GenreChecklist chosen={genres} onToggle={(id) => setGenres((cur) => toggleTaste(cur, id))} disabled={saving} />
          {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
          <div className="checklist__actions">
            <Button variant="secondary" onClick={() => setStep(0)} disabled={saving}>{t('Voltar')}</Button>
            <Button onClick={() => void save()} disabled={saving}>{saving ? t('Salvando…') : t('Salvar')}</Button>
          </div>
        </>
      )}
    </>
  );
}

/** Uma linha da central de configurações: ícone, rótulo, valor atual (opcional) e seta. */
function SettingsRow({ to, icon, label, value }: { to: string; icon: ReactNode; label: string; value?: string | undefined }) {
  return (
    <li>
      <Link to={to} className="menulist__item">
        <span className="menulist__lead" aria-hidden="true">
          {icon}
        </span>
        <span className="menulist__label">{label}</span>
        {value ? <span className="menulist__value">{value}</span> : null}
        <ChevronRightIcon />
      </Link>
    </li>
  );
}

/**
 * Central de configurações, no padrão dos apps grandes (Instagram, WhatsApp, iOS):
 * cartão da conta no topo, grupos com título, cada linha mostrando o valor atual, e "Sair" por último.
 */
export function SettingsScreen() {
  useTitle(t('Configurações e privacidade'));
  const user = useUser();
  const { signOut } = useAuthContext();
  const theme = readTheme(window.localStorage);
  const language = LOCALES.find((item) => item.code === getLocale())?.label;
  const radius = nowRadiusKm();
  useThemes();
  const tastes = userThemes(safeLocalStorage(), user);
  return (
    <>
      <PageHead title={t('Configurações e privacidade')} back="/perfil" />
      <Link to="/perfil/editar" className="settingshub__account">
        <Avatar profile={user.profile} size={56} />
        <span className="settingshub__who">
          <span className="settingshub__name">{user.profile.displayName}</span>
          <span className="settingshub__sub">@{user.profile.username}</span>
          <span className="settingshub__sub">{t('Editar perfil, foto e dados pessoais')}</span>
        </span>
        <ChevronRightIcon />
      </Link>

      <h2 className="settingshub__group">{t('Sua conta')}</h2>
      <ul className="menulist">
        <SettingsRow to="/configuracao/conta" icon={<UserIcon />} label={t('Informações da conta')} />
        <SettingsRow to="/configuracao/senha" icon={<LockIcon />} label={t('Senha e segurança')} />
        <SettingsRow to="/configuracao/contas-vinculadas" icon={<LinkIcon />} label={t('Contas vinculadas')} />
        <SettingsRow to="/configuracao/verificacao-em-duas-etapas" icon={<ShieldIcon />} label={t('Verificação em duas etapas')} />
        <SettingsRow to="/configuracao/privacidade-e-dados" icon={<ShieldIcon />} label={t('Privacidade e dados')} />
      </ul>

      <h2 className="settingshub__group">{t('Como você usa o AskouT')}</h2>
      <ul className="menulist">
        <SettingsRow to="/configuracao/notificacoes" icon={<BellIcon />} label={t('Notificações')} />
        <SettingsRow to="/configuracao/gostos" icon={<HeartIcon />} label={t('Seus gostos')} value={tastesSummary(tastes)} />
        <SettingsRow to="/configuracao/encontros" icon={<CalendarIcon />} label={t('Seus encontros')} />
        <SettingsRow to="/configuracao/now" icon={<BoltIcon />} label={t('NOW')} value={radius === null ? t('Automático') : `${radius} km`} />
      </ul>

      <h2 className="settingshub__group">{t('Quem pode ver seu conteúdo')}</h2>
      <ul className="menulist">
        <SettingsRow to="/privacidade" icon={<ShieldIcon />} label={t('Privacidade da conta')} value={user.profile.isPrivate ? t('Privada') : t('Pública')} />
        <SettingsRow to="/configuracao/publicacoes-marcadas" icon={<TagIcon />} label={t('Publicações marcadas')} />
        <SettingsRow to="/amigos" icon={<UsersIcon />} label={t('Amigos')} />
        <SettingsRow to="/bloqueados" icon={<BlockIcon />} label={t('Pessoas bloqueadas')} />
      </ul>

      <h2 className="settingshub__group">{t('Preferências do app')}</h2>
      <ul className="menulist">
        <SettingsRow to="/tema" icon={theme === 'dark' ? <MoonIcon /> : <SunIcon />} label={t('Tema')} value={theme === 'system' ? t('Automático') : THEME_LABELS[theme]} />
        <SettingsRow to="/tema" icon={<GlobeIcon />} label={t('Idioma')} value={language} />
      </ul>

      <h2 className="settingshub__group">{t('Suporte e sobre')}</h2>
      <ul className="menulist">
        <SettingsRow to="/ajuda" icon={<HelpIcon />} label={t('Central de ajuda')} />
        <SettingsRow to="/configuracao/denuncias" icon={<AlertIcon />} label={t('Suas denúncias')} />
        <SettingsRow to="/termos-de-uso" icon={<DocIcon />} label={t('Termos de Uso')} />
        <SettingsRow to="/politica-de-privacidade" icon={<DocIcon />} label={t('Política de Privacidade')} />
        <SettingsRow to="/padroes-de-seguranca-infantil" icon={<ShieldIcon />} label={t('Segurança infantil')} />
      </ul>

      <h2 className="settingshub__group">{t('Login')}</h2>
      <ul className="menulist">
        <li>
          <button type="button" className="menulist__item menulist__item--danger menulist__item--start" onClick={signOut}>
            <span className="menulist__lead" aria-hidden="true">
              <LogoutIcon />
            </span>
            <span className="menulist__label">{t('Sair de @{username}', { username: user.profile.username })}</span>
          </button>
        </li>
      </ul>
      <p className="settingshub__foot">AskouT · {t('versão {version}', { version: APP_VERSION })}</p>
    </>
  );
}

/** Informações da conta: dados de login, baixar uma cópia dos dados e apagar a conta (LGPD). */
export function AccountInfoScreen() {
  useTitle(t('Informações da conta'));
  const user = useUser();
  return (
    <>
      <PageHead title={t('Informações da conta')} back="/configuracao" />
      <dl className="eventpage__facts">
        <div>
          <dt>{t('Usuário')}</dt>
          <dd>@{user.profile.username}</dd>
        </div>
        <div>
          <dt>{t('E-mail')}</dt>
          <dd>{user.email}</dd>
        </div>
      </dl>
      <p className="muted">{t('Ainda não dá para trocar o e-mail por aqui.')}</p>
      <nav className="linklist" aria-label={t('Sua conta')}>
        <Link to="/perfil/editar">{t('Celular e data de nascimento')}</Link>
        <Link to="/configuracao/senha">{t('Trocar senha')}</Link>
      </nav>
      <MyDataSection />
    </>
  );
}

/** Notificações: avisos no aparelho e silenciar por um tempo. */
export function NotificationSettingsScreen() {
  useTitle(t('Notificações'));
  return (
    <>
      <PageHead title={t('Notificações')} back="/configuracao" />
      <h2 className="profile__section">{t('Avisos no aparelho')}</h2>
      <PushCard />
      <PushTestCard />
      <h2 className="profile__section">{t('Lembretes de eventos')}</h2>
      <EventReminderCard />
      <h2 className="profile__section">{t('Silenciar push')}</h2>
      <MuteCard />
      <h2 className="profile__section">{t('Som dos avisos')}</h2>
      <SoundCard />
    </>
  );
}

function safeLocalStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Valor curto da linha "Seus gostos": "Tudo", um nome, ou o primeiro e quantos mais. */
function tastesSummary(tastes: readonly ThemeId[]): string {
  const [first] = tastes;
  if (first === undefined || tastes.length === THEMES.length) return t('Tudo');
  return tastes.length === 1 ? themeLabel(first) : t('{first} e mais {count}', { first: themeLabel(first), count: tastes.length - 1 });
}

/**
 * Seus gostos: os mesmos do cadastro, editáveis depois. Cada toque já salva na conta (vale em qualquer aparelho) e vira o
 * filtro inicial do Explorar.
 */
export function TastesSettingsScreen() {
  useTitle(t('Seus gostos'));
  const user = useUser();
  const { setSessionUser } = useAuthContext();
  useThemes();
  const [chosen, setChosen] = useState<ReadonlySet<ThemeId>>(() => new Set(userThemes(safeLocalStorage(), user)));
  const [genres, setGenres] = useState<ReadonlySet<string>>(() => new Set(user.musicGenres ?? []));
  const [message, setMessage] = useState<Message>();
  const [saving, setSaving] = useState(false);
  async function toggleGenre(id: string) {
    const before = genres;
    const next = toggleTaste(genres, id);
    setGenres(next);
    setSaving(true);
    setMessage(undefined);
    try {
      const saved = await api.setTastes([...chosen], MUSIC_GENRES.map((g) => g.id).filter((x) => next.has(x)));
      setSessionUser({ ...user, tastes: saved.tastes, musicGenres: saved.musicGenres ?? [] });
      setMessage({ tone: 'ok', text: t('Gostos salvos.') });
    } catch (failure) {
      setGenres(before);
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setSaving(false);
    }
  }
  async function toggle(ids: readonly ThemeId[]) {
    const before = chosen;
    const next = toggleTaste(chosen, ids);
    const tastes = THEMES.map((theme) => theme.id).filter((x) => next.has(x));
    setChosen(next);
    setSaving(true);
    setMessage(undefined);
    try {
      const saved = await api.setTastes(tastes);
      saveThemes(safeLocalStorage(), user.id, saved.tastes as ThemeId[]);
      setSessionUser({ ...user, tastes: saved.tastes });
      setMessage({ tone: 'ok', text: t('Gostos salvos.') });
    } catch (failure) {
      setChosen(before);
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <PageHead title={t('Seus gostos')} back="/configuracao" />
      <p className="setting__help">{t('Escolha os rolês que você curte. O Explorar já abre filtrado por eles. Sem nenhum marcado, mostramos tudo.')}</p>
      <TastePicker chosen={chosen} onToggle={toggle} disabled={saving} />
      <p className="setting__help">{t('Música que você curte')}</p>
      <GenrePicker chosen={genres} onToggle={toggleGenre} disabled={saving} />
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </>
  );
}

/** Preferências do NOW. */
export function NowSettingsScreen() {
  useTitle(t('NOW'));
  return (
    <>
      <PageHead title={t('NOW')} back="/configuracao" />
      <NowRadiusSetting />
    </>
  );
}

/** Stories de locais: desligar de vez, ou desfazer o "não tenho interesse" de um local. */
function VenueStoriesSetting() {
  const settings = useAsync(() => api.venueStorySettings(), []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | undefined>();
  const data = settings.data;
  async function change(hide: boolean) {
    setBusy(true);
    setMessage(undefined);
    try {
      await api.setVenueStorySettings(hide);
      settings.reload();
    } catch (failure) {
      setMessage(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }
  async function unmute(venueId: string) {
    setBusy(true);
    setMessage(undefined);
    try {
      await api.muteVenueStories(venueId, false);
      settings.reload();
    } catch (failure) {
      setMessage(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data) return settings.error ? <Notice tone="error">{settings.error.message}</Notice> : null;
  return (
    <>
      {message ? <Notice tone="error">{message}</Notice> : null}
      <section className="setting">
        <div className="setting__text">
          <h2 className="setting__title" id="stories-locais-titulo">
            {t('Não ver flashes de locais')}
          </h2>
          <p className="setting__help">{t('Esconde os flashes de bares, casas e organizações na página inicial e no Rolando agora. Os flashes dos seus amigos continuam.')}</p>
        </div>
        <button type="button" role="switch" aria-checked={data.hideVenueStories} aria-labelledby="stories-locais-titulo" className="switch" onClick={() => void change(!data.hideVenueStories)} disabled={busy}>
          <span className="switch__thumb" />
        </button>
      </section>
      {data.mutedVenues.length > 0 ? (
        <section className="setting setting--stack">
          <h2 className="setting__title">{t('Locais sem interesse')}</h2>
          <ul className="linklist" aria-label={t('Locais sem interesse')}>
            {data.mutedVenues.map((v) => (
              <li key={v.id}>
                <span>{v.name}</span>{' '}
                <Button variant="quiet" small disabled={busy} onClick={() => void unmute(v.id)}>
                  {t('Voltar a mostrar')}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** Até onde buscar rolês entre você e o amigo num encontro do NOW. Fica salvo neste aparelho. */
function NowRadiusSetting() {
  const [km, setKm] = useState<number | null>(() => nowRadiusKm());
  function choose(next: number | null) {
    setKm(next);
    setNowRadiusKm(next);
  }
  const auto = km === null;
  // A barra anda pelas distâncias da lista (2, 5, 10... km), não por km soltos: são os raios que a busca entende.
  const index = auto ? NOW_RADIUS_CHOICES_KM.indexOf(10) : Math.max(0, NOW_RADIUS_CHOICES_KM.indexOf(km));
  const last = NOW_RADIUS_CHOICES_KM.length - 1;
  return (
    <section className="setting setting--stack">
      <div>
        <h2 className="setting__title">{t('Distância dos locais no NOW')}</h2>
        <p className="setting__help">{t('Até quantos km do meio do caminho entre você e o amigo buscar bares e eventos.')}</p>
      </div>
      <div className="nowrange__auto">
        <div className="setting__text">
          <h3 className="setting__title" id="now-raio-auto">
            {t('Automático')}
          </h3>
          <p className="setting__help">{t('A busca cresce quanto mais longe vocês estão.')}</p>
        </div>
        <button type="button" role="switch" aria-checked={auto} aria-labelledby="now-raio-auto" className="switch" onClick={() => choose(auto ? NOW_RADIUS_CHOICES_KM[index] ?? 10 : null)}>
          <span className="switch__thumb" />
        </button>
      </div>
      {auto ? null : (
        <div className="nowrange">
          <div className="nowrange__head">
            <label htmlFor="now-raio" className="nowrange__label">
              {t('Buscar até')}
            </label>
            <output htmlFor="now-raio" className="nowrange__value">
              {NOW_RADIUS_CHOICES_KM[index]} km
            </output>
          </div>
          <input
            id="now-raio"
            className="nowrange__input"
            type="range"
            min={0}
            max={last}
            step={1}
            value={index}
            aria-valuetext={`${NOW_RADIUS_CHOICES_KM[index]} km`}
            style={{ '--fill': `${(index / last) * 100}%` } as CSSProperties}
            onChange={(event) => choose(NOW_RADIUS_CHOICES_KM[Number(event.currentTarget.value)] ?? null)}
          />
          <div className="nowrange__ends" aria-hidden="true">
            <span>{NOW_RADIUS_CHOICES_KM[0]} km</span>
            <span>{NOW_RADIUS_CHOICES_KM[last]} km</span>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Mensagens de quem você não segue: por padrão viram solicitação. Perfil público (ex.: página de um local) pode
 * receber direto na caixa de conversas. No perfil privado a opção não vale.
 */
function OpenMessagesSetting({ isPrivate }: { isPrivate: boolean }) {
  const settings = useAsync(() => api.messageSettings(), []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const on = settings.data?.openDms === true;

  async function toggle() {
    setBusy(true);
    setProblem(undefined);
    try {
      settings.setData(await api.setMessageSettings(!on));
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  if (!settings.data) return null;
  return (
    <section className="setting">
      <div className="setting__text">
        <h2 className="setting__title" id="mensagens-titulo">
          {t('Receber mensagens de qualquer pessoa')}
        </h2>
        <p className="setting__help">
          {isPrivate
            ? t('Só para perfil público. No perfil privado, mensagens de quem você não segue chegam como solicitação.')
            : t('Mensagens de quem você não segue chegam direto nas suas conversas, sem passar pelas solicitações. Bom para páginas de locais e organizadores.')}
        </p>
        {problem ? <Notice tone="error">{problem}</Notice> : null}
      </div>
      <button type="button" role="switch" aria-checked={on && !isPrivate} aria-labelledby="mensagens-titulo" className="switch" onClick={toggle} disabled={busy || isPrivate}>
        <span className="switch__thumb" />
      </button>
    </section>
  );
}

/**
 * Marcações automáticas: ligada, quem marca você (perfil público: qualquer pessoa; privado: só amigos) não precisa
 * esperar sua aprovação. Começa desligada: toda marcação pede aprovação.
 */
function AutoTagsSetting() {
  const settings = useAsync(() => api.tagSettings(), []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const on = settings.data?.autoTags === true;

  async function toggle() {
    setBusy(true);
    setProblem(undefined);
    try {
      settings.setData(await api.setTagSettings(!on));
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  if (!settings.data) return null;
  return (
    <section className="setting">
      <div className="setting__text">
        <h2 className="setting__title" id="marcacoes-titulo">
          {t('Aceitar marcações automaticamente')}
        </h2>
        <p className="setting__help">
          {on
            ? settings.data.isPrivate
              ? t('Marcações de amigos entram direto no seu perfil. Em evento, sua presença fica confirmada. Dá para tirar quando quiser.')
              : t('Marcações de qualquer pessoa entram direto no seu perfil. Em evento, sua presença fica confirmada. Dá para tirar quando quiser.')
            : t('Desligado: toda marcação espera você aprovar antes de aparecer no seu perfil.')}
        </p>
        {problem ? <Notice tone="error">{problem}</Notice> : null}
      </div>
      <button type="button" role="switch" aria-checked={on} aria-labelledby="marcacoes-titulo" className="switch" onClick={toggle} disabled={busy}>
        <span className="switch__thumb" />
      </button>
    </section>
  );
}

/** Bolinha verde de online: amigos e quem conversa com você veem quando está com o app aberto. Desligada, você também não vê a dos outros. */
function ShowOnlineSetting() {
  const settings = useAsync(() => api.presenceSettings(), []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const on = settings.data?.showOnline !== false;

  async function toggle() {
    setBusy(true);
    setProblem(undefined);
    try {
      settings.setData(await api.setPresenceSettings(!on));
      window.dispatchEvent(new Event(ONLINE_CHANGED_EVENT));
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  if (!settings.data) return null;
  return (
    <section className="setting">
      <div className="setting__text">
        <h2 className="setting__title" id="online-titulo">
          {t('Mostrar quando estou online')}
        </h2>
        <p className="setting__help">{t('Amigos e pessoas com quem você conversa veem uma bolinha verde na sua foto enquanto você está com o app aberto. Desligado, você também não vê quem está online.')}</p>
        {problem ? <Notice tone="error">{problem}</Notice> : null}
      </div>
      <button type="button" role="switch" aria-checked={on} aria-labelledby="online-titulo" className="switch" onClick={toggle} disabled={busy}>
        <span className="switch__thumb" />
      </button>
    </section>
  );
}

export function PrivacyScreen() {
  useTitle(t('Privacidade'));
  const user = useUser();
  const { setOwnProfile } = useAuthContext();
  const [isPrivate, setIsPrivate] = useState(user.profile.isPrivate);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>();
  /** Muda quando as recomendações personalizadas são ligadas ou desligadas, para a região refletir isso. */
  const [personalizeRev, setPersonalizeRev] = useState(0);

  async function toggle() {
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await api.setPrivacy(!isPrivate);
      setIsPrivate(result.isPrivate);
      setOwnProfile({ ...user.profile, isPrivate: result.isPrivate });
      setMessage({
        tone: 'ok',
        text: result.isPrivate
          ? t('Seu perfil agora é privado. Quem já segue continua seguindo; novos seguidores precisam da sua aprovação.')
          : result.acceptedPending > 0
            ? t('Seu perfil agora é público. {accepted}.', { accepted: pluralize(result.acceptedPending, t('pedido pendente foi aceito'), t('pedidos pendentes foram aceitos')) })
            : t('Seu perfil agora é público.'),
      });
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title={t('Privacidade')} back="/configuracao" />
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <section className="setting">
        <div className="setting__text">
          <h2 className="setting__title" id="privado-titulo">
            {t('Perfil privado')}
          </h2>
          <p className="setting__help">{t('Com o perfil privado, só quem você aprova vê seus eventos postados, sua agenda e suas conexões.')}</p>
        </div>
        <button type="button" role="switch" aria-checked={isPrivate} aria-labelledby="privado-titulo" className="switch" onClick={toggle} disabled={busy}>
          <span className="switch__thumb" />
        </button>
      </section>
      <OpenMessagesSetting isPrivate={isPrivate} />
      <ShowOnlineSetting />
      <AutoTagsSetting />
      <WhoWasThereToggle />
      <PersonalizeSetting userId={user.profile.userId} onChange={() => setPersonalizeRev((n) => n + 1)} />
      <RegionSetting key={personalizeRev} userId={user.profile.userId} />
      <nav className="linklist" aria-label={t('Privacidade')}>
        <Link to="/atividades">{t('Pedidos para seguir')}</Link>
        <Link to="/bloqueados">{t('Pessoas bloqueadas')}</Link>
        <Link to={`/u/${encodeURIComponent(user.profile.username)}`}>{t('Ver como os outros veem')}</Link>
        <Link to="/politica-de-privacidade">{t('Política de Privacidade')}</Link>
        <Link to="/termos-de-uso">{t('Termos de Uso')}</Link>
      </nav>
      <nav className="linklist" aria-label={t('Seus dados')}>
        <Link to="/configuracao/privacidade-e-dados">{t('Privacidade e dados: consentimentos, baixar dados ou apagar a conta')}</Link>
      </nav>
      <VenueStoriesSetting />
    </>
  );
}

/** Seus dados: baixar uma cópia ou apagar a conta (LGPD). */
function MyDataSection() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>();

  async function download() {
    setBusy(true);
    setMessage(undefined);
    try {
      const file = await api.exportMyData();
      downloadJson(file.filename, file.data);
      setMessage({ tone: 'ok', text: t('Pronto. O arquivo com os seus dados foi baixado. Ele não inclui fotos e vídeos, só o registro de que existem.') });
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="setting setting--stack">
      <div>
        <h3 className="setting__title">{t('Seus dados')}</h3>
        <p className="setting__help">{t('Baixe uma cópia do que o AskouT guarda sobre você, ou apague a sua conta.')}</p>
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <Button variant="secondary" loading={busy} onClick={() => download()}>
        {t('Baixar meus dados')}
      </Button>
      <Link className="btn btn--quiet btn--danger-text" to="/privacidade/apagar-conta">
        {t('Apagar minha conta')}
      </Link>
    </section>
  );
}

/** Recomendações que usam o tempo que você fica em cada conteúdo. Ligado por padrão; dá para desligar e apagar o histórico. */
function PersonalizeSetting({ userId, onChange }: { userId: string; onChange: () => void }) {
  const [on, setOn] = useState(() => readPersonalize(userId));
  const [busy, setBusy] = useState(false);
  const [askErase, setAskErase] = useState(false);
  const [message, setMessage] = useState<Message>();

  async function change() {
    const next = !on;
    setOn(next);
    savePersonalize(userId, next);
    if (next) {
      setMessage({ tone: 'ok', text: t('Recomendações personalizadas ligadas.') });
      onChange();
      return;
    }
    // Desligar também apaga o que já foi medido e a região (sem comportamento, não há Match).
    setBusy(true);
    try {
      await Promise.all([api.eraseDwell(), api.clearRegion()]);
      setMessage({ tone: 'ok', text: t('Desligado. Apagamos o seu histórico de tempo na tela, de buscas e a sua região. Você ainda vê o que os amigos fizeram, mas sem usar o seu comportamento.') });
    } catch (failure) {
      setMessage({ tone: 'error', text: t('Desligamos, mas não deu para apagar o histórico agora: {message}', { message: toApiError(failure).message }) });
    } finally {
      setBusy(false);
      onChange();
    }
  }

  async function erase() {
    setAskErase(false);
    setBusy(true);
    try {
      const r = await api.eraseDwell();
      setMessage({ tone: 'ok', text: r.removed > 0 ? t('Histórico apagado.') : t('Não havia nada para apagar.') });
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <section className="setting">
        <div className="setting__text">
          <h2 className="setting__title" id="personalizar-titulo">
            {t('Recomendações personalizadas')}
          </h2>
          <p className="setting__help">{t('O app mede quanto tempo você fica em cada post ou evento, o que você curte, comenta, compartilha e confirma presença, e com quem você mais conversa (só quando e com quem, nunca o texto). Usa isso, junto com o que seus amigos mais próximos foram ou curtiram (com peso menor que o seu), para montar o bloco “Para você”. As medições ficam 60 dias e ninguém vê. A equipe vê apenas totais, nunca o seu histórico.')}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-labelledby="personalizar-titulo" className="switch" onClick={() => void change()} disabled={busy}>
          <span className="switch__thumb" />
        </button>
      </section>
      <div className="setting__actions">
        <Button variant="quiet" small loading={busy} disabled={askErase} onClick={() => setAskErase(true)}>
          {t('Apagar meu histórico de tempo na tela')}
        </Button>
      </div>
      {askErase ? <Confirm danger question={t('Apagar seu histórico de tempo na tela? As recomendações recomeçam do zero e não dá para desfazer.')} confirmLabel={t('Apagar')} busy={busy} onConfirm={() => void erase()} onCancel={() => setAskErase(false)} /> : null}
    </>
  );
}

/**
 * "Minha região" (opcional): a pessoa informa mais ou menos onde mora para receber rolês patrocinados que combinam com o gosto dela (Match).
 * Usa a localização uma única vez, guarda só a posição aproximada (~1 km) e a pessoa remove quando quiser.
 */
function RegionSetting({ userId }: { userId: string }) {
  const personalizing = readPersonalize(userId);
  const saved = useAsync(() => api.region(), []);
  const [region, setRegion] = useState<RegionView | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [askRemove, setAskRemove] = useState(false);
  const [message, setMessage] = useState<Message>();
  const current = region === undefined ? (saved.data?.region ?? null) : region;

  function useHere() {
    if (!('geolocation' in navigator)) {
      setMessage({ tone: 'error', text: t('Este aparelho não informa a localização.') });
      return;
    }
    setBusy(true);
    setMessage(undefined);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        api.saveRegion(roundCoordinate(pos.coords.latitude), roundCoordinate(pos.coords.longitude)).then(
          (r) => { setRegion(r.region); setMessage({ tone: 'ok', text: t('Região salva. Guardamos só uma posição aproximada, de cerca de 1 km.') }); },
          (failure) => setMessage({ tone: 'error', text: toApiError(failure).message }),
        ).finally(() => setBusy(false));
      },
      () => {
        setBusy(false);
        setMessage({ tone: 'error', text: t('Não consegui pegar a sua localização. Permita o acesso no navegador e tente de novo.') });
      },
      { enableHighAccuracy: false, maximumAge: 0, timeout: 15000 },
    );
  }

  async function remove() {
    setAskRemove(false);
    setBusy(true);
    setMessage(undefined);
    try {
      await api.clearRegion();
      setRegion(null);
      setMessage({ tone: 'ok', text: t('Região apagada. Você deixa de receber anúncios Match.') });
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <section className="setting">
        <div className="setting__text">
          <h2 className="setting__title">{t('Minha região')}</h2>
          <p className="setting__help">
            {t('Opcional. Se você informar mais ou menos onde mora, bares e casas de show perto de você podem mostrar, no “Para você”, locais com a etiqueta “Patrocinado” que combinam com o que você curte (por exemplo, rock). Usamos a localização uma vez e guardamos só uma posição aproximada, de cerca de 1 km. Quem anuncia vê apenas um número aproximado de pessoas, nunca quem você é. Funciona só com as recomendações personalizadas ligadas.')}
          </p>
          {current ? <p className="setting__help"><strong>{t('Região salva.')}</strong> Atualizada em {new Date(current.updatedAt).toLocaleDateString(intlLocale())}.</p> : null}
          {!personalizing ? <p className="setting__help">{t('Ligue as recomendações personalizadas para poder informar a região.')}</p> : null}
        </div>
      </section>
      <div className="setting__actions">
        <Button variant="secondary" small loading={busy} disabled={!personalizing} onClick={useHere}>
          {current ? t('Atualizar com minha localização atual') : t('Usar minha localização atual')}
        </Button>
        {current ? <Button variant="quiet" small disabled={busy || askRemove} onClick={() => setAskRemove(true)}>{t('Apagar minha região')}</Button> : null}
      </div>
      {askRemove ? <Confirm danger question={t('Apagar sua região? Você deixa de receber anúncios Match de lugares perto de você.')} confirmLabel={t('Apagar')} busy={busy} onConfirm={() => void remove()} onCancel={() => setAskRemove(false)} /> : null}
    </>
  );
}

export function InteractionsScreen() {
  useTitle(t('Suas interações'));
  // Abas por tipo, como em "Sua atividade > Interações" do Instagram. A aba fica no ?aba= para o voltar e o link levarem a ela.
  const tab = tabFromSlug(useSearch().get('aba'));
  const requests = useAsync(() => api.followRequests({ limit: 1 }), []);
  // Pedidos para seguir só aparecem com perfil privado.
  const isPrivate = useUser().profile.isPrivate === true;

  function pick(next: InteractionsTab) {
    if (next === tab) return;
    const y = window.scrollY;
    navigate(interactionsPath(next), { replace: true });
    window.scrollTo(0, y);
  }

  return (
    <>
      <PageHead title={t('Suas interações')} back="/perfil" />
      {isPrivate && (requests.data?.total ?? 0) > 0 ? (
        <Link to="/atividades?aba=pedidos" className="callout callout--link">
          <span className="callout__text">
            <strong>{pluralize(requests.data?.total ?? 0, 'pedido para seguir', 'pedidos para seguir')}</strong>
            <br />
            {t('Aprove ou recuse em Notificações.')}
          </span>
        </Link>
      ) : null}
      <div className="segtabs intertabs" role="tablist" aria-label={t('Tipos de interação')}>
        {INTERACTIONS_TABS.map((item) => (
          <button key={item.id} type="button" role="tab" id={`intertab-${item.slug}`} aria-selected={tab === item.id} aria-controls="interpanel" className="segtabs__tab intertabs__tab" onClick={() => pick(item.id)}>
            {item.id === 'MEETUPS' ? <UsersIcon /> : item.id === 'FLASHES' ? <CameraIcon /> : item.id === 'ALL' ? <ListIcon /> : <ActivityKindIcon kind={item.id} />}
            {item.label()}
          </button>
        ))}
      </div>
      <div id="interpanel" role="tabpanel" aria-labelledby={`intertab-${INTERACTIONS_TABS.find((item) => item.id === tab)?.slug}`}>
        {tab === 'MEETUPS' ? (
          <MeetupsTab />
        ) : tab === 'FLASHES' ? (
          <PastFlashes />
        ) : (
          <>
            {tab === 'ALL' ? <p className="muted">{t('O que você fez no AskouT. Só você vê.')}</p> : null}
            {tab === 'EVENT' ? (
              <Link to="/perfil" className="callout callout--link">
                <span className="callout__text">
                  <strong>{t('Eventos postados no perfil')}</strong>
                  <br />
                  {t('Veja e tire eventos do seu perfil. Para postar, abra um evento e use Compartilhar.')}
                </span>
              </Link>
            ) : null}
            <ActivityLog key={tab} filter={tab} />
          </>
        )}
      </div>
    </>
  );
}

/** Aba "Encontros" de Suas interações: os próximos e os anteriores. */
function MeetupsTab() {
  const meetups = useAsync(() => api.myMeetups(), []);
  const items = meetups.data?.items ?? [];
  const now = Date.now();
  const upcoming = items.filter((m) => m.status === 'ACTIVE' && Date.parse(m.endsAt) > now);
  const past = items.filter((m) => !upcoming.includes(m));

  const row = (m: (typeof items)[number]) => (
    <li key={m.id}>
      <Link to={`/conversas/${encodeURIComponent(m.conversationId)}`} className="inter__row">
        <span className="inter__title">{m.title}</span>
        <span className="inter__sub">{m.status === 'CANCELLED' ? t('Cancelado') : formatWhen(m.startsAt, m.endsAt, new Date())}</span>
        {statusLabel(m.myStatus) ? <span className="inter__sub">{statusLabel(m.myStatus)}</span> : null}
      </Link>
    </li>
  );

  return (
    <>
      {meetups.loading && !meetups.data ? <Loading /> : null}
      {meetups.error ? <ErrorState message={meetups.error.message} onRetry={meetups.reload} /> : null}
      {meetups.data && items.length === 0 ? (
        <EmptyState
          title={t('Nenhum encontro ainda')}
          action={
            <Link to="/explorar" className="btn btn--primary">
              {t('Explorar eventos')}
            </Link>
          }
        >
          {t('Os encontros que você criar ou for convidado aparecem aqui.')}
        </EmptyState>
      ) : null}
      {upcoming.length > 0 ? (
        <>
          <h2 className="profile__section">{t('Próximos')}</h2>
          <ul className="inter">{upcoming.map(row)}</ul>
        </>
      ) : null}
      {past.length > 0 ? (
        <>
          <h2 className="profile__section">{t('Anteriores')}</h2>
          <ul className="inter">{past.map(row)}</ul>
        </>
      ) : null}
    </>
  );
}

const FAQ: { q: string; a: string }[] = [
  { q: t('Como viro amigo de alguém?'), a: t('Vocês viram amigos quando se seguem. Se o perfil for privado, a pessoa precisa aprovar seu pedido.') },
  { q: t('Como posto um evento no meu perfil?'), a: t('Abra o evento em Explorar, toque em Compartilhar e escolha Postar no meu perfil. Para tirar, use o mesmo botão ou Tirar do perfil na grade.') },
  { q: t('Como compartilho um evento?'), a: t('No evento, toque em Compartilhar: poste no perfil, envie numa conversa ou copie o link para mandar fora do app, por exemplo no WhatsApp.') },
  { q: t('Como marco um encontro?'), a: t('No evento, toque em Criar encontro e escolha quem convidar. Quem aceitar vê o encontro na Agenda.') },
  { q: t('O que é o NOW?'), a: t('É o botão para avisar seus amigos que você está livre agora. Quem também estiver livre pode te chamar, e a conversa abre na hora. Ele fica na barra de baixo.') },
  { q: t('Onde ficam minhas conversas?'), a: t('No ícone de balão, no topo da tela. Um número mostra quantas conversas têm mensagem nova.') },
  { q: t('Para que serve a Agenda?'), a: t('Ela mostra os eventos em que você confirmou presença e os encontros marcados. Você também pode marcar quando está livre. Só você vê.') },
  { q: t('Os eventos de exemplo são reais?'), a: t('Não. Eventos marcados como Exemplo de teste existem só para testar o app.') },
  { q: t('Como troco foto, nome ou descrição?'), a: t('No seu perfil, toque no lápis.') },
];

export function HelpScreen() {
  useTitle(t('Ajuda'));
  const user = useUser();
  const mailto = supportMailto(import.meta.env.VITE_SUPPORT_EMAIL as string | undefined, user.profile.username);
  return (
    <>
      <PageHead title={t('Ajuda')} back="/configuracao" />
      <div className="faq">
        {FAQ.map((item) => (
          <details key={item.q} className="faq__item">
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </div>
      {mailto ? (
        <a className="btn btn--secondary btn--full" href={mailto}>
          {t('Falar com o suporte')}
        </a>
      ) : (
        <p className="muted">{t('O canal de suporte por e-mail ainda não foi ativado.')}</p>
      )}
    </>
  );
}

export function ThemeScreen() {
  useTitle(t('Tema e idioma'));
  const [choice, setChoice] = useState<ThemeChoice>(() => readTheme(window.localStorage));
  function pick(next: ThemeChoice) {
    setChoice(next);
    applyTheme(next, document.documentElement);
    saveTheme(next, window.localStorage);
    syncWidgetTheme(next);
  }
  return (
    <>
      <PageHead title={t('Tema e idioma')} back="/configuracao" />
      <div className="radios" role="radiogroup" aria-label={t('Tema')}>
        {(['system', 'light', 'dark'] as const).map((id) => (
          <label key={id} className="radios__item">
            <input type="radio" name="tema" checked={choice === id} onChange={() => pick(id)} />
            <span>{THEME_LABELS[id]}</span>
          </label>
        ))}
      </div>
      <h3 className="settings__sub">{t('Idioma')}</h3>
      <div className="radios" role="radiogroup" aria-label={t('Idioma')}>
        {LOCALES.map((item) => (
          <label key={item.code} className="radios__item">
            <input type="radio" name="idioma" checked={getLocale() === item.code} onChange={() => chooseLocale(item.code)} />
            <span>{item.label}</span>
          </label>
        ))}
      </div>
    </>
  );
}

export function FriendsScreen() {
  useTitle(t('Amigos'));
  const friends = useAsync(() => api.friends(), []);
  const [inviting, setInviting] = useState(false);
  const [query, setQuery] = useState('');
  const shown = friends.data ? friends.data.filter((friend) => matchesPerson(friend, query)) : [];
  return (
    <>
      <PageHead title={t('Amigos')} back="/perfil" subtitle={t('Pessoas que seguem você e que você segue')} action={<Link to="/amigos/contatos">{t('Achar nos contatos')}</Link>} />
      <ConnectContactsCard />
      <div className="friends__invite">
        <Button full variant="secondary" onClick={() => setInviting(true)}>
          {t('Convidar amigos para o AskouT')}
        </Button>
      </div>
      {inviting ? <InviteSheet onClose={() => setInviting(false)} /> : null}
      {friends.loading && !friends.data ? <Loading /> : null}
      {friends.error ? <ErrorState message={friends.error.message} onRetry={friends.reload} /> : null}
      {friends.data && friends.data.length === 0 ? (
        <EmptyState
          title={t('Nenhum amigo ainda')}
          action={
            <Link to="/explorar" className="btn btn--primary">
              {t('Encontrar pessoas')}
            </Link>
          }
        >
          {t('Você e outra pessoa viram amigos quando se seguem.')}
        </EmptyState>
      ) : null}
      {friends.data && friends.data.length > 0 ? (
        <>
          <PeopleSearch value={query} onChange={setQuery} label={t('Buscar amigo por nome ou @')} />
          {shown.length === 0 ? (
            <EmptyState title={t('Nenhum amigo encontrado')}>{t('Confira o nome ou o @ digitado.')}</EmptyState>
          ) : (
            <>
              <p className="muted">{shown.length === friends.data.length ? pluralize(friends.data.length, 'amigo', 'amigos') : t('{shown} de {total}', { shown: String(shown.length), total: pluralize(friends.data.length, 'amigo', 'amigos') })}</p>
              <ul className="list">
                {shown.map((friend) => (
                  <PersonRow key={friend.userId} profile={friend} />
                ))}
              </ul>
            </>
          )}
        </>
      ) : null}
    </>
  );
}

export function BlockedScreen() {
  useTitle(t('Pessoas bloqueadas'));
  const blocked = useAsync(() => api.blocks(), []);
  const [busyId, setBusyId] = useState<string | undefined>();
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();

  async function unblock(userId: string, username: string) {
    setBusyId(userId);
    setMessage(undefined);
    try {
      await api.unblock(userId);
      if (blocked.data) blocked.setData(blocked.data.filter((p) => p.userId !== userId));
      setMessage({ tone: 'ok', text: t('Você desbloqueou @{username}.', { username }) });
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusyId(undefined);
    }
  }

  return (
    <>
      <PageHead title={t('Pessoas bloqueadas')} back="/perfil" />
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {blocked.loading && !blocked.data ? <Loading /> : null}
      {blocked.error ? <ErrorState message={blocked.error.message} onRetry={blocked.reload} /> : null}
      {blocked.data && blocked.data.length === 0 ? <EmptyState title={t('Você não bloqueou ninguém')} icon={<BlockIcon />}>{t('Quem você bloquear aparece aqui, e dá para desbloquear quando quiser.')}</EmptyState> : null}
      {blocked.data && blocked.data.length > 0 ? (
        <ul className="list">
          {blocked.data.map((profile) => (
            <PersonRow
              key={profile.userId}
              profile={profile}
              aside={
                <Button small variant="secondary" loading={busyId === profile.userId} onClick={() => unblock(profile.userId, profile.username)}>
                  {t('Desbloquear')}
                </Button>
              }
            />
          ))}
        </ul>
      ) : null}
    </>
  );
}
