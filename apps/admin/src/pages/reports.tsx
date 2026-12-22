import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api, feedImageUrl, postImageUrl } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { REASON_LABEL, RESOLUTION_LABEL, formatDateTime } from '../labels.ts';
import type { ReportDecision, ConversationReportRow, FeedReportRow, PostReportRow, StoryReportRow, UserReportRow, VenueStoryReportRow } from '../types.ts';
import { ActionDialog, Badge, Loadable, Modal, PageHead, Pager, Tabs } from '../ui.tsx';
import type { ActionSpec } from '../ui.tsx';
import { PersonLink, RecordLink } from '../record.tsx';
import { PostThumb, deletePostAction } from './posts.tsx';
import { FeedPostSummary, FeedThumb, deleteFeedCommentAction, deleteFeedPostAction } from './feed.tsx';

type Kind = 'posts' | 'feed' | 'stories' | 'venue-stories' | 'conversations' | 'users';

/** Quem decidiu e a resposta enviada, por id da denúncia (carregado na aba Decididas). */
const DecisionsContext = createContext<ReadonlyMap<string, ReportDecision>>(new Map());

const THANKS = 'Continue analisando e nos enviando. Ficamos felizes em ajudar o AskouT a ser um lugar livre de desrespeito.';
/** Respostas prontas para quem denunciou, uma para cada desfecho. */
const REPLY_TEMPLATES = {
  dismissed: { label: 'Sem quebra de regras', text: `Obrigado por avisar! Verificamos e não houve quebra de regras no conteúdo denunciado. Mas ${THANKS.charAt(0).toLowerCase()}${THANKS.slice(1)}` },
  removed: { label: 'Conteúdo removido', text: `Obrigado por avisar! Verificamos e o conteúdo denunciado quebrava as regras do AskouT, então foi removido. ${THANKS}` },
  suspended: { label: 'Conta suspensa', text: `Obrigado por avisar! Verificamos e a conta responsável quebrava as regras do AskouT, então foi suspensa. ${THANKS}` },
  actioned: { label: 'Providência tomada', text: `Obrigado por avisar! Verificamos e tomamos as providências necessárias com a pessoa responsável. ${THANKS}` },
  gone: { label: 'Já tinha saído do ar', text: `Obrigado por avisar! Quando fomos verificar, o conteúdo denunciado já não estava mais no ar. ${THANKS}` },
  unclear: { label: 'Faltou informação', text: 'Obrigado por avisar! Verificamos, mas não encontramos informações suficientes para agir agora. Se acontecer de novo, denuncie outra vez e conte o máximo de detalhes. Ficamos felizes em ajudar o AskouT a ser um lugar livre de desrespeito.' },
} as const;
type TemplateKey = keyof typeof REPLY_TEMPLATES;

/** Põe as respostas prontas na ação, começando pela que combina com ela (sem problema, apagar, suspender, providência). */
function withTemplates(a: ActionSpec): ActionSpec {
  if (a.replyTo === undefined) return a;
  const first: TemplateKey = a.confirmLabel === 'Marcar sem problema' ? 'dismissed' : a.title.startsWith('Apagar') ? 'removed' : a.title.startsWith('Suspender') ? 'suspended' : 'actioned';
  const order: TemplateKey[] = [first, ...(['dismissed', 'removed', 'suspended', 'actioned', 'gone', 'unclear'] as TemplateKey[]).filter((k) => k !== first)];
  return { ...a, replyTemplates: order.map((k) => REPLY_TEMPLATES[k]) };
}

function Outcome({ r }: { r: { id: string; resolution: PostReportRow['resolution']; resolutionNote: string | null; resolvedAt: string | null } }) {
  const decision = useContext(DecisionsContext).get(r.id);
  if (!r.resolution) return null;
  return (
    <div className="outcome">
      <Badge tone={r.resolution === 'ACTIONED' ? 'ok' : 'neutral'}>{RESOLUTION_LABEL[r.resolution]}</Badge>{' '}
      <span className="muted small">
        {formatDateTime(r.resolvedAt)}
        {decision?.decidedBy ? <> · por <PersonLink id={decision.decidedBy.id} username={decision.decidedBy.username} /></> : null}
      </span>
      {r.resolutionNote ? <div className="pre small"><span className="muted">Nota interna:</span> {r.resolutionNote}</div> : null}
      {decision?.reply ? (
        <div className="pre small">
          <span className="muted">Resposta enviada a quem denunciou ({formatDateTime(decision.reply.at)}):</span> “{decision.reply.message}”
        </div>
      ) : (
        <div className="muted small">Nenhuma resposta enviada a quem denunciou.</div>
      )}
    </div>
  );
}

/** Apagar o conteúdo apaga a denúncia junto: com resposta, a denúncia é decidida antes, para a resposta chegar a quem denunciou. */
function answeringFirst(spec: ActionSpec, reporter: string, resolve: (note: string, reply: string) => Promise<unknown>): ActionSpec {
  return {
    ...spec,
    replyTo: reporter,
    run: async (note, date, choice, reply, text) => {
      if (reply) await resolve(note, reply);
      await spec.run(note, date, choice, '', text);
    },
  };
}

