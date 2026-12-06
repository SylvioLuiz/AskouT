import type { MeetupStep } from '../lib/flash.ts';
import { t } from '../lib/i18n/index.ts';

/** Selo do encontro em andamento: um ponto que pulsa e "Rolando agora". */
export function LiveBadge() {
  return (
    <span className="livebadge">
      <span className="livebadge__dot" aria-hidden="true" />
      {t('Rolando agora')}
    </span>
  );
}

const STEPS: readonly MeetupStep[] = ['PLAN', 'GOING', 'TOGETHER'];

function stepLabel(step: MeetupStep): string {
  return step === 'PLAN' ? t('Combinar lugar') : step === 'GOING' ? t('A caminho') : t('Juntos');
}

/** As três etapas do encontro (combinar o lugar, a caminho, juntos), com a de agora em destaque. */
export function MeetupSteps({ step }: { step: MeetupStep }) {
  const now = STEPS.indexOf(step);
  return (
    <ol className="meetsteps" aria-label={t('Etapas do encontro')}>
      {STEPS.map((s, i) => (
        <li key={s} className={`meetsteps__step${i <= now ? ' meetsteps__step--done' : ''}${i === now ? ' meetsteps__step--now' : ''}`} aria-current={i === now ? 'step' : undefined}>
          <span className="meetsteps__bar" aria-hidden="true" />
          <span className="meetsteps__label">{stepLabel(s)}</span>
        </li>
      ))}
    </ol>
  );
}
