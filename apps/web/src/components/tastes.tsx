import { tasteIconPaths } from '../lib/taste-icons.ts';
import { useThemes } from '../lib/use-themes.ts';
import { MUSIC_GENRES, tastePicks } from '../lib/themes.ts';
import type { ThemeId } from '../lib/themes.ts';
import { t } from '../lib/i18n/index.ts';

/**
 * Botões dos tipos de rolê (cadastro, configurações e "Veja mais"): cada um liga e desliga. Casa noturna e casa de show
 * ficam num check só, e tipo com poucos locais cadastrados não aparece. `onToggle` recebe todos os ids do botão.
 */
export function TastePicker({ chosen, onToggle, disabled }: { chosen: ReadonlySet<ThemeId>; onToggle: (ids: readonly ThemeId[]) => void; disabled?: boolean }) {
  const themes = useThemes();
  return (
    <ul className="onb__themes">
      {tastePicks(themes, chosen).map((pick) => {
        const on = pick.ids.some((id) => chosen.has(id));
        return (
          <li key={pick.key}>
            <button type="button" className={`onb__theme${on ? ' onb__theme--on' : ''}`} aria-pressed={on} disabled={disabled} onClick={() => onToggle(pick.ids)}>
              <svg className="onb__themeicon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                {tasteIconPaths(pick.icon).map((d) => (
                  <path key={d} d={d} />
                ))}
              </svg>
              <strong>{pick.label}</strong>
              <span>{pick.hint}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Gêneros musicais (segunda etapa do cadastro): cada um liga e desliga. */
export function GenrePicker({ chosen, onToggle, disabled }: { chosen: ReadonlySet<string>; onToggle: (id: string) => void; disabled?: boolean }) {
  return (
    <ul className="onb__themes">
      {MUSIC_GENRES.map((genre) => {
        const on = chosen.has(genre.id);
        return (
          <li key={genre.id}>
            <button type="button" className={`onb__theme${on ? ' onb__theme--on' : ''}`} aria-pressed={on} disabled={disabled} onClick={() => onToggle(genre.id)}>
              <strong>{t(genre.label)}</strong>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Liga ou desliga um ou mais itens num conjunto, sem mexer no original. Se algum do grupo está ligado, desliga todos. */
export function toggleTaste(current: ReadonlySet<string>, ids: string | readonly string[]): Set<string> {
  const list = typeof ids === 'string' ? [ids] : ids;
  const next = new Set(current);
  if (list.some((id) => next.has(id))) for (const id of list) next.delete(id);
  else for (const id of list) next.add(id);
  return next;
}

/** Lista com check de cada tipo (um por linha, sem juntar nenhum). Usada em Editar perfil › Personalizar o seu gosto. */
export function TasteChecklist({ chosen, onToggle, disabled }: { chosen: ReadonlySet<ThemeId>; onToggle: (id: ThemeId) => void; disabled?: boolean }) {
  const themes = useThemes();
  return (
    <ul className="checklist">
      {tastePicks(themes, chosen, false).map((pick) => {
        const id = pick.ids[0]!;
        return (
          <li key={pick.key}>
            <label className="checklist__row">
              <input type="checkbox" checked={chosen.has(id)} disabled={disabled} onChange={() => onToggle(id)} />
              <span className="checklist__text">
                <strong>{pick.label}</strong>
                <small>{pick.hint}</small>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** Lista com check dos estilos musicais. */
export function GenreChecklist({ chosen, onToggle, disabled }: { chosen: ReadonlySet<string>; onToggle: (id: string) => void; disabled?: boolean }) {
  return (
    <ul className="checklist">
      {MUSIC_GENRES.map((genre) => (
        <li key={genre.id}>
          <label className="checklist__row">
            <input type="checkbox" checked={chosen.has(genre.id)} disabled={disabled} onChange={() => onToggle(genre.id)} />
            <span className="checklist__text">
              <strong>{t(genre.label)}</strong>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