function PostReportCard({ r, onAction }: { r: PostReportRow; onAction: (a: ActionSpec) => void }) {
  const open = r.resolution === null;
  const [analyzing, setAnalyzing] = useState(false);
  const act = (a: ActionSpec) => {
    setAnalyzing(false);
    onAction(withTemplates(a));
  };
  const decisions = open ? (
    <>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Denúncia sem problema', description: <p>O post fica no ar e a denúncia sai da fila.</p>, confirmLabel: 'Marcar sem problema', noteLabel: 'Nota', replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolvePostReport(r.id, 'DISMISSED', n, reply) })}>
            Sem problema
          </button>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Providência tomada', description: <p>Use quando você já agiu por outro caminho (ex.: falou com a pessoa).</p>, confirmLabel: 'Registrar providência', noteLabel: 'O que foi feito', noteRequired: true, replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolvePostReport(r.id, 'ACTIONED', n, reply) })}>
            Providência tomada
          </button>
          <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => act(answeringFirst(deletePostAction(r.post), r.reporter.username, (n, reply) => api.resolvePostReport(r.id, 'ACTIONED', n, reply)))}>
            Apagar post
          </button>
    </>
  ) : null;
  return (
    <article className="report">
      <PostThumb post={r.post} />
      <div className="report__main">
        <div>
          <Badge tone="warn">{REASON_LABEL[r.reason]}</Badge> <span className="muted small">denunciado por <PersonLink id={r.reporter.id} username={r.reporter.username} /> em {formatDateTime(r.createdAt)}</span>
        </div>
        {r.details ? <p className="pre">“{r.details}”</p> : null}
        <div className="postbox">
          <div className="muted small">
            <RecordLink kind="post" id={r.post.id}>Post</RecordLink> de <PersonLink id={r.post.author.id} username={r.post.author.username} /> · {r.post.reportsCount} denúncia(s) no total
          </div>
          {r.post.eventTitle ? <strong>Evento: {r.post.eventTitle}</strong> : null}
          <div className="clip">{r.post.caption ?? <span className="muted">Sem legenda</span>}</div>
        </div>
        <Outcome r={r} />
      </div>
      <div className="report__actions">
        <button type="button" className="btn btn--small btn--primary" onClick={() => setAnalyzing(true)}>
          Analisar
        </button>
        {decisions}
      </div>
      {analyzing ? (
        <AnalyzeModal r={r} onClose={() => setAnalyzing(false)} decisions={decisions}>
          <PostContent r={r} />
        </AnalyzeModal>
      ) : null}
    </article>
  );
}

function FeedReportCard({ r, onAction }: { r: FeedReportRow; onAction: (a: ActionSpec) => void }) {
  const open = r.resolution === null;
  const target = r.reported;
  const isComment = r.kind === 'COMMENT';
  const [analyzing, setAnalyzing] = useState(false);
  const act = (a: ActionSpec) => {
    setAnalyzing(false);
    onAction(withTemplates(a));
  };
  const decisions = open ? (
    <>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Denúncia sem problema', description: <p>O conteúdo continua no ar e a denúncia sai da fila.</p>, confirmLabel: 'Marcar sem problema', noteLabel: 'Nota', replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveFeedReport(r.id, 'DISMISSED', n, reply) })}>
            Sem problema
          </button>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Providência tomada', description: <p>Use quando você já agiu por outro caminho (ex.: falou com a pessoa).</p>, confirmLabel: 'Registrar providência', noteLabel: 'O que foi feito', noteRequired: true, replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveFeedReport(r.id, 'ACTIONED', n, reply) })}>
            Providência tomada
          </button>
          {isComment && r.commentId && r.commentAlive ? (
            <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => act(answeringFirst(deleteFeedCommentAction({ id: r.commentId!, author: { username: target.username } }), r.reporter.username, (n, reply) => api.resolveFeedReport(r.id, 'ACTIONED', n, reply)))}>
              Apagar comentário
            </button>
          ) : null}
          {r.post ? (
            <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => act(answeringFirst(deleteFeedPostAction(r.post!), r.reporter.username, (n, reply) => api.resolveFeedReport(r.id, 'ACTIONED', n, reply)))}>
              Apagar publicação
            </button>
          ) : null}
          {target.status !== 'SUSPENDED' ? (
            <button
              type="button"
              className="btn btn--small btn--danger-quiet"
              onClick={() =>
                act({
                  title: `Suspender @${target.username}`,
                  description: <p>A conta perde o acesso agora e esta denúncia é encerrada como “providência tomada”.</p>,
                  confirmLabel: 'Suspender e encerrar',
                  danger: true,
                  noteLabel: 'Motivo',
                  noteRequired: true,
                  replyTo: r.reporter.username,
                  run: async (n, _d, _c, reply) => {
                    await api.setUserStatus(target.id, 'SUSPENDED', n);
                    await api.resolveFeedReport(r.id, 'ACTIONED', n, reply);
                  },
                })
              }
            >
              Suspender @{target.username}
            </button>
          ) : null}
    </>
  ) : null;
  return (
    <article className="report">
      {r.post ? <FeedThumb post={r.post} /> : <div className="thumb thumb--empty" aria-hidden="true" />}
      <div className="report__main">
        <div>
          <Badge tone="info">{isComment ? 'Comentário' : 'Publicação'}</Badge> <Badge tone="warn">{REASON_LABEL[r.reason]}</Badge>{' '}
          <span className="muted small">denunciado por <PersonLink id={r.reporter.id} username={r.reporter.username} /> em {formatDateTime(r.createdAt)}</span>
        </div>
        <p className="muted small">
          Pessoa denunciada: <PersonLink id={target.id} username={target.username} /> {target.status === 'SUSPENDED' ? <Badge tone="bad">Suspensa</Badge> : null}
        </p>
        {r.details ? <p className="pre">“{r.details}”</p> : null}
        <details open>
          <summary>{isComment ? 'Comentário denunciado' : 'Texto no momento da denúncia'}</summary>
          <pre className="evidence">{r.evidence || 'Sem texto.'}</pre>
          {isComment && !r.commentAlive ? <p className="muted small">O comentário já foi apagado.</p> : null}
        </details>
        {r.post ? (
          <>
            {isComment ? <div className="muted small">Na publicação:</div> : null}
            <FeedPostSummary post={r.post} />
          </>
        ) : (
          <p className="muted small">A publicação já foi apagada.</p>
        )}
        <Outcome r={r} />
      </div>
      <div className="report__actions">
        <button type="button" className="btn btn--small btn--primary" onClick={() => setAnalyzing(true)}>
          Analisar
        </button>
        {decisions}
      </div>
      {analyzing ? (
        <AnalyzeModal r={r} onClose={() => setAnalyzing(false)} decisions={decisions}>
          <FeedContent r={r} />
        </AnalyzeModal>
      ) : null}
    </article>
  );
}

