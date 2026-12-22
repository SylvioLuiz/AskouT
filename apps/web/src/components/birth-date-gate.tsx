import { useState } from 'react';
import type { ReactNode } from 'react';
import { useAuthContext } from '../auth.tsx';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { birthDateProblem, todayIso } from '../lib/age.ts';
import { toApiError } from '../lib/errors.ts';
import { t } from '../lib/i18n/index.ts';
import { Button, Field, Notice } from './ui.tsx';

/**
 * Conta antiga, de antes da regra 18+, sem data de nascimento: pede a data ao abrir, antes de seguir.
 * Ninguém é bloqueado pela idade: quem tem menos de 18 continua usando, só sem ver os eventos +18 (a API esconde).
 * Enquanto a situação não chega, ou se a consulta falhar, o app abre normalmente (até informar, os eventos +18 ficam escondidos).
 */
export function BirthDateGate({ children }: { children: ReactNode }) {
  const status = useAsync(() => api.ageStatus(), []);
  const [done, setDone] = useState(false);
  if (done || !status.data || status.data.declared) return <>{children}</>;
  return <BirthDateNotice onDone={() => setDone(true)} />;
}

function BirthDateNotice({ onDone }: { onDone: () => void }) {
  const { signOut } = useAuthContext();
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const problem = birthDateProblem(birth, new Date());
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await api.declareAge(birth);
      onDone();
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="termsgate" aria-labelledby="birthgate-title">
      <form className="termsgate__card" onSubmit={(event) => void save(event)} noValidate>
        <h1 id="birthgate-title">{t('Qual a sua data de nascimento?')}</h1>
        <p>{t('Sua conta é de antes de pedirmos a data de nascimento. Alguns eventos são só para maiores de 18, e ela serve para saber o que mostrar para você. Não aparece para ninguém.')}</p>
        <Field label={t('Data de nascimento')} type="date" value={birth} onChange={setBirth} error={error} max={todayIso()} autoComplete="bday" />
        <Button type="submit" full loading={busy}>
          {t('Continuar')}
        </Button>
        <button type="button" className="linkbtn" onClick={signOut}>
          {t('Sair')}
        </button>
      </form>
    </main>
  );
}
