import { useState } from 'react';
import type { ReactNode } from 'react';
import { Sheet } from './agenda.tsx';
import { BoltIcon, CalendarIcon, CameraIcon, ClockIcon, MapIcon, MoonIcon, PinIcon, TicketIcon, TrophyIcon, UsersIcon } from './icons.tsx';
import { Button, Notice } from './ui.tsx';
import { api } from '../client.ts';
import { toApiError } from '../lib/errors.ts';
import { t } from '../lib/i18n/index.ts';
import type { BadgeId, ProfileBadge } from '../lib/types.ts';
import { firstTime } from '../lib/celebrate.ts';
import { safeStorage } from '../lib/hints.ts';

interface BadgeInfo {
  icon: () => ReactNode;
  name: () => string;
  /** Linha curta com a conquista (aparece ao passar o dedo/mouse e na folha). */
  summary: (b: ProfileBadge) => string;
  /** Como se ganha o selo. */
  rule: (b: ProfileBadge) => string;
}

const BADGES: Record<BadgeId, BadgeInfo> = {
  REFERRAL: {
    icon: () => <UsersIcon />,
    name: () => t('Trouxe a galera'),
    summary: (b) => t('Trouxe {n} amigos para o AskouT', { n: b.count }),
    rule: (b) => t('Ganha quem convida {n} amigos que entram e voltam ao app em outro dia.', { n: b.threshold }),
  },
  ORGANIZER: {
    icon: () => <CalendarIcon />,
    name: () => t('Organizador'),
    summary: (b) => t('Organizou {n} eventos com mais de 2 pessoas', { n: b.count }),
    rule: (b) => t('Ganha quem cria {n} eventos com mais de 2 pessoas (contando quem organizou). Só contam convidados confirmados com conta de mais de uma semana.', { n: b.threshold }),
  },
  REGULAR: {
    icon: () => <TicketIcon />,
    name: () => t('Figurinha carimbada'),
    summary: (b) => t('Foi a {n} eventos', { n: b.count }),
    rule: (b) => t('Ganha quem confirma presença e vai a {n} eventos de organizadores diferentes.', { n: b.threshold }),
  },
  NOW: {
    icon: () => <BoltIcon />,
    name: () => t('Bora agora'),
    summary: (b) => t('Encontrou {n} pessoas pelo NOW', { n: b.count }),
    rule: (b) => t('Ganha quem se encontra pelo NOW com {n} pessoas diferentes.', { n: b.threshold }),
  },
  EXPLORER: {
    icon: () => <MapIcon />,
    name: () => t('Explorador'),
    summary: (b) => t('Fez check-in em {n} rolês diferentes', { n: b.count }),
    rule: (b) => t('Ganha quem faz check-in pelo QR code em {n} rolês diferentes. Voltar ao mesmo lugar não conta de novo.', { n: b.threshold }),
  },
  NIGHT_OWL: {
    icon: () => <MoonIcon />,
    name: () => t('Corujão'),
    summary: (b) => t('Foi a {n} rolês da noite', { n: b.count }),
    rule: (b) => t('Ganha quem confirma presença e vai a {n} eventos que começam depois das 22 h, de organizadores diferentes.', { n: b.threshold }),
  },
  LOCAL: {
    icon: () => <PinIcon />,
    name: () => t('De casa'),
    summary: (b) => t('Foi a {n} eventos no mesmo lugar', { n: b.count }),
    rule: (b) => t('Ganha quem confirma presença e vai a {n} eventos no mesmo local.', { n: b.threshold }),
  },
  PHOTOGRAPHER: {
    icon: () => <CameraIcon />,
    name: () => t('Fotógrafo do rolê'),
    summary: (b) => t('Mandou fotos de {n} rolês', { n: b.count }),
    rule: (b) => t('Ganha quem manda fotos para o álbum de {n} rolês diferentes.', { n: b.threshold }),
  },
  RACE_WINNER: {
    icon: () => <TrophyIcon />,
    name: () => t('Foguete'),
    summary: (b) => t('Chegou em primeiro em {n} corridas até o evento', { n: b.count }),
    rule: (b) => t('Ganha quem chega em primeiro em {n} corridas até o evento (com pelo menos mais uma pessoa no resultado).', { n: b.threshold }),
  },
  RACE_LATE: {
    icon: () => <ClockIcon />,
    name: () => t('Atrasadinho'),
    summary: (b) => t('Chegou por último nas corridas de {n} eventos', { n: b.count }),
    rule: (b) => t('Ganha quem chega por último (ou desiste) nas corridas até o evento de {n} eventos diferentes.', { n: b.threshold }),
  },
};

const known = (badges: ProfileBadge[]) => badges.filter((b) => b.id in BADGES);

/** Quantos selos aparecem direto no perfil; o resto vira um "+X" que abre a lista completa. */
const VISIBLE_BADGES = 2;