function StoryPreview({ r }: { r: StoryReportRow }) {
  const [media, setMedia] = useState<{ url: string; mime: string } | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  useEffect(() => () => { if (media) URL.revokeObjectURL(media.url); }, [media]);
  if (media) return media.mime.startsWith('video/') ? <video className="thumb thumb--story" src={media.url} controls playsInline /> : <img className="thumb thumb--story" src={media.url} alt="Story denunciado" />;
  return (
    <div className="thumb thumb--empty thumb--story">
      <button type="button" className="btn btn--small" onClick={() => { setProblem(undefined); api.storyMedia(r.story.id).then(setMedia).catch(() => setProblem('Não foi possível abrir.')); }}>
        Ver {r.story.kind === 'VIDEO' ? 'vídeo' : 'foto'}
      </button>
      {problem ? <div className="small">{problem}</div> : null}
    </div>
  );
}

function VenueStoryReportCard({ r, onAction }: { r: VenueStoryReportRow; onAction: (a: ActionSpec) => void }) {
  const open = r.resolution === null;
  const [media, setMedia] = useState<{ url: string; mime: string } | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  useEffect(() => () => { if (media) URL.revokeObjectURL(media.url); }, [media]);
  const [analyzing, setAnalyzing] = useState(false);
  const act = (a: ActionSpec) => {
    setAnalyzing(false);
    onAction(withTemplates(a));
  };
  const decisions = open ? (
    <>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Denúncia sem problema', description: <p>O story continua no ar, a denúncia sai da fila e deixa de contar para a suspensão do local.</p>, confirmLabel: 'Marcar sem problema', noteLabel: 'Nota', replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveVenueStoryReport(r.id, 'DISMISSED', n, reply) })}>
            Sem problema
          </button>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Providência tomada', description: <p>Use quando você já agiu por outro caminho. A publicação do local é liberada.</p>, confirmLabel: 'Registrar providência', noteLabel: 'O que foi feito', noteRequired: true, replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveVenueStoryReport(r.id, 'ACTIONED', n, reply) })}>
            Providência tomada
          </button>
          <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => act({ title: 'Apagar story', description: <p>O story do local sai do ar e as denúncias dele saem da fila. Isso não pode ser desfeito.</p>, confirmLabel: 'Apagar story', danger: true, noteLabel: 'Motivo', noteRequired: true, replyTo: r.reporter.username, run: async (n, _d, _c, reply) => { if (reply) await api.resolveVenueStoryReport(r.id, 'ACTIONED', n, reply); await api.deleteVenueStory(r.story.id, n); } })}>
            Apagar story
          </button>
    </>
  ) : null;
  return (
    <article className="report">
      {media ? (
        media.mime.startsWith('video/') ? <video className="thumb thumb--story" src={media.url} controls playsInline /> : <img className="thumb thumb--story" src={media.url} alt="Story denunciado" />
      ) : (
        <div className="thumb thumb--empty thumb--story">
          <button type="button" className="btn btn--small" onClick={() => { setProblem(undefined); api.venueStoryMedia(r.story.id).then(setMedia).catch(() => setProblem('Não foi possível abrir.')); }}>
            Ver {r.story.kind === 'VIDEO' ? 'vídeo' : 'foto'}
          </button>
          {problem ? <div className="small">{problem}</div> : null}
        </div>
      )}
      <div className="report__main">
        <div>
          <Badge tone="warn">{REASON_LABEL[r.reason]}</Badge> <span className="muted small">denunciado por <PersonLink id={r.reporter.id} username={r.reporter.username} /> em {formatDateTime(r.createdAt)}</span>
        </div>
        {r.details ? <p className="pre">“{r.details}”</p> : null}
        <div className="postbox">
          <strong>Local: <RecordLink kind="venue" id={r.story.venueId}>{r.story.venueName ?? '—'}</RecordLink></strong>
          <div className="muted small">{r.venueOpenReporters} pessoa(s) com denúncia aberta contra o local{r.venueOpenReporters >= 3 ? ' · publicação suspensa' : ''}</div>
          <div className="muted small">Publicado em {formatDateTime(r.story.createdAt)} · no ar até {formatDateTime(r.story.expiresAt)}</div>
        </div>
        <Outcome r={r} />
      </div>
      <div className="report__actions">
        <button type="button" className="btn btn--small btn--primary" onClick={() => setAnalyzing(true)}>
          Analisar
        </button>
        {decisions}
      </div>
      {analyzing ? (
        <AnalyzeModal r={r} onClose={() => setAnalyzing(false)} decisions={decisions}>
          <VenueContent r={r} />
        </AnalyzeModal>
      ) : null}
    </article>
  );
}

