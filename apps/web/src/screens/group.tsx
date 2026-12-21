import { AutoFab } from '../components/auto-fab.tsx';
import { useRef, useState } from 'react';
import { FriendPicker, ManageMeetupSheet } from '../components/meetup.tsx';
import { GroupPolls } from '../components/date-poll-summary.tsx';
import { GroupEvent, SharedLinks, SharedMedia } from '../components/shared-tabs.tsx';
import { EventBubble } from '../components/share-event.tsx';
import { Sheet } from '../components/agenda.tsx';
import { EditIcon, MoreIcon } from '../components/icons.tsx';
import { AvatarViewer } from '../components/photo-viewer.tsx';
import { Button, EmptyState, ErrorState, Field, GroupAvatar, Loading, PageHead, PersonRow } from '../components/ui.tsx';
import { useUser } from '../auth.tsx';
import { toApiError } from '../lib/errors.ts';
import { resizeGroupPhoto, resizePostPhoto } from '../lib/image.ts';
import { api } from '../client.ts';
import { useAsync, usePolling, useTitle } from '../hooks.ts';
import { peopleLabel, toggleId } from '../lib/meetup.ts';
import type { GroupStreak, MeetupView } from '../lib/types.ts';
import { Link, navigate } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';
import { useSwipeTabs } from '../components/swipe-tabs.ts';
import { PullRefresh } from '../components/pull-refresh.tsx';
import { ChatInfoSkeleton } from '../components/skeletons.tsx';

type Tab = 'people' | 'events' | 'media' | 'links';
const GROUP_TABS: readonly Tab[] = ['people', 'events', 'media', 'links'];

