/**
 * Desenhos dos ícones dos tipos de evento (traço, 24×24). As chaves são as mesmas que a API aceita
 * (`EVENT_TYPE_ICONS` em apps/api/src/core/event-types.ts). Só dados: o app e o painel de gestão desenham com isto.
 */
import { EVENT_EXTRA_ICON_PATHS } from './event-extra-icons.ts';
import { TASTE_ICON_PATHS } from './taste-icons.ts';

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const from = (map: Readonly<Record<string, readonly string[]>>, key: string): readonly string[] => map[key] ?? [];

export const EVENT_TYPE_ICON_PATHS: Readonly<Record<string, readonly string[]>> = {
  monitor: ['M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M8 20h8', 'M12 16v4'],
  music: ['M9 18V6l10-2v12', circle(6.5, 18, 2.5), circle(16.5, 16, 2.5)],
  film: ['M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z', 'm3 8 3-5h4L7 8', 'm10 8 3-5h4l-3 5'],
  masks: ['M4 5h10v6a5 5 0 0 1-10 0z', 'M7.5 8.5h.01M10.5 8.5h.01', 'M7 12q2 1.6 4 0', 'M16 9h4v5a4 4 0 0 1-6.5 3'],
  image: ['M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', circle(9, 10, 1.6), 'm21 16-5-5-8 9'],
  food: ['M5 3v5a2 2 0 0 0 4 0V3', 'M7 3v18', 'M17 3c-2 2-3 5-3 8h3', 'M17 3v18'],
  moon: ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'],
  // Lança-confete: o ícone da Festa.
  party: ['M3.5 20.5l5-12.5 7.5 7.5z', 'M7 12.5l4.5 4.5', 'M14 4.5c.5 1.5 0 3-1.5 3.5', 'M19.5 10c-1.5-.5-3 0-3.5 1.5', 'M17.5 3v3M16 4.5h3', 'M20 7h.01', 'M11 3h.01'],
  balloon: ['M12 3a5.5 5.5 0 0 0-5.5 5.5c0 3.5 3 6.5 5.5 7 2.5-.5 5.5-3.5 5.5-7A5.5 5.5 0 0 0 12 3z', 'M11 15.5l1 1.5 1-1.5', 'M12 17c0 2-2 2-2 4'],
  cake: ['M4 21h16', 'M5 21v-7a1.5 1.5 0 0 1 1.5-1.5h11A1.5 1.5 0 0 1 19 14v7', 'M5 16.5c1.2 0 1.2 1 2.3 1s1.2-1 2.3-1 1.2 1 2.4 1 1.2-1 2.3-1 1.2 1 2.4 1 1.1-1 2.3-1', 'M12 12.5V9', 'M12 6.5c-.8-.8-.8-1.8 0-3 .8 1.2.8 2.2 0 3z'],
  drink: from(TASTE_ICON_PATHS, 'drink'),
  mic: from(TASTE_ICON_PATHS, 'mic'),
  tree: ['M12 3 7 10h3l-4 6h12l-4-6h3z', 'M12 16v5'],
  trophy: ['M8 4h8v5a4 4 0 0 1-8 0z', 'M8 6H5a3 3 0 0 0 3 4', 'M16 6h3a3 3 0 0 1-3 4', 'M12 13v4', 'M8 21h8M9 17h6v4H9z'],
  heart: from(TASTE_ICON_PATHS, 'heart'),
  book: from(TASTE_ICON_PATHS, 'book'),
  palette: from(TASTE_ICON_PATHS, 'palette'),
  gamepad: from(TASTE_ICON_PATHS, 'gamepad'),
  users: from(TASTE_ICON_PATHS, 'users'),
  briefcase: ['M4 8h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z', 'M9 8V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V8', 'M3 13h18'],
  sun: from(EVENT_EXTRA_ICON_PATHS, 'sun'),
  pin: from(EVENT_EXTRA_ICON_PATHS, 'pin'),
  star: ['m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5l-5.4 3 1.2-6-4.5-4.2 6.1-.7z'],
};

/** Nome de cada ícone para quem escolhe na gestão. */
export const EVENT_TYPE_ICON_LABELS: Readonly<Record<string, string>> = {
  monitor: 'Tela (digital)', music: 'Música', film: 'Cinema', masks: 'Máscaras (teatro)', image: 'Quadro (exposição)', food: 'Talheres',
  moon: 'Lua (noite)', party: 'Confete (festa)', balloon: 'Balão', cake: 'Bolo', drink: 'Drink', mic: 'Microfone', tree: 'Árvore',
  trophy: 'Troféu', heart: 'Coração', book: 'Livro', palette: 'Arte', gamepad: 'Jogos', users: 'Turma', briefcase: 'Trabalho',
  sun: 'Sol', pin: 'Local', star: 'Estrela',
};

/** Ícone desconhecido (a gestão pode ganhar ícones novos antes do app atualizar) cai no de estrela. */
export function eventTypeIconPaths(icon: string | undefined): readonly string[] {
  return (icon ? EVENT_TYPE_ICON_PATHS[icon] : undefined) ?? (EVENT_TYPE_ICON_PATHS['star'] as readonly string[]);
}
