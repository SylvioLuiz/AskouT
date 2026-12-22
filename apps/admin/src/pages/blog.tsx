import { useEffect, useRef, useState } from 'react';
import { renderMarkdown } from '../../../api/src/core/blog-markdown.ts';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDate, formatDateTime } from '../labels.ts';
import type { BlogCollectState, BlogNewsItem, BlogOverview, BlogPost, BlogPostSource, BlogSiteUpdate, BlogSource } from '../types.ts';
import { Badge, Loadable, PageHead, Tabs } from '../ui.tsx';

type Tab = 'sugestoes' | 'escrever' | 'postagens' | 'sites';
type Notice = { ok: boolean; text: string } | null;
const MAX_PICK = 5;

const SITE_UPDATE: Record<BlogSiteUpdate, Notice> = {
  REQUESTED: { ok: true, text: 'O site atualiza em 1 a 2 minutos.' },
  NOT_CONFIGURED: { ok: false, text: 'Salvo, mas o site só atualiza no próximo deploy: falta o BLOG_SITE_DEPLOY_HOOK no servidor.' },
  FAILED: { ok: false, text: 'Salvo, mas o Render não aceitou o pedido de atualizar o site. Tente de novo daqui a pouco.' },
  NONE: null,
};

function errorText(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

function Setup({ o }: { o: BlogOverview }) {
  if (o.writer && o.siteRebuild) return null;
  return (
    <div className="blog__setup">
      {!o.writer ? <p className="notice notice--warn small">A IA está desligada: falta a variável GEMINI_API_KEY no servidor da API (chave grátis do Google AI Studio). Dá para escrever à mão em “Nova postagem”.</p> : null}
      {!o.siteRebuild ? <p className="notice notice--warn small">O site não atualiza sozinho ao publicar: falta a variável BLOG_SITE_DEPLOY_HOOK (o Deploy Hook do site no Render). Sem ela, as postagens entram no próximo deploy do site.</p> : null}
    </div>
  );
}

/** 1. Pesquisar as notícias de eventos · 2. Escolher · 3. Ponto de vista · 4. Gerar o rascunho. */
function Writer({ o, onDraft }: { o: BlogOverview; onDraft: (p: BlogPost) => void }) {
  const [query, setQuery] = useState('');
  const [days, setDays] = useState(7);
  const [onlySource, setOnlySource] = useState('');
  const [results, setResults] = useState<{ items: BlogNewsItem[]; failures: { source: string; error: string }[] } | null>(null);
  const [collect, setCollect] = useState<BlogCollectState | null>(o.collect);
  const [collecting, setCollecting] = useState(false);
  const [picked, setPicked] = useState<BlogNewsItem[]>([]);
  const [angle, setAngle] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState<'search' | 'generate'>();
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});

  async function search() {
    setBusy('search');
    setError(undefined);
    try {
      const filter = onlySource === 'NEWSLETTER' || onlySource === 'SITE' ? { kind: onlySource as 'SITE' | 'NEWSLETTER' } : onlySource ? { sources: [onlySource] } : {};
      const r = await api.blogSearch({ query, days, ...filter });
      setResults(r);
      if (r.collect) setCollect(r.collect);
    } catch (e) {
      setError(errorText(e, 'Não deu para buscar agora.'));
    } finally {
      setBusy(undefined);
    }
  }

  // Abre já com a lista das notícias coletadas (as mais recentes da última semana).
  useEffect(() => {
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function collectNow() {
    setCollecting(true);
    setError(undefined);
    try {
      setCollect(await api.blogCollect());
      if (results) await search();
    } catch (e) {
      setError(errorText(e, 'Não deu para buscar agora.'));
    } finally {
      setCollecting(false);
    }
  }

  function toggle(item: BlogNewsItem) {
    setPicked((cur) => (cur.some((p) => p.url === item.url) ? cur.filter((p) => p.url !== item.url) : cur.length >= MAX_PICK ? cur : [...cur, item]));
  }

  async function generate() {
    setBusy('generate');
    setError(undefined);
    setFields({});
    try {
      onDraft(await api.blogGenerate({ items: picked, angle, notes }));
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields);
      else setError(errorText(e, 'Não deu para gerar agora.'));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="pushform">
      <div className="pushform__main">
        <section className="pushform__step">
          <h3>1. Notícias coletadas: escolha de 1 a 5 (ou pesquise)</h3>
          <div className="blog__collect small">
            <span className="muted">
              {collect
                ? `Busca automática a cada ${o.collectEveryHours} h nos sites e newsletters da lista. Última: ${formatDateTime(collect.at)}, ${collect.added} nova(s) · ${collect.total} gravada(s) nos últimos ${o.keepDays} dias.`
                : `Busca automática a cada ${o.collectEveryHours} h nos sites e newsletters da lista. Ainda não rodou.`}
            </span>
            <button type="button" className="btn btn--small" onClick={() => void collectNow()} disabled={collecting}>
              {collecting ? 'Buscando nos sites…' : 'Buscar agora'}
            </button>
          </div>
          <form
            className="blog__search"
            onSubmit={(e) => {
              e.preventDefault();
              void search();
            }}
          >
            <input className="pushform__input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ex.: carnaval, Lollapalooza, réveillon (vazio traz as mais recentes)" aria-label="Termo da busca" />
            <select className="pushform__input" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Período">
              <option value={2}>Últimos 2 dias</option>
              <option value={7}>Última semana</option>
              <option value={30}>Últimos 30 dias</option>
            </select>
            <select className="pushform__input" value={onlySource} onChange={(e) => setOnlySource(e.target.value)} aria-label="Site">
              <option value="">Sites e newsletters ({o.sources.length})</option>
              <option value="SITE">Só sites</option>
              <option value="NEWSLETTER">Só newsletters</option>
              {o.sources.map((s) => (
                <option key={s.feedUrl} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn--primary" disabled={busy !== undefined}>
              {busy === 'search' ? 'Buscando…' : 'Buscar'}
            </button>
          </form>
          {collect?.failures.length ? <span className="muted small">Na última busca não deu para ler: {collect.failures.map((f) => `${f.source} (${f.error})`).join(' · ')}. Confira o endereço na aba “Sites”.</span> : null}
          {results ? (
            results.items.length ? (
              <ul className="blog__results">
                {results.items.map((it) => {
                  const on = picked.some((p) => p.url === it.url);
                  return (
                    <li key={it.url} className={on ? 'blog__result blog__result--on' : 'blog__result'}>
                      <label className="check">
                        <input type="checkbox" checked={on} disabled={!on && picked.length >= MAX_PICK} onChange={() => toggle(it)} aria-label={`Usar “${it.title}”`} />
                      </label>
                      <div>
                        <a href={it.url} target="_blank" rel="noreferrer" className="blog__resulttitle">
                          {it.title}
                        </a>
                        <span className="muted small">
                          {it.source}
                          {it.kind === 'NEWSLETTER' ? ' (newsletter)' : ''}
                          {it.publishedAt ? ` · notícia de ${formatDateTime(it.publishedAt)}` : ''}
                          {it.collectedAt ? ` · coletada ${formatDateTime(it.collectedAt)}` : ''}
                        </span>
                        {it.summary ? <p className="small">{it.summary}</p> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted small">Nada encontrado. Tente outra palavra ou um período maior.</p>
            )
          ) : (
            <p className="muted small">Carregando as notícias coletadas…</p>
          )}
        </section>
        <section className="pushform__step">
          <h3>2. Seu ponto de vista (é o que deixa o texto genuíno)</h3>
          <textarea className="pushform__input" rows={6} value={angle} maxLength={o.limits.angleMax} onChange={(e) => setAngle(e.target.value)} placeholder="O que você pensa ou viveu sobre o assunto? Uma opinião, uma história real, algo que vocês veem no AskouT. A IA escreve a partir disso e usa as notícias como gancho e fonte." aria-label="Seu ponto de vista" />
          <span className="muted small">
            {angle.trim().length}/{o.limits.angleMax} · mínimo {o.limits.angleMin}
          </span>
          {fields['angle'] ? <span className="small alert">{fields['angle']}</span> : null}
          <label className="pushform__label" htmlFor="blog-notes">
            Observações (opcional)
          </label>
          <textarea id="blog-notes" className="pushform__input" rows={2} value={notes} maxLength={o.limits.notesMax} onChange={(e) => setNotes(e.target.value)} placeholder="Tom, público, palavra que as pessoas buscam no Google, o que evitar…" />
        </section>
      </div>
      <aside className="pushform__side">
        <div className="pushform__step">
          <h3>Escolhidas ({picked.length}/{MAX_PICK})</h3>
          {picked.length ? (
            <ul className="pushform__summary">
              {picked.map((p) => (
                <li key={p.url}>
                  <strong>{p.source}</strong>: {p.title}{' '}
                  <button type="button" className="btn btn--small" onClick={() => toggle(p)} aria-label={`Tirar “${p.title}”`}>
                    tirar
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <span className="muted small">Marque de 1 a {MAX_PICK} notícias.</span>
          )}
          {fields['items'] ? <span className="small alert">{fields['items']}</span> : null}
        </div>
        {error ? (
          <p className="notice notice--bad small" role="alert">
            {error}
          </p>
        ) : null}
        <button type="button" className="btn btn--primary pushform__send" disabled={busy !== undefined || !o.writer || picked.length === 0 || angle.trim().length < o.limits.angleMin} onClick={() => void generate()}>
          {busy === 'generate' ? 'Escrevendo (até 1 min)…' : 'Gerar rascunho com IA'}
        </button>
        <span className="muted small">
          {o.writer ? `Usa o ${o.writer.model} (plano grátis do Google). ` : ''}O rascunho não vai para o site: você revisa, edita e só então publica.
        </span>
      </aside>
    </div>
  );
}


const WHY_NOT: Record<string, string> = {
  NO_NEWS: 'Sem notícias novas o bastante para outra sugestão agora. A busca automática traz mais a cada poucas horas.',
  NO_AI: 'A IA está desligada no servidor (GEMINI_API_KEY).',
  LIMIT: 'O limite grátis da IA acabou por agora. Mais sugestões aparecem quando ele voltar.',
};

function SourceLine({ s }: { s: BlogPostSource }) {
  return (
    <li>
      <a href={s.url} target="_blank" rel="noreferrer">
        {s.title}
      </a>{' '}
      <span className="muted">
        · {s.source}
        {s.publishedAt ? ` · ${formatDateTime(s.publishedAt)}` : ''}
      </span>
    </li>
  );
}

function SuggestionCard({ p, onApprove, onDone }: { p: BlogPost; onApprove: (p: BlogPost) => void; onDone: (n: Notice) => void }) {
  const [busy, setBusy] = useState<string>();
  const [open, setOpen] = useState(false);
  const newest = p.sources.map((x) => x.publishedAt).filter((x): x is string => !!x).sort().at(-1);

  async function act(action: 'APPROVE' | 'SNOOZE' | 'DISCARD') {
    if (action === 'DISCARD' && !window.confirm('Descartar esta sugestão? Ela não volta.')) return;
    setBusy(action);
    try {
      const out = await api.blogDecide(p.id, action);
      if (action === 'APPROVE') onApprove(out);
      else onDone({ ok: true, text: action === 'SNOOZE' ? 'Sugestão guardada: ela volta daqui a 2 dias.' : 'Sugestão descartada.' });
    } catch (e) {
      onDone({ ok: false, text: errorText(e, 'Não deu para salvar a decisão.') });
      setBusy(undefined);
    }
  }

  return (
    <article className="blog__sug">
      <div className="social__postmeta">
        <Badge tone="info">Sugestão</Badge>
        <span className="muted small">
          {newest ? `notícia de ${formatDateTime(newest)}` : `sugerida ${formatDateTime(p.createdAt)}`} · {p.sources.length} fonte(s) · {p.words} palavras
        </span>
      </div>
      {p.pitch ? <p className="blog__pitch small">Por que agora: {p.pitch}</p> : null}
      <h3 className="blog__sugtitle">{p.title}</h3>
      <p className="small">{p.summary}</p>
      <ul className="blog__sugsources small">
        {p.sources.map((x) => (
          <SourceLine key={x.url} s={x} />
        ))}
      </ul>
      <button type="button" className="btn btn--small" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? 'Esconder o texto' : 'Ler o texto sugerido'}
      </button>
      {open ? <div className="blog__preview blog__sugtext" dangerouslySetInnerHTML={{ __html: p.html }} /> : null}
      <div className="social__actions">
        <button type="button" className="btn btn--small btn--primary" disabled={busy !== undefined} onClick={() => void act('APPROVE')}>
          {busy === 'APPROVE' ? 'Abrindo…' : 'Aprovar e revisar'}
        </button>
        <button type="button" className="btn btn--small" disabled={busy !== undefined} onClick={() => void act('SNOOZE')}>
          Ignorar por agora
        </button>
        <button type="button" className="btn btn--small btn--danger-quiet" disabled={busy !== undefined} onClick={() => void act('DISCARD')}>
          Descartar
        </button>
      </div>
    </article>
  );
}

/**
 * Sugestões prontas ao abrir: se não houver nenhuma, gera uma na hora; depois vai gerando mais até ter 3,
 * uma por vez. Com sugestões esperando, não gera de novo (poupa a cota grátis da IA).
 */
function Suggestions({ o, onApprove, onMessage }: { o: BlogOverview; onApprove: (p: BlogPost) => void; onMessage: (n: Notice) => void }) {
  const [list, setList] = useState<BlogPost[] | null>(null);
  const [snoozed, setSnoozed] = useState(0);
  const [making, setMaking] = useState(false);
  const [stopped, setStopped] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  // Cada abertura ganha um número; respostas de uma abertura antiga (ou da tela já fechada) são ignoradas.
  const run = useRef(0);

  useEffect(() => {
    const mine = ++run.current;
    void (async () => {
      try {
        const r = await api.blogSuggestions();
        if (mine !== run.current) return;
        setList(r.suggestions);
        setSnoozed(r.snoozed);
        if (r.canGenerate) await fill(r.suggestions.length, r.target, mine);
      } catch (e) {
        if (mine === run.current) setError(errorText(e, 'Não deu para carregar as sugestões.'));
      }
    })();
    return () => {
      run.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function fill(have: number, target: number, mine = run.current) {
    const alive = { get current() { return mine === run.current; } };
    let count = have;
    while (alive.current && count < target) {
      setMaking(true);
      try {
        const r = await api.blogSuggestMore(count === 0 ? 1 : target);
        if (!alive.current) return;
        if (!r.suggestion) {
          if (r.reason !== 'ENOUGH') setStopped(WHY_NOT[r.reason] ?? null);
          break;
        }
        const created = r.suggestion;
        setList((cur) => [...(cur ?? []), created]);
        count += 1;
      } catch (e) {
        if (alive.current) setStopped(errorText(e, 'A IA não respondeu agora.'));
        break;
      } finally {
        if (alive.current) setMaking(false);
      }
    }
  }

  function removeAndRefill(id: string) {
    const next = (list ?? []).filter((x) => x.id !== id);
    setList(next);
    if (o.writer && !making) void fill(next.length, 3);
  }

  if (error) return <p className="notice notice--bad small">{error}</p>;
  if (!list) return <p className="muted small">Carregando sugestões…</p>;
  return (
    <div className="blog__sugs">
      <p className="muted small">
        Postagens sugeridas a partir das notícias gravadas: o assunto que aparece em mais de um veículo. Aprove para revisar e pôr a sua opinião antes de publicar. Nada vai para o site sem você publicar.
        {snoozed ? ` ${snoozed} ignorada(s) voltam depois.` : ''}
      </p>
      {list.map((p) => (
        <SuggestionCard
          key={p.id}
          p={p}
          onApprove={onApprove}
          onDone={(n) => {
            onMessage(n);
            removeAndRefill(p.id);
          }}
        />
      ))}
      {making ? (
        <div className="blog__sug blog__sug--loading muted small">
          {list.length === 0 ? 'Preparando uma sugestão com as notícias de hoje (até 1 minuto)…' : 'Preparando mais uma sugestão…'}
        </div>
      ) : null}
      {!making && stopped ? <p className="muted small">{stopped}</p> : null}
      {!making && list.length === 0 && !stopped && !o.writer ? <p className="notice notice--warn small">{WHY_NOT['NO_AI']}</p> : null}
    </div>
  );
}

interface Draft {
  id: string | null;
  title: string;
  slug: string;
  summary: string;
  body: string;
  sources: BlogPostSource[];
  status: BlogPost['status'];
  locked: boolean;
  url: string | null;
  angle: string | null;
}

function draftFrom(p: BlogPost | null): Draft {
  if (!p) return { id: null, title: '', slug: '', summary: '', body: '', sources: [], status: 'DRAFT', locked: false, url: null, angle: null };
  return { id: p.id, title: p.title, slug: p.slug, summary: p.summary, body: p.body, sources: p.sources, status: p.status, locked: p.publishedAt !== null, url: p.url, angle: p.angle };
}

function Editor({ o, post, onClose, onMessage }: { o: BlogOverview; post: BlogPost | null; onClose: () => void; onMessage: (n: Notice) => void }) {
  const [d, setD] = useState<Draft>(() => draftFrom(post));
  const [busy, setBusy] = useState<'save' | 'publish' | 'unpublish'>();
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }));
  const L = o.limits;
  const [angle, setAngle] = useState(post?.angle ?? '');
  const [rewriting, setRewriting] = useState(false);

  async function rewrite() {
    if (!d.id) return;
    if (!window.confirm('Reescrever o texto com a sua opinião? O título, o resumo e o texto atuais serão trocados.')) return;
    setRewriting(true);
    setError(undefined);
    setFields({});
    try {
      const p = await api.blogRewrite(d.id, angle, '');
      setD(draftFrom(p));
      onMessage({ ok: true, text: 'Texto reescrito com a sua opinião. Revise e publique.' });
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields);
      else setError(errorText(e, 'Não deu para reescrever.'));
    } finally {
      setRewriting(false);
    }
  }

  async function run(action: 'save' | 'publish' | 'unpublish') {
    setBusy(action);
    setError(undefined);
    setFields({});
    try {
      const saved = await api.blogSave(d.id, { title: d.title, summary: d.summary, body: d.body, sources: d.sources, ...(d.locked ? {} : { slug: d.slug }) });
      let out = saved;
      if (action === 'publish' && saved.post.status !== 'PUBLISHED') out = await api.blogPublish(saved.post.id);
      if (action === 'unpublish') out = await api.blogUnpublish(saved.post.id);
      setD(draftFrom(out.post));
      const site = SITE_UPDATE[out.siteUpdate];
      const head = action === 'publish' ? 'Publicado.' : action === 'unpublish' ? 'Tirado do site (voltou para rascunho).' : 'Salvo.';
      onMessage(site ? { ok: site.ok, text: `${head} ${site.text}` } : { ok: true, text: head });
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields);
      else setError(errorText(e, 'Não deu para salvar.'));
    } finally {
      setBusy(undefined);
    }
  }

  const count = (v: string, min: number, max: number) => {
    const n = v.trim().length;
    return <span className={n && (n < min || n > max) ? 'small alert' : 'muted small'}>{n}/{max}{n < min ? ` · mínimo ${min}` : ''}</span>;
  };

  return (
    <div className="pushform blog__editor">
      <div className="pushform__main">
        {d.id && d.status !== 'PUBLISHED' && d.sources.length && o.writer ? (
          <section className={d.angle ? 'pushform__step' : 'pushform__step blog__opinion'}>
            <h3>{d.angle ? 'Sua opinião' : 'Ponha a sua opinião (deixa o texto genuíno)'}</h3>
            <textarea className="pushform__input" rows={3} value={angle} maxLength={L.angleMax} onChange={(e) => setAngle(e.target.value)} placeholder="O que você pensa ou viveu sobre isso? A IA reescreve o texto a partir da sua opinião, com as mesmas fontes." aria-label="Sua opinião" />
            {fields['angle'] ? <span className="small alert">{fields['angle']}</span> : null}
            <span className="social__actions">
              <button type="button" className="btn btn--small btn--primary" disabled={rewriting || angle.trim().length < L.angleMin} onClick={() => void rewrite()}>
                {rewriting ? 'Reescrevendo (até 1 min)…' : 'Reescrever com a minha opinião'}
              </button>
              <span className="muted small">
                {angle.trim().length}/{L.angleMax} · mínimo {L.angleMin}. Ou edite o texto à mão abaixo.
              </span>
            </span>
          </section>
        ) : null}
        <section className="pushform__step">
          <h3>Título</h3>
          <input className="pushform__input blog__title" value={d.title} maxLength={L.titleMax} onChange={(e) => set('title', e.target.value)} aria-label="Título" />
          {count(d.title, L.titleMin, L.titleMax)}
          {fields['title'] ? <span className="small alert">{fields['title']}</span> : null}
          <label className="pushform__label" htmlFor="blog-slug">
            Endereço
          </label>
          {d.locked ? (
            <span className="small">
              /blog/{d.slug}/ <span className="muted">(fixo: já foi publicado)</span>
            </span>
          ) : (
            <input id="blog-slug" className="pushform__input" value={d.slug} onChange={(e) => set('slug', e.target.value)} placeholder="sai do título se ficar vazio" />
          )}
          <label className="pushform__label" htmlFor="blog-summary">
            Resumo (aparece no Google e na lista do blog)
          </label>
          <textarea id="blog-summary" className="pushform__input" rows={2} value={d.summary} maxLength={L.summaryMax} onChange={(e) => set('summary', e.target.value)} />
          {count(d.summary, L.summaryMin, L.summaryMax)}
          <span className="muted small">O Google mostra uns 155 caracteres.</span>
          {fields['summary'] ? <span className="small alert">{fields['summary']}</span> : null}
        </section>
        <section className="pushform__step">
          <h3>Texto</h3>
          <textarea className="pushform__input blog__body" rows={22} value={d.body} maxLength={L.bodyMax} onChange={(e) => set('body', e.target.value)} aria-label="Texto da postagem" />
          {count(d.body, L.bodyMin, L.bodyMax)}
          <span className="muted small">“## ” faz subtítulo, “- ” faz lista, **negrito**, *itálico* e [texto](https://link). Revise os fatos nas matérias antes de publicar.</span>
          {fields['body'] ? <span className="small alert">{fields['body']}</span> : null}
        </section>
        <section className="pushform__step">
          <h3>Fontes (aparecem no fim da postagem)</h3>
          {d.sources.length ? (
            <ul className="pushform__summary">
              {d.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.title}
                  </a>{' '}
                  <span className="muted">
                    {s.source}
                    {s.publishedAt ? ` · ${formatDateTime(s.publishedAt)}` : ''}
                  </span>{' '}
                  <button type="button" className="btn btn--small" onClick={() => set('sources', d.sources.filter((x) => x.url !== s.url))}>
                    tirar
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <span className="muted small">Sem fontes.</span>
          )}
          {d.angle ? (
            <details className="small">
              <summary>Seu ponto de vista usado na geração</summary>
              <p className="blog__angle">{d.angle}</p>
            </details>
          ) : null}
        </section>
      </div>
      <aside className="pushform__side">
        <div className="blog__preview" aria-label="Prévia">
          <h1>{d.title || 'Título'}</h1>
          <p className="blog__lead">{d.summary}</p>
          <div dangerouslySetInnerHTML={{ __html: renderMarkdown(d.body) }} />
        </div>
        {error ? (
          <p className="notice notice--bad small" role="alert">
            {error}
          </p>
        ) : null}
        {d.status === 'PUBLISHED' ? (
          <>
            <button type="button" className="btn btn--primary pushform__send" disabled={busy !== undefined} onClick={() => void run('save')}>
              {busy === 'save' ? 'Salvando…' : 'Salvar e atualizar no site'}
            </button>
            {d.url ? (
              <a className="btn pushform__send" href={d.url} target="_blank" rel="noreferrer">
                Ver no site
              </a>
            ) : null}
            <button type="button" className="btn btn--small btn--danger-quiet" disabled={busy !== undefined} onClick={() => void run('unpublish')}>
              {busy === 'unpublish' ? 'Tirando…' : 'Tirar do site'}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn--primary pushform__send" disabled={busy !== undefined} onClick={() => { if (window.confirm('Publicar no blog do site? Confira os fatos e as fontes antes.')) void run('publish'); }}>
              {busy === 'publish' ? 'Publicando…' : 'Publicar no site'}
            </button>
            <button type="button" className="btn pushform__send" disabled={busy !== undefined} onClick={() => void run('save')}>
              {busy === 'save' ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          </>
        )}
        <button type="button" className="btn btn--small" onClick={onClose}>
          Voltar
        </button>
      </aside>
    </div>
  );
}

function PostList({ posts, onEdit, onChange, onMessage }: { posts: BlogPost[]; onEdit: (p: BlogPost) => void; onChange: () => void; onMessage: (n: Notice) => void }) {
  const [busy, setBusy] = useState<string>();

  async function remove(p: BlogPost) {
    if (!window.confirm(p.status === 'PUBLISHED' ? 'Apagar esta postagem? Ela sai do site também.' : 'Apagar este rascunho?')) return;
    setBusy(p.id);
    try {
      const r = await api.blogDelete(p.id);
      onMessage(SITE_UPDATE[r.siteUpdate] ?? { ok: true, text: 'Apagado.' });
    } catch (e) {
      onMessage({ ok: false, text: errorText(e, 'Não deu para apagar.') });
    } finally {
      setBusy(undefined);
      onChange();
    }
  }

  return (
    <ul className="social__posts">
      {posts.map((p) => (
        <li key={p.id} className="blog__post">
          <div className="social__postmeta">
            {p.status === 'PUBLISHED' ? <Badge tone="ok">No site</Badge> : <Badge>Rascunho</Badge>}
            <span className="muted small">
              {p.publishedAt ? `publicado ${formatDate(p.publishedAt)}` : `criado ${formatDateTime(p.createdAt)}`} · {p.words} palavras{p.aiModel ? ' · gerado com IA' : ''}
            </span>
          </div>
          <strong>{p.title}</strong>
          <p className="small muted">{p.summary}</p>
          <div className="social__actions">
            <button type="button" className="btn btn--small btn--primary" onClick={() => onEdit(p)} disabled={busy === p.id}>
              {p.status === 'PUBLISHED' ? 'Editar' : 'Revisar e publicar'}
            </button>
            {p.status === 'PUBLISHED' ? (
              <a className="btn btn--small" href={p.url} target="_blank" rel="noreferrer">
                Ver no site
              </a>
            ) : null}
            <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => void remove(p)} disabled={busy === p.id}>
              Apagar
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Sources({ initial, onSaved }: { initial: BlogSource[]; onSaved: (n: Notice) => void }) {
  const [list, setList] = useState<BlogSource[]>(initial);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const update = (i: number, k: keyof BlogSource, v: string) => setList((cur) => cur.map((s, j) => (j === i ? { ...s, [k]: v } : s)));

  async function save() {
    setBusy(true);
    setFields({});
    try {
      const r = await api.blogSetSources(list.filter((s) => s.name.trim() || s.feedUrl.trim()));
      setList(r.sources);
      onSaved({ ok: true, text: 'Sites salvos.' });
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields);
      else onSaved({ ok: false, text: errorText(e, 'Não deu para salvar.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pushform__step">
      <h3>Sites e newsletters de onde vêm as notícias</h3>
      <span className="muted small">Use o endereço do feed RSS (quase todo site tem: costuma ser /feed/ ou /rss/). Só entram as notícias que falam de evento (show, festa, festival, teatro…). Newsletters do Substack têm em /feed, as do Ghost em /rss/ e as do beehiiv em rss.beehiiv.com. Até 30.</span>
      <ul className="blog__sources">
        {list.map((s, i) => (
          <li key={i}>
            <input className="pushform__input" value={s.name} onChange={(e) => update(i, 'name', e.target.value)} placeholder="Nome" aria-label="Nome do site" />
            <input className="pushform__input" value={s.feedUrl} onChange={(e) => update(i, 'feedUrl', e.target.value)} placeholder="https://site.com.br/feed/" aria-label="Endereço do feed" />
            <select className="pushform__input" value={s.kind ?? 'SITE'} onChange={(e) => update(i, 'kind', e.target.value)} aria-label="Tipo">
              <option value="SITE">Site</option>
              <option value="NEWSLETTER">Newsletter</option>
            </select>
            <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => setList((cur) => cur.filter((_, j) => j !== i))}>
              Tirar
            </button>
            {fields[`sources.${i}.name`] || fields[`sources.${i}.feedUrl`] ? <span className="small alert">{fields[`sources.${i}.name`] ?? fields[`sources.${i}.feedUrl`]}</span> : null}
          </li>
        ))}
      </ul>
      <span className="social__actions">
        <button type="button" className="btn btn--small" onClick={() => setList((cur) => [...cur, { name: '', feedUrl: '', kind: 'SITE' }])} disabled={list.length >= 30}>
          Adicionar
        </button>
        <button type="button" className="btn btn--small btn--primary" onClick={() => void save()} disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar sites'}
        </button>
      </span>
    </section>
  );
}

export function BlogPage() {
  const overview = useAsync(() => api.blogOverview(), []);
  const posts = useAsync(() => api.blogPosts(), []);
  const [tab, setTab] = useState<Tab>('sugestoes');
  const [editing, setEditing] = useState<{ post: BlogPost | null } | null>(null);
  const [message, setMessage] = useState<Notice>(null);
  const top = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  return (
    <>
      <PageHead title="Blog do site" hint="Pesquise notícias de shows, festas e festivais, gere o rascunho com IA a partir do seu ponto de vista, revise e publique no blog do site (lido pelo Google sem JavaScript)." />
      {message ? (
        <p className={`notice ${message.ok ? 'notice--ok' : 'notice--bad'}`} role="status">
          {message.text}{' '}
          <button type="button" className="btn btn--small" onClick={() => setMessage(null)}>
            Fechar
          </button>
        </p>
      ) : null}
      <Loadable state={overview} empty="" isEmpty={() => false}>
        {(o) =>
          !o.available ? (
            <p className="notice notice--warn">O blog ainda não foi configurado no servidor.</p>
          ) : editing ? (
            <Editor
              key={editing.post?.id ?? 'novo'}
              o={o}
              post={editing.post}
              onClose={() => {
                setEditing(null);
                setTab('postagens');
                posts.reload();
              }}
              onMessage={(n) => {
                setMessage(n);
                posts.reload();
                top();
              }}
            />
          ) : (
            <>
              <Setup o={o} />
              <div className="blog__bar">
                <Tabs
                  value={tab}
                  onChange={setTab}
                  options={[
                    { value: 'sugestoes', label: 'Sugestões' },
                    { value: 'escrever', label: 'Notícias coletadas' },
                    { value: 'postagens', label: 'Postagens', ...(posts.data ? { count: posts.data.posts.length } : {}) },
                    { value: 'sites', label: 'Sites' },
                  ]}
                />
                <button type="button" className="btn btn--small" onClick={() => setEditing({ post: null })}>
                  Nova postagem (à mão)
                </button>
              </div>
              {tab === 'sugestoes' ? (
                <Suggestions
                  o={o}
                  onApprove={(p) => {
                    setMessage({ ok: true, text: 'Sugestão aprovada. Ponha a sua opinião, revise e publique.' });
                    setEditing({ post: p });
                    posts.reload();
                    top();
                  }}
                  onMessage={setMessage}
                />
              ) : tab === 'escrever' ? (
                <Writer
                  o={o}
                  onDraft={(p) => {
                    setMessage({ ok: true, text: 'Rascunho pronto. Revise, ajuste com a sua voz e publique.' });
                    setEditing({ post: p });
                    posts.reload();
                    top();
                  }}
                />
              ) : tab === 'postagens' ? (
                <Loadable state={posts} empty="Nenhuma postagem ainda." isEmpty={(d) => d.posts.length === 0}>
                  {(d) => <PostList posts={d.posts} onEdit={(p) => { setEditing({ post: p }); top(); }} onChange={posts.reload} onMessage={setMessage} />}
                </Loadable>
              ) : (
                <Sources
                  initial={o.sources}
                  onSaved={(n) => {
                    setMessage(n);
                    overview.reload();
                  }}
                />
              )}
            </>
          )
        }
      </Loadable>
    </>
  );
}