/** Detalhes do grupo: pessoas, eventos e mídia. Abre ao tocar no nome do grupo na conversa. */
export function GroupScreen({ conversationId }: { conversationId: string }) {
  const group = useAsync(() => api.group(conversationId), [conversationId]);
  usePolling(group.reload, 15_000);
  const shared = useAsync(() => api.shared(conversationId), [conversationId]);
  const polls = useAsync(() => api.conversationPolls(conversationId), [conversationId]);
  // Grupo de amigos: eventos do grupo e convites pendentes. Em outros grupos a rota responde "não encontrado" e fica nulo.
  const community = useAsync(() => api.community(conversationId).catch(() => null), [conversationId]);
  /** Ao colocar alguém no grupo: mostrar as mensagens de antes de a pessoa entrar. */
  const [shareHistory, setShareHistory] = useState(true);
  /** Grupo de amigos: sair e já excluir a conversa. */
  const [alsoDelete, setAlsoDelete] = useState(false);
  const me = useUser();
  const [tab, setTab] = useState<Tab>('people');
  // Deslizar o conteúdo para o lado troca entre Pessoas, Eventos, Mídia e Links.
  const swipeTabs = useSwipeTabs(GROUP_TABS, tab, setTab);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [sheet, setSheet] = useState<'edit' | 'leave' | 'delete' | 'add' | { member: string } | { remove: string } | { block: string } | { meetup: MeetupView } | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  /** Foto escolhida no grupo de um evento seu com capa: falta responder se ela vira a capa do evento também. */
  const [pendingPhoto, setPendingPhoto] = useState<File | undefined>();
  useTitle(group.data?.name ?? t('Grupo'));

  if (group.loading && !group.data) return <ChatInfoSkeleton back={`/conversas/${conversationId}`} group />;
  if (group.error && !group.data) {
    return (
      <>
        <PageHead title={t('Grupo')} back={`/conversas/${conversationId}`} />
        {group.error.code === 'NOT_FOUND' ? (
          <EmptyState title={t('Grupo não encontrado')}>{t('Só quem está no grupo vê os detalhes. Você entra no grupo ao aceitar o convite do encontro.')}</EmptyState>
        ) : (
          <ErrorState message={group.error.message} onRetry={group.reload} />
        )}
      </>
    );
  }
  const data = group.data!;
  // O encontro gerado por uma votação aparece pela votação (ou pelo evento dela), nunca os dois.
  const pollMeetups = new Set((polls.data?.items ?? []).flatMap((p) => (p.meetupId ? [p.meetupId] : [])));
  const visibleMeetups = data.meetups.filter((m) => !pollMeetups.has(m.id));
  const isOwner = data.ownerId === me.id;
  const isCommunity = data.community === true;
  const managers = data.members.filter((m) => m.role !== 'MEMBER');
  // Grupo de amigos: quem é o único administrador exclui o grupo (os outros guardam o histórico).
  const canDelete = isCommunity ? data.canManage && managers.length === 1 && managers[0]?.profile.userId === me.id : isOwner;
  const pending = community.data?.pending ?? [];
  const memberOf = (userId: string) => data.members.find((m) => m.profile.userId === userId);

  async function act(work: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
      setSheet(undefined);
      group.reload();
      after?.();
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  async function pickPhoto(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    // Grupo de um evento seu com capa: a foto pode ficar só no grupo ou virar também a capa do evento. Pergunta antes de salvar.
    if (data.event?.canEditCover && data.event.coverImageId) {
      setProblem(undefined);
      setPendingPhoto(file);
      return;
    }
    await act(async () => api.setGroupPhoto(conversationId, await resizeGroupPhoto(file)));
  }

  /** Salva a foto escolhida no grupo e, se pedido, também como capa do evento (a capa do evento não muda sem pedir). */
  async function savePendingPhoto(alsoCover: boolean) {
    const file = pendingPhoto;
    const event = data.event;
    if (!file) return;
    await act(async () => {
      await api.setGroupPhoto(conversationId, await resizeGroupPhoto(file));
      if (alsoCover && event?.coverImageId) await api.adjustPostImage(event.id, event.coverImageId, await resizePostPhoto(file));
    }, () => setPendingPhoto(undefined));
  }
  const ownImage = data.ownImage ?? data.imageUrl !== null;
  const showsCover = !ownImage && data.imageUrl !== null && data.event?.coverUrl === data.imageUrl;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'people', label: t('Pessoas') },
    { id: 'events', label: t('Eventos') },
    { id: 'media', label: t('Mídia') },
    { id: 'links', label: t('Links') },
  ];

  return (
    <>
      <PageHead
        title={data.name}
        back={`/conversas/${conversationId}`}
        subtitle={peopleLabel(data.members.length)}
        action={
          data.canManage ? (
            <button type="button" className="iconbtn" aria-label={t('Editar nome e foto do grupo')} onClick={() => { setName(data.name); setProblem(undefined); setSheet('edit'); }}>
              <EditIcon />
            </button>
          ) : undefined
        }
      />
      {photoOpen && data.imageUrl ? <AvatarViewer url={data.imageUrl} onClose={() => setPhotoOpen(false)} /> : null}
      {/* Puxar para baixo, no topo, busca de novo o grupo, os eventos e a mídia. */}
      <PullRefresh
        onRefresh={async () => {
          group.reload();
          shared.reload();
          polls.reload();
          community.reload();
          await new Promise((resolve) => setTimeout(resolve, 700));
        }}
      >
      <div className="grouphead">
        {data.imageUrl ? (
          <button type="button" className="avatarbtn" onClick={() => setPhotoOpen(true)} aria-label={t('Ver foto do grupo')} aria-haspopup="dialog">
            <GroupAvatar name={data.name} size={96} imageUrl={data.imageUrl} />
          </button>
        ) : (
          <GroupAvatar name={data.name} size={96} imageUrl={null} />
        )}
      </div>
      {problem && !sheet ? <p className="sugcard__problem" role="alert">{problem}</p> : null}
      {isCommunity && community.data?.streak ? <StreakCard streak={community.data.streak} conversationId={conversationId} /> : null}
      <div className="segtabs segtabs--fill" role="tablist" aria-label={t('Detalhes do grupo')}>
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="segtabs__tab" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="grouptabs__panel" {...swipeTabs}>
      {tab === 'people' ? (
        <>
          <div className="peoplehead">
            <h2 className="results__h">{t('Participantes')}</h2>
            {data.canManage ? (
              <button type="button" className="peoplehead__add" onClick={() => { setProblem(undefined); setPicked([]); setShareHistory(true); setSheet('add'); }}>
                {isCommunity ? t('Convidar') : t('Adicionar')}
              </button>
            ) : null}
          </div>
          <ul className="list">
            {data.members.map((m) => (
              <PersonRow key={m.profile.userId} profile={m.profile} realName aside={
                  <>
                    {m.role === 'OWNER' ? <span className="tag tag--event">{t('Criou o grupo')}</span> : m.role === 'ADMIN' ? <span className="tag tag--event">{t('Administrador')}</span> : null}
                    {m.profile.userId !== me.id ? (
                      <button type="button" className="iconbtn" aria-label={t('Opções de {displayName}', { displayName: m.profile.displayName })} onClick={() => { setProblem(undefined); setSheet({ member: m.profile.userId }); }}>
                        <MoreIcon />
                      </button>
                    ) : null}
                  </>
                }
              />
            ))}
          </ul>
          {pending.length > 0 ? (
            <>
              <h2 className="results__h groupscreen__h">{t('Convites esperando resposta')}</h2>
              <ul className="list">
                {pending.map((p) => (
                  <PersonRow key={p.user.userId} profile={p.user} realName aside={
                    <Button small variant="quiet" disabled={busy} onClick={() => void act(async () => { await api.cancelCommunityInvite(conversationId, p.user.userId); community.reload(); })}>
                      {t('Cancelar convite')}
                    </Button>
                  } />
                ))}
              </ul>
            </>
          ) : null}
          <p className="muted">
            {isCommunity
              ? t('Entra no grupo quem aceita o convite. Quem administra convida, remove e escolhe administradores; qualquer pessoa pode sair quando quiser.')
              : t('Entra no grupo quem aceita o convite do encontro ou quem o criador ou um administrador adiciona.')}
          </p>
          <button type="button" className="groupleave" onClick={() => { setProblem(undefined); setAlsoDelete(false); setSheet('leave'); }}>
            {t('Sair do grupo')}
          </button>
          {canDelete ? (
            <button type="button" className="groupleave" onClick={() => { setProblem(undefined); setSheet('delete'); }}>
              {isCommunity ? t('Excluir grupo') : t('Apagar grupo para todos')}
            </button>
          ) : null}
        </>
      ) : null}

      {tab === 'events' && isCommunity ? (
        <>
          <div className="groupevent-create">
            <AutoFab label={t('Criar evento no grupo')} onClick={() => navigate(`/criar?tipo=evento&grupo=${encodeURIComponent(conversationId)}`)} />
            <p className="muted">{t('O evento nasce privado e o convite já vai para todos do grupo. Dá para abrir ao público depois, editando o evento; o grupo continua fechado.')}</p>
          </div>
          {(community.data?.events.length ?? 0) > 0 ? (
            <ul className="groupevents">
              {community.data!.events.map((e) => (
                <li key={e.id}>
                  <EventBubble event={e} />
                </li>
              ))}
            </ul>
          ) : null}
          {(community.data?.pastEvents.length ?? 0) > 0 ? (
            <>
              <h2 className="results__h groupscreen__h">{t('Já aconteceram')}</h2>
              <ul className="groupevents">
                {community.data!.pastEvents.map((e) => (
                  <li key={e.id}>
                    <EventBubble event={e} />
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}
      {tab === 'events' ? <GroupPolls items={polls.data?.items ?? []} /> : null}
      {tab === 'events' ? (
        visibleMeetups.length === 0 && (polls.data?.items.length ?? 0) === 0 ? (
          isCommunity && ((community.data?.events.length ?? 0) > 0 || (community.data?.pastEvents.length ?? 0) > 0) ? null : (
          <EmptyState title={t('Nenhum evento no grupo')}>{isCommunity ? t('Os eventos criados no grupo aparecem aqui.') : t('Os encontros marcados com este grupo aparecem aqui.')}</EmptyState>
          )
        ) : (
          <ul className="groupevents">
            {visibleMeetups.map((m) => (
              <GroupEvent key={m.id} meetup={m} onManage={m.canManage ? () => { setProblem(undefined); setSheet({ meetup: m }); } : undefined} />
            ))}
          </ul>
        )
      ) : null}

      {tab === 'media' || tab === 'links' ? (
        shared.data ? (
          tab === 'media' ? <SharedMedia voice={shared.data.voice} media={shared.data.media} conversationId={conversationId} /> : <SharedLinks links={shared.data.links} />
        ) : shared.error ? (
          <ErrorState message={shared.error.message} onRetry={shared.reload} />
        ) : (
          <Loading shape="grid" />
        )
      ) : null}
      </div>
      </PullRefresh>

      {sheet === 'edit' ? (
        <Sheet title={t('Editar grupo')} onClose={() => { setPendingPhoto(undefined); setSheet(undefined); }}>
          <div className="groupedit">
            <div className="groupedit__photo">
              <GroupAvatar name={data.name} size={96} imageUrl={data.imageUrl} />
              <div className="groupedit__actions">
                {showsCover ? <span className="muted groupedit__hint">{t('Usando a capa do evento')}</span> : null}
                <span className="btn btn--secondary btn--small filebtn">
                  {data.imageUrl ? t('Trocar foto') : t('Adicionar foto')}
                  <input ref={fileRef} type="file" accept="image/*" aria-label={data.imageUrl ? t('Trocar foto do grupo') : t('Adicionar foto do grupo')} onChange={(e) => void pickPhoto(e.target.files?.[0])} />
                </span>
                {ownImage && data.imageUrl ? (
                  <Button small variant="quiet" onClick={() => act(() => api.setGroupPhoto(conversationId, null))}>
                    {data.event?.coverUrl ? t('Voltar à capa do evento') : t('Remover foto')}
                  </Button>
                ) : null}
              </div>
            </div>
            {pendingPhoto && data.event ? (
              <div className="confirm" role="group" aria-label={t('Trocar também a capa do evento "{title}"?', { title: data.event.title })}>
                <p className="confirm__question">{t('Trocar também a capa do evento "{title}"?', { title: data.event.title })}</p>
                <p className="muted">{t('Se escolher só o grupo, a capa do evento continua como está.')}</p>
                <div className="confirm__actions">
                  <Button small onClick={() => void savePendingPhoto(true)} loading={busy}>
                    {t('Grupo e evento')}
                  </Button>
                  <Button small variant="secondary" onClick={() => void savePendingPhoto(false)} disabled={busy}>
                    {t('Só o grupo')}
                  </Button>
                  <Button small variant="quiet" onClick={() => setPendingPhoto(undefined)} disabled={busy}>
                    {t('Cancelar')}
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="groupedit__form">
              <Field label={t('Nome do grupo')} value={name} onChange={setName} maxLength={60} />
              <Button full loading={busy} disabled={name.trim() === '' || name.trim() === data.name} onClick={() => act(() => api.renameGroup(conversationId, name.trim()))}>
                {t('Salvar nome')}
              </Button>
            </div>
          </div>
          {problem ? <p className="sugcard__problem" role="alert">{problem}</p> : null}
        </Sheet>
      ) : null}

      {sheet && typeof sheet === 'object' && 'member' in sheet ? (
        (() => {
          const target = memberOf(sheet.member);
          if (!target) return null;
          const canPromote = data.canManage && target.role === 'MEMBER';
          const canDemote = isOwner && target.role === 'ADMIN';
          const canRemove = data.canManage && target.role !== 'OWNER' && (isOwner || target.role === 'MEMBER');
          const targetId = target.profile.userId;
          return (
            <Sheet title={target.profile.displayName} onClose={() => setSheet(undefined)}>
              {problem ? <p className="sugcard__problem" role="alert">{problem}</p> : null}
              <ul className="sharelist">
                {canPromote ? (
                  <li>
                    <button type="button" className="sharelist__item" disabled={busy} onClick={() => void act(() => api.setGroupAdmin(conversationId, targetId, true))}>
                      <strong>{t('Tornar administrador')}</strong>
                      <span>{t('Pode editar o grupo e remover participantes.')}</span>
                    </button>
                  </li>
                ) : null}
                {canDemote ? (
                  <li>
                    <button type="button" className="sharelist__item" disabled={busy} onClick={() => void act(() => api.setGroupAdmin(conversationId, targetId, false))}>
                      <strong>{t('Remover como administrador')}</strong>
                    </button>
                  </li>
                ) : null}
                {target.follow === 'NONE' ? (
                  <li>
                    <button type="button" className="sharelist__item" disabled={busy} onClick={() => void act(() => api.follow(targetId))}>
                      <strong>{t('Seguir')}</strong>
                    </button>
                  </li>
                ) : null}
                {canRemove ? (
                  <li>
                    <button type="button" className="sharelist__item sharelist__item--danger" onClick={() => { setProblem(undefined); setSheet({ remove: targetId }); }}>
                      <strong>{t('Remover do grupo')}</strong>
                    </button>
                  </li>
                ) : null}
                <li>
                  <button type="button" className="sharelist__item sharelist__item--danger" onClick={() => { setProblem(undefined); setSheet({ block: targetId }); }}>
                    <strong>{t('Bloquear')}</strong>
                  </button>
                </li>
              </ul>
            </Sheet>
          );
        })()
      ) : null}

      {sheet && typeof sheet === 'object' && 'block' in sheet ? (
        <Sheet title={t('Bloquear')} onClose={() => setSheet(undefined)}>
          <p className="muted">
            {memberOf(sheet.block)?.profile.displayName ?? t('Essa pessoa')} deixa de ver você e você deixa de ver essa pessoa, inclusive neste grupo. Vocês deixam de se seguir. Dá para desbloquear depois nas configurações.
          </p>
          {problem ? <p className="sugcard__problem" role="alert">{problem}</p> : null}
          <Button full variant="danger" loading={busy} onClick={() => act(() => api.block(sheet.block))}>
            {t('Bloquear')}
          </Button>
        </Sheet>
      ) : null}

      {sheet === 'add' ? (
        <Sheet title={isCommunity ? t('Convidar para o grupo') : t('Adicionar ao grupo')} onClose={() => setSheet(undefined)}>
          {isCommunity ? <p className="muted meetsheet__intro">{t('Cada pessoa recebe um convite e entra no grupo quando aceitar.')}</p> : null}
          <FriendPicker picked={picked} onToggle={(userId) => setPicked((cur) => toggleId(cur, userId))} exclude={[...data.members.map((m) => m.profile.userId), ...pending.map((p) => p.user.userId)]} />
          {picked.length > 0 ? (
            <div className="newgroup__foot">
              <label className="check">
                <input type="checkbox" checked={shareHistory} onChange={(e) => setShareHistory(e.target.checked)} />
                <span>
                  <strong>{t('Mostrar as mensagens anteriores')}</strong>
                  <span className="muted">{shareHistory ? t('Quem entrar vê a conversa desde o começo.') : t('Quem entrar vê só as mensagens a partir de quando entrar.')}</span>
                </span>
              </label>
              {data.event && !isCommunity ? <p className="muted">{t('Quem você adicionar também é convidado para o evento "{title}".', { title: data.event.title })}</p> : null}
              {problem ? <p className="sugcard__problem">{problem}</p> : null}
              <Button
                full
                loading={busy}
                onClick={() => act(async () => {
                  if (isCommunity) await api.inviteToCommunity(conversationId, picked, shareHistory);
                  else await api.addGroupMembers(conversationId, picked, shareHistory);
                  community.reload();
                })}
              >
                {isCommunity
                  ? picked.length > 1 ? t('Convidar {length} pessoas', { length: picked.length }) : t('Convidar')
                  : picked.length > 1 ? t('Adicionar {length} pessoas', { length: picked.length }) : t('Adicionar')}
              </Button>
            </div>
          ) : null}
        </Sheet>
      ) : null}

      {sheet === 'leave' ? (
        <Sheet title={t('Sair do grupo')} onClose={() => setSheet(undefined)}>
          <p className="muted">
            {isCommunity
              ? t('Você para de receber as mensagens e os eventos novos do grupo. As mensagens até agora continuam na sua lista, só para ler, até você excluir a conversa.')
              : t('Você deixa de ver as mensagens do grupo e sai dos encontros dele.')}
            {isOwner && data.members.length > 1 ? t(' Outra pessoa passa a administrar o grupo.') : ''} {t('Para voltar, só com um novo convite.')}
          </p>
          {isCommunity ? (
            <label className="check">
              <input type="checkbox" checked={alsoDelete} onChange={(e) => setAlsoDelete(e.target.checked)} />
              <span>
                <strong>{t('Excluir a conversa também')}</strong>
                <span className="muted">{t('Sai e já tira a conversa da sua lista.')}</span>
              </span>
            </label>
          ) : null}
          {problem ? <p className="sugcard__problem">{problem}</p> : null}
          <Button full variant="danger" loading={busy} onClick={() => act(() => api.leaveGroup(conversationId, isCommunity && alsoDelete), () => navigate(isCommunity && !alsoDelete ? `/conversas/${conversationId}` : isCommunity ? '/grupos' : '/conversas'))}>
            {isCommunity && alsoDelete ? t('Sair e excluir') : t('Sair do grupo')}
          </Button>
        </Sheet>
      ) : null}

      {sheet === 'delete' ? (
        <Sheet title={isCommunity ? t('Excluir grupo') : t('Apagar grupo')} onClose={() => setSheet(undefined)}>
          <p className="muted">
            {isCommunity
              ? t('Todos deixam de fazer parte do grupo e os convites pendentes são cancelados. Cada pessoa continua com as mensagens até agora e pode excluir a conversa depois. Para você, a conversa some na hora.')
              : t('O grupo e todas as mensagens dele são apagados para todo mundo, e não dá para desfazer. Os outros participantes recebem um aviso. Os encontros já marcados continuam na agenda de cada um.')}
          </p>
          {problem ? <p className="sugcard__problem">{problem}</p> : null}
          <Button full variant="danger" loading={busy} onClick={() => act(() => api.deleteGroup(conversationId), () => navigate(isCommunity ? '/grupos' : '/conversas'))}>
            {isCommunity ? t('Excluir grupo') : t('Apagar grupo para todos')}
          </Button>
        </Sheet>
      ) : null}

      {sheet && typeof sheet === 'object' && 'remove' in sheet ? (
        <Sheet title={t('Remover do grupo')} onClose={() => setSheet(undefined)}>
          <p className="muted">{data.members.find((m) => m.profile.userId === sheet.remove)?.profile.displayName ?? t('Essa pessoa')} sai do grupo e dos encontros dele.</p>
          {problem ? <p className="sugcard__problem">{problem}</p> : null}
          <Button full variant="danger" loading={busy} onClick={() => act(() => api.removeMember(conversationId, sheet.remove))}>
            {t('Remover')}
          </Button>
        </Sheet>
      ) : null}

      {sheet && typeof sheet === 'object' && 'meetup' in sheet ? (
        <ManageMeetupSheet meetup={sheet.meetup} excludeIds={data.members.map((m) => m.profile.userId)} onClose={() => setSheet(undefined)} onChanged={() => group.reload()} />
      ) : null}
    </>
  );
}

/**
 * Sequência do grupo de amigos: "vocês saíram 3 semanas seguidas", para dar motivo de marcar o rolê de toda semana.
 * Aparece a partir de 2 semanas, ou com 1 quando a semana está acabando sem rolê (para começar a sequência).
 */
function StreakCard({ streak, conversationId }: { streak: GroupStreak; conversationId: string }) {
  if (streak.weeks < 2 && !(streak.weeks === 1 && streak.atRisk)) return null;
  const title = streak.weeks >= 2 ? t('Vocês saíram {n} semanas seguidas', { n: streak.weeks }) : t('Vocês saíram na semana passada');
  const hint = streak.atRisk
    ? streak.weeks >= 2
      ? t('Ainda não teve rolê nesta semana. Marquem um até domingo para não perder a sequência.')
      : t('Marquem um rolê até domingo para começar uma sequência.')
    : streak.thisWeek
      ? t('Sigam assim na semana que vem.')
      : t('Tem rolê marcado nesta semana: a sequência continua.');
  return (
    <section className={`streakcard${streak.atRisk ? ' streakcard--risk' : ''}`} aria-label={t('Sequência do grupo')}>
      <span className="streakcard__flame" aria-hidden="true">🔥</span>
      <span className="streakcard__body">
        <strong>{title}</strong>
        <span className="muted">{hint}</span>
        {streak.atRisk ? (
          <Button small onClick={() => navigate(`/criar?tipo=evento&grupo=${encodeURIComponent(conversationId)}`)}>
            {t('Marcar rolê')}
          </Button>
        ) : null}
      </span>
    </section>
  );
}