function StoryReportCard({ r, onAction }: { r: StoryReportRow; onAction: (a: ActionSpec) => void }) {
  const open = r.resolution === null;
  const [analyzing, setAnalyzing] = useState(false);
  const act = (a: ActionSpec) => {
    setAnalyzing(false);
    onAction(withTemplates(a));
  };
  const decisions = open ? (
    <>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Denúncia sem problema', description: <p>O story continua no ar e a denúncia sai da fila.</p>, confirmLabel: 'Marcar sem problema', noteLabel: 'Nota', replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveStoryReport(r.id, 'DISMISSED', n, reply) })}>
            Sem problema
          </button>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Providência tomada', description: <p>Use quando você já agiu por outro caminho (ex.: falou com a pessoa).</p>, confirmLabel: 'Registrar providência', noteLabel: 'O que foi feito', noteRequired: true, replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveStoryReport(r.id, 'ACTIONED', n, reply) })}>
            Providência tomada
          </button>
          <button
            type="button"
            className="btn btn--small btn--danger-quiet"
            onClick={() =>
              act({
                title: 'Apagar story',
                description: <p>O story de @{r.story.author.username} sai do ar e as denúncias dele saem da fila. Isso não pode ser desfeito.</p>,
                confirmLabel: 'Apagar story',
                danger: true,
                noteLabel: 'Motivo',
                noteRequired: true,
                replyTo: r.reporter.username,
                run: async (n, _d, _c, reply) => {
                  if (reply) await api.resolveStoryReport(r.id, 'ACTIONED', n, reply);
                  await api.deleteStory(r.story.id, n);
                },
              })
            }
          >
            Apagar story
          </button>
    </>
  ) : null;
  return (
    <article className="report">
      <StoryPreview r={r} />
      <div className="report__main">
        <div>
          <Badge tone="warn">{REASON_LABEL[r.reason]}</Badge> <span className="muted small">denunciado por <PersonLink id={r.reporter.id} username={r.reporter.username} /> em {formatDateTime(r.createdAt)}</span>
        </div>
        {r.details ? <p className="pre">“{r.details}”</p> : null}
        <div className="postbox">
          <div className="muted small">
            Story de <PersonLink id={r.story.author.id} username={r.story.author.username} /> · {r.story.reportsCount} denúncia(s) no total
          </div>
          {r.story.eventTitle ? <strong>Evento: {r.story.eventTitle}</strong> : null}
          {r.story.caption ? <p className="pre">Texto no story: “{r.story.caption}”</p> : null}
          <div className="muted small">Publicado em {formatDateTime(r.story.createdAt)} · no ar até {formatDateTime(r.story.expiresAt)}</div>
        </div>
        <Outcome r={r} />
      </div>
      <div className="report__actions">
        <button type="button" className="btn btn--small btn--primary" onClick={() => setAnalyzing(true)}>
          Analisar
        </button>
        {decisions}
      </div>
      {analyzing ? (
        <AnalyzeModal r={r} onClose={() => setAnalyzing(false)} decisions={decisions}>
          <StoryContent r={r} />
        </AnalyzeModal>
      ) : null}
    </article>
  );
}

/** Na denúncia de uma mensagem, a linha dela no trecho vem marcada assim. */
const FLAGGED = '>>> DENUNCIADA ';

function flaggedLine(r: ConversationReportRow): string | null {
  if (!r.messageId) return null;
  const line = r.evidence.split('\n').find((l) => l.startsWith(FLAGGED));
  return line ? line.slice(FLAGGED.length) : null;
}

/** Texto que a mensagem com mídia deixa no trecho: "Foto", "Vídeo", "Mensagem de voz" ou "[arquivo] nome". */
const MEDIA_LINE = /: (?:Foto|Vídeo|Mensagem de voz|\[arquivo\].*)$/;
/** Antes o texto parava em 1.000 letras e o trecho em 4.000: uma mensagem longa podia ficar cortada. */
const OLD_TEXT_MAX = 1000;
const OLD_EVIDENCE_MAX = 4000;

/** Denúncia de mensagem feita antes de o app guardar tudo: falta a mensagem, o fim dela ou o arquivo. */
function messageIncomplete(r: ConversationReportRow, evidence: string, media: ConversationReportRow['media']): boolean {
  if (!r.messageId) return false;
  const line = flaggedLine({ ...r, evidence });
  if (line === null) return true;
  if (MEDIA_LINE.test(line)) return !media.some((m) => m.messageId === r.messageId);
  const text = line.slice(line.indexOf(': ') + 2);
  return text.length === OLD_TEXT_MAX || (evidence.length === OLD_EVIDENCE_MAX && evidence.endsWith(line));
}

function ConversationReportCard({ r, onAction }: { r: ConversationReportRow; onAction: (a: ActionSpec) => void }) {
  const open = r.resolution === null;
  const target = r.reported;
  const [analyzing, setAnalyzing] = useState(false);
  const act = (a: ActionSpec) => {
    setAnalyzing(false);
    onAction(withTemplates(a));
  };
  const decisions = open ? (
    <>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Denúncia sem problema', description: <p>A denúncia sai da fila sem nenhuma providência.</p>, confirmLabel: 'Marcar sem problema', noteLabel: 'Nota', replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveConversationReport(r.id, 'DISMISSED', n, reply) })}>
            Sem problema
          </button>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Providência tomada', description: <p>Use quando você já agiu por outro caminho.</p>, confirmLabel: 'Registrar providência', noteLabel: 'O que foi feito', noteRequired: true, replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveConversationReport(r.id, 'ACTIONED', n, reply) })}>
            Providência tomada
          </button>
          {target && target.status !== 'SUSPENDED' ? (
            <button
              type="button"
              className="btn btn--small btn--danger-quiet"
              onClick={() =>
                act({
                  title: `Suspender @${target.username}`,
                  description: <p>A conta perde o acesso agora e esta denúncia é encerrada como “providência tomada”.</p>,
                  confirmLabel: 'Suspender e encerrar',
                  danger: true,
                  noteLabel: 'Motivo',
                  noteRequired: true,
                  replyTo: r.reporter.username,
                  run: async (n, _d, _c, reply) => {
                    await api.setUserStatus(target.id, 'SUSPENDED', n);
                    await api.resolveConversationReport(r.id, 'ACTIONED', n, reply);
                  },
                })
              }
            >
              Suspender @{target.username}
            </button>
          ) : null}
    </>
  ) : null;
  return (
    <article className="report">
      <div className="report__main">
        <div>
          <Badge tone="warn">{REASON_LABEL[r.reason]}</Badge> {r.messageId ? <Badge>Mensagem</Badge> : null} <span className="muted small">denunciado por <PersonLink id={r.reporter.id} username={r.reporter.username} /> em {formatDateTime(r.createdAt)}</span>
        </div>
        {r.messageId ? <p className="pre"><strong>Mensagem denunciada:</strong> {flaggedLine(r) ?? 'não encontrada no trecho.'}</p> : null}
        <p className="muted small">
          {target ? (
            <>
              Pessoa denunciada: <PersonLink id={target.id} username={target.username} /> {target.status === 'SUSPENDED' ? <Badge tone="bad">Suspensa</Badge> : null}
            </>
          ) : (
            'Conversa em grupo'
          )}
        </p>
        {r.details ? <p className="pre">“{r.details}”</p> : null}
        <details>
          <summary>Mensagens guardadas na hora da denúncia{r.media.length ? ` (${r.media.length} mídia${r.media.length > 1 ? 's' : ''})` : ''}</summary>
          <pre className="evidence">{r.evidence || 'Nada guardado. Abra “Analisar” para buscar as mensagens.'}</pre>
        </details>
        <Outcome r={r} />
      </div>
      <div className="report__actions">
        <button type="button" className="btn btn--small btn--primary" onClick={() => setAnalyzing(true)}>
          Analisar
        </button>
        {decisions}
      </div>
      {analyzing ? (
        <AnalyzeModal r={r} onClose={() => setAnalyzing(false)} decisions={decisions}>
          <ConvContent r={r} />
        </AnalyzeModal>
      ) : null}
    </article>
  );
}

