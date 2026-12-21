import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import type { AppVersionConfig } from '../types.ts';
import { Loadable, PageHead } from '../ui.tsx';

type Platform = keyof AppVersionConfig;
type Field = 'latest' | 'minimum';
type Draft = Record<Platform, Record<Field, string>>;

const PLATFORMS: { id: Platform; label: string; where: string }[] = [
  { id: 'android', label: 'Android', where: 'Muda sozinha quando a Action do AAB roda com faixa produção. À mão: a versão disponível no Google Play com o build entre parênteses, como o Play Console mostra, ex.: 1.0.18 (157). Assim quem tem a 1.0.18 com um build mais antigo também vê o aviso.' },
  { id: 'ios', label: 'iPhone', where: 'Muda sozinha quando a Apple publica uma versão enviada pela Action "Enviar para revisão". À mão: a versão da App Store, ex.: 1.0.14.' },
];

const toDraft = (c: AppVersionConfig): Draft => ({
  ios: { latest: c.ios.latest ?? '', minimum: c.ios.minimum ?? '' },
  android: { latest: c.android.latest ?? '', minimum: c.android.minimum ?? '' },
});

const toConfig = (d: Draft): AppVersionConfig => ({
  ios: { latest: d.ios.latest.trim() || null, minimum: d.ios.minimum.trim() || null },
  android: { latest: d.android.latest.trim() || null, minimum: d.android.minimum.trim() || null },
});

function Form({ config, onSaved }: { config: AppVersionConfig; onSaved: (c: AppVersionConfig) => void }) {
  const [draft, setDraft] = useState<Draft>(toDraft(config));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(toDraft(config)), [config]);
  const changed = JSON.stringify(toConfig(draft)) !== JSON.stringify(config);

  function set(p: Platform, f: Field, v: string) {
    setSaved(false);
    setDraft((d) => ({ ...d, [p]: { ...d[p], [f]: v } }));
  }

  async function save() {
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      onSaved(await api.saveAppVersion(toConfig(draft)));
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message);
        setFields(e.fields ?? {});
      } else setError('Algo deu errado. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pushform">
      <div className="pushform__main">
        {PLATFORMS.map(({ id, label, where }) => (
          <section key={id} className="pushform__step">
            <h3>{label}</h3>
            <p className="muted small">{where}</p>
            <label className="pushform__label" htmlFor={`${id}-latest`}>
              Versão mais recente na loja
            </label>
            <input id={`${id}-latest`} className="pushform__input" placeholder={id === 'android' ? 'ex.: 1.0.18 (157)' : 'ex.: 1.0.14'} value={draft[id].latest} onChange={(e) => set(id, 'latest', e.target.value)} />
            {fields[`${id}.latest`] ? <span className="small alert">{fields[`${id}.latest`]}</span> : null}
            <p className="muted small">Quem tem uma versão mais antiga vê, ao abrir o app, um aviso com &quot;Atualizar agora&quot; e &quot;Agora não&quot;.</p>
            <label className="pushform__label" htmlFor={`${id}-minimum`}>
              Versão mínima (opcional)
            </label>
            <input id={`${id}-minimum`} className="pushform__input" placeholder="vazio = ninguém é obrigado" value={draft[id].minimum} onChange={(e) => set(id, 'minimum', e.target.value)} />
            {fields[`${id}.minimum`] ? <span className="small alert">{fields[`${id}.minimum`]}</span> : null}
            <p className="muted small">Abaixo dela o app fica travado numa tela que só leva à loja. Use quando uma versão antiga não funciona mais.</p>
          </section>
        ))}
      </div>
      <aside className="pushform__side">
        <ul className="pushform__summary">
          {PLATFORMS.map(({ id, label }) => {
            const c = toConfig(draft)[id];
            return (
              <li key={id}>
                {label}: {c.latest ? `avisa abaixo da ${c.latest}` : 'sem aviso'}
                {c.minimum ? `, obriga abaixo da ${c.minimum}` : ''}
              </li>
            );
          })}
        </ul>
        <p className="muted small">Atualize depois que a versão nova já estiver liberada na loja, senão as pessoas são mandadas para a loja e não acham a atualização.</p>
        {error ? (
          <p className="notice notice--bad" role="alert">
            {error}
          </p>
        ) : null}
        {saved && !changed ? <p className="notice">Salvo. Vale na próxima vez que alguém abrir o app.</p> : null}
        <button type="button" className="btn btn--primary pushform__send" onClick={() => void save()} disabled={busy || !changed}>
          {busy ? 'Salvando…' : 'Salvar'}
        </button>
      </aside>
    </div>
  );
}

export function AppVersionPage() {
  const state = useAsync(() => api.appVersion(), []);
  const [fresh, setFresh] = useState<AppVersionConfig>();
  const data = fresh ?? state.data;
  return (
    <>
      <PageHead title="Versão do app" hint="Ao abrir o app no Android ou no iPhone, quem estiver com uma versão mais antiga que a da loja recebe o pedido para atualizar." />
      <Loadable state={data ? { ...state, data } : state} empty="" isEmpty={() => false}>
        {(d) => <Form config={d} onSaved={setFresh} />}
      </Loadable>
    </>
  );
}
