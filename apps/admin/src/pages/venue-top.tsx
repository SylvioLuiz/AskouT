import { useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import type { VenueTopView } from '../types.ts';
import { Badge, Loadable, PageHead } from '../ui.tsx';

/**
 * Top 10 por nicho: os locais mais bem avaliados de cada gosto, pela nota, check-ins e quem quer ir. Fica escondido no app
 * até a gestão ligar aqui (a troca entra na auditoria).
 */
export function VenueTopPage() {
  const state = useAsync(() => api.venueTop(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [open, setOpen] = useState<string | undefined>();

  async function toggle(view: VenueTopView) {
    setBusy(true);
    setError(undefined);
    try {
      await api.setVenueTopPublic(!view.public);
      state.reload();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title="Top 10 por nicho" hint="Ordem: nota média, puxada para 4 quando o local tem poucas notas, com check-ins dos últimos 90 dias e quem marcou Quero ir. Entram locais com pelo menos uma nota." />
      <Loadable state={state} empty="Nenhum nicho com locais avaliados ainda." isEmpty={(v) => v.niches.length === 0 && !v.public}>
        {(view) => (
          <>
            <section className="card">
              <p>
                No app: {view.public ? <Badge tone="ok">Aparece</Badge> : <Badge>Escondido</Badge>}
              </p>
              <p className="muted small">{view.public ? 'O Top 10 aparece no Explorar do app para todo mundo.' : 'Só a gestão vê esta lista. Ligue quando os nichos tiverem locais suficientes.'}</p>
              <button type="button" className={view.public ? 'btn' : 'btn btn--primary'} disabled={busy} onClick={() => void toggle(view)}>
                {view.public ? 'Esconder do app' : 'Mostrar no app'}
              </button>
              {error ? <p className="error" role="alert">{error}</p> : null}
            </section>
            {view.niches.length === 0 ? <p className="muted">Nenhum nicho com locais avaliados ainda.</p> : null}
            {view.niches.map((n) => (
              <section key={n.niche.id} className="card">
                <h2>
                  <button type="button" className="linkbtn" aria-expanded={open === n.niche.id} onClick={() => setOpen(open === n.niche.id ? undefined : n.niche.id)}>
                    {n.niche.label} <span className="muted small">({n.venues.length})</span>
                  </button>
                </h2>
                {open === n.niche.id ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">Local</th>
                        <th scope="col">Nota</th>
                        <th scope="col">Check-ins</th>
                        <th scope="col">Quero ir</th>
                      </tr>
                    </thead>
                    <tbody>
                      {n.venues.map((r) => (
                        <tr key={r.venue.id}>
                          <td>{r.rank}</td>
                          <td>
                            {r.venue.name}
                            <div className="muted small">{[r.venue.category, r.venue.address].filter(Boolean).join(' · ')}</div>
                          </td>
                          <td>
                            {r.rating.toFixed(1).replace('.', ',')} <span className="muted small">({r.ratingCount})</span>
                          </td>
                          <td>{r.checkins}</td>
                          <td>{r.wishes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </section>
            ))}
          </>
        )}
      </Loadable>
    </>
  );
}
