import { TicketIcon } from './icons.tsx';
import { t } from '../lib/i18n/index.ts';

/**
 * Linha "Link dos ingressos" do Mais detalhes (criação e edição do evento): onde comprar o ingresso, se houver.
 * Opcional; a página do evento mostra o botão "Comprar ingresso" quando está preenchido.
 */
export function EventTicketRow({ value, onChange, disabled }: { value: string; onChange: (url: string) => void; disabled?: boolean }) {
  return (
    <div className="evextras__row evextras__row--text">
      <span className="evextras__icon" aria-hidden="true">
        <TicketIcon />
      </span>
      <span className="evmore__rowtext">
        <span className="evextras__label" id="evticket-label">{t('Link dos ingressos')}</span>
        <span className="evmore__sub evmore__sub--wrap">{t('Onde comprar, se tiver venda (opcional)')}</span>
      </span>
      <input
        className="field__input evextras__input"
        type="url"
        inputMode="url"
        autoComplete="off"
        value={value}
        maxLength={500}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://"
        aria-labelledby="evticket-label"
      />
    </div>
  );
}
