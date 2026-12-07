import { ClockIcon, UsersIcon, XIcon } from './icons.tsx';
import { t } from '../lib/i18n/index.ts';

/**
 * Linha "Entrada até" do Mais detalhes (criação e edição do evento): hora máxima para entrar.
 * Se a hora for antes do início, vale para a madrugada seguinte.
 */
export function EventEntryRow({ value, onChange, disabled }: { value: string; onChange: (time: string) => void; disabled?: boolean }) {
  return (
    <label className="evextras__row evmore__entry">
      <span className="evextras__icon" aria-hidden="true">
        <ClockIcon />
      </span>
      <span className="evmore__rowtext">
        <span className="evextras__label">{t('Entrada até')}</span>
        <span className="evmore__sub">{t('Hora máxima para entrar (opcional)')}</span>
      </span>
      <input type="time" className="field__input evmore__time" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={t('Entrada até')} />
      {value ? (
        <button type="button" className="evrow__clear" onClick={(e) => { e.preventDefault(); onChange(''); }} aria-label={t('Tirar a hora de entrada')}>
          <XIcon />
        </button>
      ) : null}
    </label>
  );
}

/**
 * "Marcar Eu fui depois do fim" do Mais detalhes (criação e edição do evento): depois do fim, quem organiza ainda convida
 * e quem foi marca Eu fui, mesmo sem ter marcado Eu vou (convite no evento privado, botão no público).
 */
export function EventLateJoinRow({ value, onChange, disabled }: { value: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <div className="evextras__row evmore__entry">
      <span className="evextras__icon" aria-hidden="true">
        <UsersIcon />
      </span>
      <span className="evmore__rowtext">
        <span className="evextras__label" id="evlate-label">{t('Marcar “Eu fui” depois do fim')}</span>
        <span className="evmore__sub evmore__sub--wrap">{t('Quem não confirmou antes ainda pode dizer que foi, receber seu convite e ver o álbum')}</span>
      </span>
      <button type="button" role="switch" aria-checked={value} aria-labelledby="evlate-label" className="switch" disabled={disabled} onClick={() => onChange(!value)}>
        <span className="switch__thumb" />
      </button>
    </div>
  );
}