function UserReportCard({ r, onAction }: { r: UserReportRow; onAction: (a: ActionSpec) => void }) {
  const open = r.resolution === null;
  const target = r.reported;
  const [analyzing, setAnalyzing] = useState(false);
  const act = (a: ActionSpec) => {
    setAnalyzing(false);
    onAction(withTemplates(a));
  };
  const decisions = open ? (
    <>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Denúncia sem problema', description: <p>A denúncia sai da fila sem nenhuma providência.</p>, confirmLabel: 'Marcar sem problema', noteLabel: 'Nota', replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveUserReport(r.id, 'DISMISSED', n, reply) })}>
            Sem problema
          </button>
          <button type="button" className="btn btn--small" onClick={() => act({ title: 'Providência tomada', description: <p>Use quando você já agiu por outro caminho (por exemplo, pediu para a pessoa mudar o texto).</p>, confirmLabel: 'Registrar providência', noteLabel: 'O que foi feito', noteRequired: true, replyTo: r.reporter.username, run: (n, _d, _c, reply) => api.resolveUserReport(r.id, 'ACTIONED', n, reply) })}>
            Providência tomada
          </button>
          {r.kind === 'COMMENT' && r.commentId && r.commentExists ? (
            <button
              type="button"
              className="btn btn--small btn--danger-quiet"
              onClick={() =>
                act({
                  title: 'Apagar comentário',
                  description: <p>O comentário de @{target.username} sai do post e esta denúncia é encerrada como “providência tomada”. Isso não pode ser desfeito.</p>,
                  confirmLabel: 'Apagar e encerrar',
                  danger: true,
                  noteLabel: 'Motivo',
                  noteRequired: true,
                  replyTo: r.reporter.username,
                  run: async (n, _d, _c, reply) => {
                    await api.deleteComment(r.commentId!, n);
                    await api.resolveUserReport(r.id, 'ACTIONED', n, reply);
                  },
                })
              }
            >
              Apagar comentário
            </button>
          ) : r.kind === 'COMMENT' && r.commentId ? (
            <span className="muted small">Comentário já apagado</span>
          ) : null}
          {target.status !== 'SUSPENDED' ? (
            <button
              type="button"
              className="btn btn--small btn--danger-quiet"
              onClick={() =>
                act({
                  title: `Suspender @${target.username}`,
                  description: <p>A conta perde o acesso agora e esta denúncia é encerrada como “providência tomada”.</p>,
                  confirmLabel: 'Suspender e encerrar',
                  danger: true,
                  noteLabel: 'Motivo',
                  noteRequired: true,
                  replyTo: r.reporter.username,
                  run: async (n, _d, _c, reply) => {
                    await api.setUserStatus(target.id, 'SUSPENDED', n);
                    await api.resolveUserReport(r.id, 'ACTIONED', n, reply);
                  },
                })
              }
            >
              Suspender @{target.username}
            </button>
          ) : null}
    </>
  ) : null;
  return (
    <article className="report">
      <div className="report__main">
        <div>
          <Badge tone="info">{r.kind === 'COMMENT' ? 'Comentário' : 'Perfil'}</Badge> <Badge tone="warn">{REASON_LABEL[r.reason]}</Badge>{' '}
          <span className="muted small">denunciado por <PersonLink id={r.reporter.id} username={r.reporter.username} /> em {formatDateTime(r.createdAt)}</span>
        </div>
        <p className="muted small">
          Pessoa denunciada: <PersonLink id={target.id} username={target.username} /> {target.status === 'SUSPENDED' ? <Badge tone="bad">Suspensa</Badge> : null}
        </p>
        {r.details ? <p className="pre">“{r.details}”</p> : null}
        <details open>
          <summary>{r.kind === 'COMMENT' ? 'Comentário denunciado' : 'Nome e descrição no momento da denúncia'}</summary>
          <pre className="evidence">{r.evidence || 'Nada anexado.'}</pre>
        </details>
        <Outcome r={r} />
      </div>
      <div className="report__actions">
        <button type="button" className="btn btn--small btn--primary" onClick={() => setAnalyzing(true)}>
          Analisar
        </button>
        {decisions}
      </div>
      {analyzing ? (
        <AnalyzeModal r={r} onClose={() => setAnalyzing(false)} decisions={decisions}>
          <UserContent r={r} />
        </AnalyzeModal>
      ) : null}
    </article>
  );
}

// ---------- Analisar: o conteúdo denunciado em tela cheia, com as decisões embaixo ----------

type AnyReport = { id: string; reason: PostReportRow['reason']; details: string | null; createdAt: string; reporter: { id: string; username: string }; resolution: PostReportRow['resolution']; resolutionNote: string | null; resolvedAt: string | null };

function AnalyzeModal({ r, onClose, decisions, children }: { r: AnyReport; onClose: () => void; decisions: ReactNode; children: ReactNode }) {
  return (
    <Modal title="Analisar denúncia" onClose={onClose} wide>
      <div className="analyze">
        <div>
          <Badge tone="warn">{REASON_LABEL[r.reason]}</Badge> <span className="muted small">denunciado por <PersonLink id={r.reporter.id} username={r.reporter.username} /> em {formatDateTime(r.createdAt)}</span>
        </div>
        {r.details ? <p className="pre">O que a pessoa escreveu: “{r.details}”</p> : null}
        <section className="analyze__content">{children}</section>
        <Outcome r={r} />
      </div>
      <div className="modal__actions analyze__decisions">
        <button type="button" className="btn" onClick={onClose}>
          Fechar
        </button>
        {decisions}
      </div>
    </Modal>
  );
}

