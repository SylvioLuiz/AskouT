import { ClockIcon, XIcon } from './icons.tsx';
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
