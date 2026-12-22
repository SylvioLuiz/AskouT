import { api } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { Icon } from '../icons.tsx';
import { go } from '../router.ts';
import type { RoutePath } from '../routes.ts';
import { Loadable, PageHead } from '../ui.tsx';

const fmt = new Intl.NumberFormat('pt-BR');

function navigate(to: RoutePath) {
  return (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // nova aba continua funcionando
    e.preventDefault();
    go(to);
  };
}

function Metric({ label, value, sub, to }: { label: string; value: number; sub?: string; to: RoutePath }) {
  return (
    <a className="metric" href={to} onClick={navigate(to)}>
      <span className="metric__label">{label}</span>
      <strong className="metric__value">{fmt.format(value)}</strong>
      {sub ? <span className="metric__sub">{sub}</span> : null}
    </a>
  );
}

const CHECK = 'M5 12l5 5 9-10';
const ALERT = 'M12 8v5M12 16.5h.01M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z';
const SHORTCUTS: { label: string; to: RoutePath; d: string }[] = [
  { label: 'Adicionar ou importar locais', to: '/locais', d: 'M12 5v14M5 12h14' },
  { label: 'Enviar notificação', to: '/notificacoes', d: 'M22 2L11 13M22 2l-7 20-4-9-9-4z' },
  { label: 'Ver retenção', to: '/retencao', d: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
];

export function DashboardPage() {
  const stats = useAsync(() => api.stats(), []);
  // À parte: se as enquetes falharem, o resto do painel aparece igual.
  const polls = useAsync(() => api.feedPolls(), []);
  return (
    <>
      <PageHead title="Painel" hint="O que precisa de atenção e um retrato do app." />
      <Loadable state={stats} empty="Sem dados." isEmpty={() => false}>
        {(s) => {
          const reports = s.openPostReports + (s.openStoryReports ?? 0) + (s.openFeedReports ?? 0) + s.openConversationReports + (s.openUserReports ?? 0);
          const pending: { label: string; count: number; to: RoutePath }[] = [
            { label: 'Denúncias', count: reports, to: '/denuncias' },
            { label: 'Pedidos de donos', count: s.pendingClaims, to: '/pedidos' },
            { label: 'Inscrições de bares', count: s.pendingVenueSignups ?? 0, to: '/inscricoes-bares' },
            { label: 'Feed aguardando o dono', count: s.pendingFeedPosts ?? 0, to: '/feed' },
          ];
          const total = pending.reduce((n, p) => n + p.count, 0);
          return (
            <>
              <section className={'attention' + (total > 0 ? ' attention--due' : '')} aria-label="Precisa de você">
                <span className="attention__icon" aria-hidden="true"><Icon d={total > 0 ? ALERT : CHECK} size={18} /></span>
                <div className="attention__text">
                  <strong>{total > 0 ? `${fmt.format(total)} ${total === 1 ? 'item esperando' : 'itens esperando'} você` : 'Tudo em dia'}</strong>
                  <span className="muted small">{total > 0 ? 'Clique para resolver.' : 'Nenhuma denúncia, pedido de dono, inscrição de bar ou publicação do feed esperando você.'}</span>
                </div>
                <div className="attention__chips">
                  {pending.map((p) => (
                    <a key={p.label} href={p.to} onClick={navigate(p.to)} className={'chip' + (p.count > 0 ? ' chip--due' : '')}>
                      {p.label} <b>{fmt.format(p.count)}</b>
                    </a>
                  ))}
                </div>
              </section>

              <h2 className="section">O app em números</h2>
              <div className="metrics">
                <Metric label="Pessoas" value={s.users} sub={s.suspendedUsers > 0 ? `${fmt.format(s.suspendedUsers)} suspensa(s)` : 'nenhuma suspensa'} to="/pessoas" />
                <Metric label="Locais" value={s.venues} sub={`${fmt.format(s.venuesWithOwner)} com responsável`} to="/locais" />
                <Metric label="Eventos" value={s.placeEvents + s.userEvents} sub={`${fmt.format(s.placeEvents)} de locais · ${fmt.format(s.userEvents)} de pessoas`} to="/eventos" />
                <Metric label="Posts" value={s.posts} to="/posts" />
                <Metric label="Donos de locais aprovados" value={s.approvedClaims} to="/pedidos" />
                {polls.data ? <Metric label="Amizades por enquetes" value={polls.data.friendships.total} sub={`${fmt.format(polls.data.friendships.last7Days)} nos últimos 7 dias`} to="/enquetes" /> : null}
              </div>

              <h2 className="section">Atalhos</h2>
              <div className="shortcuts">
                {SHORTCUTS.map((a) => (
                  <a key={a.label} className="shortcut" href={a.to} onClick={navigate(a.to)}>
                    <Icon d={a.d} />
                    <span>{a.label}</span>
                  </a>
                ))}
              </div>
            </>
          );
        }}
      </Loadable>
    </>
  );
}