function Gallery({ urls }: { urls: string[] }) {
  if (urls.length === 0) return null;
  return (
    <div className="analyze__gallery">
      {urls.map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer">
          <img src={u} alt="" loading="lazy" />
        </a>
      ))}
    </div>
  );
}

function PostContent({ r }: { r: PostReportRow }) {
  const detail = useAsync(() => api.post(r.post.id), [r.post.id]);
  return (
    <Loadable state={detail} empty="O post já foi apagado." isEmpty={() => false}>
      {(p) => (
        <>
          <h3 className="analyze__title">{p.eventTitle ? `Evento: ${p.eventTitle}` : 'Post'} de <PersonLink id={p.author.id} username={p.author.username} /></h3>
          <Gallery urls={p.images.filter((i) => i.uploaded).map((i) => postImageUrl(i.id))} />
          <p className="pre">{p.caption ?? <span className="muted">Sem legenda</span>}</p>
          <p className="muted small">
            {p.placeName ? `${p.placeName} · ` : ''}publicado em {formatDateTime(p.createdAt)} · {p.counts.reports} denúncia(s) · <RecordLink kind="post" id={p.id}>abrir a ficha completa</RecordLink>
          </p>
        </>
      )}
    </Loadable>
  );
}

function FeedContent({ r }: { r: FeedReportRow }) {
  const comments = useAsync(() => (r.kind === 'COMMENT' && r.post ? api.feedComments(r.post.id) : Promise.resolve(undefined)), [r.post?.id, r.kind]);
  const reported = r.kind === 'COMMENT' ? comments.data?.items.find((c) => c.id === r.commentId) : undefined;
  return (
    <>
      <h3 className="analyze__title">
        {r.kind === 'COMMENT' ? 'Comentário' : 'Publicação'} de <PersonLink id={r.reported.id} username={r.reported.username} />
      </h3>
      {r.kind === 'COMMENT' ? (
        <>
          <div className="muted small">{reported ? 'Comentário como está agora:' : r.commentAlive ? 'Texto no momento da denúncia:' : 'O comentário já foi apagado. Texto no momento da denúncia:'}</div>
          <pre className="evidence">{reported?.body ?? (r.evidence || 'Sem texto.')}</pre>
          {reported?.gifUrl ? <img className="analyze__gif" src={reported.gifUrl} alt="GIF do comentário" /> : null}
        </>
      ) : (
        <>
          <div className="muted small">Texto no momento da denúncia:</div>
          <pre className="evidence">{r.evidence || 'Sem texto.'}</pre>
        </>
      )}
      {r.post ? (
        <>
          {r.kind === 'COMMENT' ? <div className="muted small">Na publicação:</div> : null}
          <Gallery urls={r.post.imageIds.map(feedImageUrl)} />
          <FeedPostSummary post={r.post} />
        </>
      ) : (
        <p className="muted small">A publicação já foi apagada.</p>
      )}
    </>
  );
}