/**
 * Selos do perfil. Aparecem os primeiros VISIBLE_BADGES e um "+X" com o resto; tocar no "+X" abre a lista de todos.
 * Tocar num selo explica como ele se ganha; no próprio perfil a pessoa também pode esconder ou mostrar o selo
 * (escondido, só ela o vê, apagado).
 */
/** Selos que a dona do perfil vê pela primeira vez neste aparelho. Na primeira visita de todas, guarda os que já tinha sem comemorar. */
function freshBadges(ids: readonly string[]): ReadonlySet<string> {
  const storage = safeStorage();
  if (!storage) return new Set();
  const seeded = storage.getItem('askout.celebrated.badge') !== null;
  const fresh = ids.filter((id) => firstTime('badge', id, storage));
  return new Set(seeded ? fresh : []);
}

export function ProfileBadges({ badges, isSelf, onChanged }: { badges: ProfileBadge[]; isSelf: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState<ProfileBadge | undefined>(undefined);
  const [allOpen, setAllOpen] = useState(false);
  const list = known(badges);
  // Selo recém-ganho entra com um salto e um reflexo, só na primeira vista.
  const [fresh] = useState(() => (isSelf ? freshBadges(list.map((b) => b.id)) : new Set<string>()));
  if (list.length === 0) return null;
  const shown = list.length > VISIBLE_BADGES ? list.slice(0, VISIBLE_BADGES) : list;
  const rest = list.length - shown.length;
  return (
    <>
      <ul className="profile__badges" aria-label={t('Selos')}>
        {shown.map((b) => (
          <li key={b.id} className={fresh.has(b.id) ? 'profile__badgewrap--new' : undefined}>
            <BadgeChip badge={b} onClick={() => setOpen(b)} />
          </li>
        ))}
        {rest > 0 ? (
          <li>
            <button type="button" className="profile__badge profile__badge--more" onClick={() => setAllOpen(true)} aria-haspopup="dialog" aria-label={t('Ver todos os {n} selos', { n: list.length })}>
              {t('+{n}', { n: rest })}
            </button>
          </li>
        ) : null}
      </ul>
      {allOpen && !open ? (
        <Sheet title={t('Selos')} onClose={() => setAllOpen(false)}>
          <ul className="badgelist">
            {list.map((b) => {
              const info = BADGES[b.id];
              return (
                <li key={b.id}>
                  <button type="button" className={`badgelist__item${b.hidden ? ' badgelist__item--hidden' : ''}`} onClick={() => setOpen(b)} aria-haspopup="dialog">
                    <span className="badgelist__icon" aria-hidden="true">
                      {info.icon()}
                    </span>
                    <span className="badgelist__text">
                      <span className="badgelist__name">
                        {info.name()}
                        {b.hidden ? <span className="badgelist__flag">{t('(escondido)')}</span> : null}
                      </span>
                      <span className="badgelist__summary">{info.summary(b)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Sheet>
      ) : null}
      {open ? (
        <BadgeSheet
          badge={open}
          isSelf={isSelf}
          onClose={() => setOpen(undefined)}
          onChanged={() => {
            setOpen(undefined);
            setAllOpen(false);
            onChanged();
          }}
        />
      ) : null}
    </>
  );
}

function BadgeChip({ badge, onClick }: { badge: ProfileBadge; onClick: () => void }) {
  const info = BADGES[badge.id];
  return (
    <button type="button" className={`profile__badge${badge.hidden ? ' profile__badge--hidden' : ''}`} title={info.summary(badge)} onClick={onClick} aria-haspopup="dialog">
      {info.icon()}
      <span>{info.name()}</span>
      {badge.hidden ? <span className="visually-hidden">{t('(escondido)')}</span> : null}
    </button>
  );
}

function BadgeSheet({ badge, isSelf, onClose, onChanged }: { badge: ProfileBadge; isSelf: boolean; onClose: () => void; onChanged: () => void }) {
  const info = BADGES[badge.id];
  const [error, setError] = useState<string | undefined>(undefined);
  async function toggle() {
    setError(undefined);
    try {
      await api.setBadgeHidden(badge.id, !badge.hidden);
      onChanged();
    } catch (e) {
      setError(toApiError(e).message);
    }
  }
  return (
    <Sheet title={info.name()} onClose={onClose}>
      <div className="badgesheet">
        <span className="badgesheet__icon" aria-hidden="true">
          {info.icon()}
        </span>
        <p className="badgesheet__summary">{info.summary(badge)}</p>
        <p className="badgesheet__rule">{info.rule(badge)}</p>
        {isSelf ? (
          <>
            {badge.hidden ? <p className="badgesheet__note">{t('Escondido: só você vê este selo.')}</p> : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button variant="secondary" full onClick={toggle}>
              {badge.hidden ? t('Mostrar no perfil') : t('Esconder do perfil')}
            </Button>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
