import { LockIcon } from './icons.tsx';
import { t } from '../lib/i18n/index.ts';

/**
 * Quem vê as fotos: privado (padrão, fica só aqui, como lembrança de quem foi) ou público (aparece também nas fotos do
 * local). Usado no feed do evento e no álbum.
 */
export function PhotoPrivacy({ isPublic, onChange, disabled = false }: { isPublic: boolean; onChange: (isPublic: boolean) => void; disabled?: boolean }) {
  return (
    <div className="photoprivacy">
      <div className="segmented" role="radiogroup" aria-label={t('Quem vê as fotos')}>
        <button type="button" role="radio" className={`segmented__tab${!isPublic ? ' segmented__tab--on' : ''}`} aria-checked={!isPublic} disabled={disabled} onClick={() => onChange(false)}>
          <LockIcon /> {t('Privado')}
        </button>
        <button type="button" role="radio" className={`segmented__tab${isPublic ? ' segmented__tab--on' : ''}`} aria-checked={isPublic} disabled={disabled} onClick={() => onChange(true)}>
          {t('Público')}
        </button>
      </div>
      <p className="muted photoprivacy__hint">{isPublic ? t('Aparece também nas fotos do local, para quem abrir a página dele.') : t('Fica só aqui, como lembrança de quem foi.')}</p>
    </div>
  );
}