function useMedia(load: () => Promise<{ url: string; mime: string }>, key: string) {
  const [media, setMedia] = useState<{ url: string; mime: string } | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  useEffect(() => {
    let gone = false;
    let url: string | undefined;
    load()
      .then((m) => {
        url = m.url;
        if (gone) URL.revokeObjectURL(m.url);
        else setMedia(m);
      })
      .catch(() => setProblem('Não foi possível abrir a mídia (o story pode ter sido apagado).'));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (problem) return <p className="muted small">{problem}</p>;
  if (!media) return <p className="muted small">Carregando a mídia…</p>;
  return media.mime.startsWith('video/') ? <video className="analyze__media" src={media.url} controls playsInline autoPlay muted /> : <img className="analyze__media" src={media.url} alt="Story denunciado" />;
}

function StoryMedia({ id, venue }: { id: string; venue: boolean }) {
  return useMedia(() => (venue ? api.venueStoryMedia(id) : api.storyMedia(id)), `${venue}:${id}`);
}

function StoryContent({ r }: { r: StoryReportRow }) {
  return (
    <>
      <h3 className="analyze__title">
        Story de <PersonLink id={r.story.author.id} username={r.story.author.username} />
        {r.story.eventTitle ? ` no evento ${r.story.eventTitle}` : ''}
      </h3>
      <StoryMedia id={r.story.id} venue={false} />
      {r.story.caption ? <p className="pre">Texto no story: “{r.story.caption}”</p> : null}
      <p className="muted small">Publicado em {formatDateTime(r.story.createdAt)} · no ar até {formatDateTime(r.story.expiresAt)} · {r.story.reportsCount} denúncia(s)</p>
    </>
  );
}

function VenueContent({ r }: { r: VenueStoryReportRow }) {
  return (
    <>
      <h3 className="analyze__title">
        Story do local <RecordLink kind="venue" id={r.story.venueId}>{r.story.venueName ?? '—'}</RecordLink>
      </h3>
      <StoryMedia id={r.story.id} venue />
      <p className="muted small">
        {r.story.author ? <>Publicado por <PersonLink id={r.story.author.id} username={r.story.author.username} /> · </> : null}
        {formatDateTime(r.story.createdAt)} · no ar até {formatDateTime(r.story.expiresAt)} · {r.venueOpenReporters} pessoa(s) com denúncia aberta contra o local
      </p>
    </>
  );
}

function ConvContent({ r }: { r: ConversationReportRow }) {
  return (
    <>
      <h3 className="analyze__title">
        {r.messageId ? (
          <>Mensagem de {r.reported ? <PersonLink id={r.reported.id} username={r.reported.username} /> : 'alguém'}</>
        ) : r.reported ? (
          <>Conversa com <PersonLink id={r.reported.id} username={r.reported.username} /></>
        ) : (
          'Conversa em grupo'
        )}
      </h3>
      {r.messageId ? <p className="pre"><strong>Mensagem denunciada:</strong> {flaggedLine(r) ?? 'não encontrada no trecho.'}</p> : null}
      <div className="muted small">
        {r.messageId
          ? 'Mensagens ao redor, guardadas na hora da denúncia (a denunciada vem marcada com “>>> DENUNCIADA”). Continuam aqui mesmo se forem apagadas depois; a gestão não lê o resto da conversa.'
          : 'Últimas mensagens da conversa, guardadas na hora da denúncia. Continuam aqui mesmo se forem apagadas depois; a gestão não lê o resto da conversa.'}
      </div>
      <ConvEvidence r={r} />
    </>
  );
}

/** Trecho e mídias da denúncia. Denúncia antiga sem trecho: botão para buscar as mensagens até o horário dela. */
function ConvEvidence({ r }: { r: ConversationReportRow }) {
  const [found, setFound] = useState<{ evidence: string; media: ConversationReportRow['media'] }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const evidence = found?.evidence ?? r.evidence;
  const media = found?.media ?? r.media;
  const recover = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const got = await api.recoverConversationReportEvidence(r.id);
      setFound({ evidence: got.evidence, media: [...r.media, ...got.media.filter((m) => !r.media.some((x) => x.messageId === m.messageId))] });
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : 'Não foi possível buscar as mensagens.');
    } finally {
      setBusy(false);
    }
  };
  if (!evidence && !r.messageId) {
    return (
      <div className="evidence analyze__evidence">
        <p>Esta denúncia é de antes de o app guardar fotos, áudios e outros tipos de mensagem, e ficou sem trecho.</p>
        <p className="muted small">Você pode buscar as últimas 20 mensagens até o horário da denúncia (o mesmo trecho que quem denunciou foi avisado que seria enviado). O que já tinha sido apagado aparece como “[mensagem apagada]”. Fica registrado na auditoria.</p>
        <button type="button" className="btn btn--small" onClick={recover} disabled={busy} aria-busy={busy || undefined}>
          {busy ? 'Buscando…' : 'Buscar mensagens do momento da denúncia'}
        </button>
        {problem ? <p className="muted small">{problem}</p> : null}
      </div>
    );
  }
  return (
    <>
      <pre className="evidence analyze__evidence">{evidence || 'Nada guardado.'}</pre>
      {messageIncomplete(r, evidence, media) ? (
        <div className="evidence">
          <p>Esta denúncia é antiga e a mensagem denunciada não foi guardada por completo.</p>
          <p className="muted small">Se ela ainda estiver na conversa, dá para buscar o texto inteiro e a foto, o áudio ou o arquivo dela. Fica registrado na auditoria.</p>
          <button type="button" className="btn btn--small" onClick={recover} disabled={busy} aria-busy={busy || undefined}>
            {busy ? 'Buscando…' : 'Buscar a mensagem denunciada'}
          </button>
          {problem ? <p className="muted small">{problem}</p> : null}
        </div>
      ) : null}
      {media.length ? (
        <div className="analyze__gallery">
          {media.map((m) => (
            <figure key={m.messageId} className="analyze__report-media">
              <ReportMedia reportId={r.id} item={m} />
              <figcaption className="muted small">
                {m.messageId === r.messageId ? <strong>Denunciada · </strong> : null}
                {m.sender} · {formatDateTime(m.sentAt)}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : null}
    </>
  );
}

function ReportMedia({ reportId, item }: { reportId: string; item: ConversationReportRow['media'][number] }) {
  const [media, setMedia] = useState<{ url: string; mime: string }>();
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    let gone = false;
    let url: string | undefined;
    api
      .conversationReportMedia(reportId, item.messageId)
      .then((m) => {
        url = m.url;
        if (gone) URL.revokeObjectURL(m.url);
        else setMedia(m);
      })
      .catch(() => setProblem(true));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [reportId, item.messageId]);
  if (problem) return <p className="muted small">Não foi possível abrir.</p>;
  if (!media) return <p className="muted small">Carregando…</p>;
  if (item.kind === 'FILE') {
    return (
      <a className="btn btn--small" href={media.url} download={item.fileName ?? 'arquivo'}>
        Baixar {item.fileName ?? 'arquivo'}
      </a>
    );
  }
  if (item.kind === 'AUDIO') return <audio src={media.url} controls />;
  if (item.kind === 'VIDEO') return <video className="analyze__media" src={media.url} controls playsInline />;
  return (
    <a href={media.url} target="_blank" rel="noreferrer">
      <img src={media.url} alt={`Foto de ${item.sender}`} />
    </a>
  );
}

function UserContent({ r }: { r: UserReportRow }) {
  return (
    <>
      <h3 className="analyze__title">
        {r.kind === 'COMMENT' ? 'Comentário' : 'Perfil'} de <PersonLink id={r.reported.id} username={r.reported.username} /> {r.reported.status === 'SUSPENDED' ? <Badge tone="bad">Suspensa</Badge> : null}
      </h3>
      <div className="muted small">{r.kind === 'COMMENT' ? (r.commentExists === false ? 'O comentário já foi apagado. Texto no momento da denúncia:' : 'Comentário denunciado:') : 'Nome e descrição no momento da denúncia:'}</div>
      <pre className="evidence analyze__evidence">{r.evidence || 'Nada anexado.'}</pre>
      <p className="muted small">
        <RecordLink kind="user" id={r.reported.id}>Abrir a ficha da pessoa</RecordLink> para ver o perfil atual, outras denúncias e o histórico.
      </p>
    </>
  );
}

export function ReportsPage() {
  const [kind, setKind] = useState<Kind>('posts');
  const [resolved, setResolved] = useState(false);
  const [offset, setOffset] = useState(0);
  const [action, setAction] = useState<ActionSpec>();
  const stats = useAsync(() => api.stats(), []);
  const posts = useAsync(() => (kind === 'posts' ? api.postReports({ resolved, offset }) : Promise.resolve(undefined)), [kind, resolved, offset]);
  const feed = useAsync(() => (kind === 'feed' ? api.feedReports({ resolved, offset }) : Promise.resolve(undefined)), [kind, resolved, offset]);
  const stories = useAsync(() => (kind === 'stories' ? api.storyReports({ resolved, offset }) : Promise.resolve(undefined)), [kind, resolved, offset]);
  const venueStories = useAsync(() => (kind === 'venue-stories' ? api.venueStoryReports({ resolved, offset }) : Promise.resolve(undefined)), [kind, resolved, offset]);
  const users = useAsync(() => (kind === 'users' ? api.userReports({ resolved, offset }) : Promise.resolve(undefined)), [kind, resolved, offset]);
  const convs = useAsync(() => (kind === 'conversations' ? api.conversationReports({ resolved, offset }) : Promise.resolve(undefined)), [kind, resolved, offset]);

  const current = { posts, feed, stories, 'venue-stories': venueStories, users, conversations: convs }[kind].data;
  const ids = resolved ? (current?.items ?? []).map((x: { id: string }) => x.id).join(',') : '';
  const decisions = useAsync(() => (ids ? api.reportDecisions(ids.split(',')) : Promise.resolve({ items: [] as ReportDecision[] })), [ids]);
  const decisionMap = new Map((decisions.data?.items ?? []).map((d) => [d.reportId, d]));

  const reload = () => {
    posts.reload();
    feed.reload();
    stories.reload();
    venueStories.reload();
    convs.reload();
    users.reload();
    stats.reload();
  };

  return (
    <DecisionsContext.Provider value={decisionMap}>
      <PageHead title="Denúncias" hint="Decida cada denúncia: a decisão e a nota ficam na auditoria. A resposta opcional vai para o app de quem denunciou." />
      <div className="toolbar">
        <Tabs
          value={kind}
          onChange={(k) => { setKind(k); setOffset(0); }}
          options={[
            { value: 'posts', label: 'Posts', count: stats.data?.openPostReports },
            { value: 'feed', label: 'Feed', count: stats.data?.openFeedReports },
            { value: 'stories', label: 'Stories', count: stats.data?.openStoryReports },
            { value: 'venue-stories', label: 'Stories de locais' },
            { value: 'conversations', label: 'Conversas', count: stats.data?.openConversationReports },
            { value: 'users', label: 'Perfis e comentários', count: stats.data?.openUserReports },
          ]}
        />
        <Tabs value={resolved ? 'done' : 'open'} onChange={(v) => { setResolved(v === 'done'); setOffset(0); }} options={[{ value: 'open', label: 'Abertas' }, { value: 'done', label: 'Decididas' }]} />
      </div>
      {kind === 'posts' ? (
        <Loadable state={posts} empty={resolved ? 'Nenhuma denúncia decidida ainda.' : 'Nenhuma denúncia aberta. 🎉'} isEmpty={(d) => d === undefined || d.items.length === 0}>
          {(page) =>
            page ? (
              <>
                <div className="reports">{page.items.map((r) => <PostReportCard key={r.id} r={r} onAction={setAction} />)}</div>
                <Pager offset={page.offset} limit={page.limit} hasMore={page.hasMore} total={page.total} onChange={setOffset} />
              </>
            ) : null
          }
        </Loadable>
      ) : kind === 'feed' ? (
        <Loadable state={feed} empty={resolved ? 'Nenhuma denúncia decidida ainda.' : 'Nenhuma denúncia aberta. 🎉'} isEmpty={(d) => d === undefined || d.items.length === 0}>
          {(page) =>
            page ? (
              <>
                <div className="reports">{page.items.map((r) => <FeedReportCard key={r.id} r={r} onAction={setAction} />)}</div>
                <Pager offset={page.offset} limit={page.limit} hasMore={page.hasMore} total={page.total} onChange={setOffset} />
              </>
            ) : null
          }
        </Loadable>
      ) : kind === 'stories' ? (
        <Loadable state={stories} empty={resolved ? 'Nenhuma denúncia decidida ainda.' : 'Nenhuma denúncia aberta. 🎉'} isEmpty={(d) => d === undefined || d.items.length === 0}>
          {(page) =>
            page ? (
              <>
                <div className="reports">{page.items.map((r) => <StoryReportCard key={r.id} r={r} onAction={setAction} />)}</div>
                <Pager offset={page.offset} limit={page.limit} hasMore={page.hasMore} total={page.total} onChange={setOffset} />
              </>
            ) : null
          }
        </Loadable>
      ) : kind === 'venue-stories' ? (
        <Loadable state={venueStories} empty={resolved ? 'Nenhuma denúncia decidida ainda.' : 'Nenhuma denúncia aberta. 🎉'} isEmpty={(d) => d === undefined || d.items.length === 0}>
          {(page) =>
            page ? (
              <>
                <div className="reports">{page.items.map((r) => <VenueStoryReportCard key={r.id} r={r} onAction={setAction} />)}</div>
                <Pager offset={page.offset} limit={page.limit} hasMore={page.hasMore} total={page.total} onChange={setOffset} />
              </>
            ) : null
          }
        </Loadable>
      ) : kind === 'users' ? (
        <Loadable state={users} empty={resolved ? 'Nenhuma denúncia decidida ainda.' : 'Nenhuma denúncia aberta. 🎉'} isEmpty={(d) => d === undefined || d.items.length === 0}>
          {(page) =>
            page ? (
              <>
                <div className="reports">{page.items.map((r) => <UserReportCard key={r.id} r={r} onAction={setAction} />)}</div>
                <Pager offset={page.offset} limit={page.limit} hasMore={page.hasMore} total={page.total} onChange={setOffset} />
              </>
            ) : null
          }
        </Loadable>
      ) : (
        <Loadable state={convs} empty={resolved ? 'Nenhuma denúncia decidida ainda.' : 'Nenhuma denúncia aberta. 🎉'} isEmpty={(d) => d === undefined || d.items.length === 0}>
          {(page) =>
            page ? (
              <>
                <div className="reports">{page.items.map((r) => <ConversationReportCard key={r.id} r={r} onAction={setAction} />)}</div>
                <Pager offset={page.offset} limit={page.limit} hasMore={page.hasMore} total={page.total} onChange={setOffset} />
              </>
            ) : null
          }
        </Loadable>
      )}
      {action ? <ActionDialog spec={action} onClose={() => setAction(undefined)} onDone={reload} /> : null}
    </DecisionsContext.Provider>
  );
}
