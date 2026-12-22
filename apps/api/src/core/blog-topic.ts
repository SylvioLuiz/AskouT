/**
 * O assunto do blog é evento: show, festa, festival, balada, carnaval, teatro, coisa para fazer com os amigos.
 * Os feeds misturam assuntos (disco novo, série, celular), então a coleta passa cada notícia por este filtro.
 */

const EVENT = [
  'shows?', 'festiva(?:l|is)', 'festas?', 'festao', 'turnes?', 'ingressos?', 'line-?ups?', 'eventos?', 'baladas?', 'raves?',
  'carnaval', 'carnavalesc[oa]s?', 'blocos? de (?:rua|carnaval)', 'trios? eletricos?', 'micaretas?', 'reveillon', 'virada cultural',
  'sao joao', 'arraia(?:l|s)?', 'quermesses?', 'rodeios?', 'vida noturna', 'casas? noturnas?', 'rodas? de samba', 'pagodes?',
  'concertos?', 'teatros?', 'espetaculos?', 'stand-?up', 'exposic(?:ao|oes)', '(?<!-)feiras?',
  'lollapalooza', 'rock in rio', 'the town', 'tomorrowland', 'primavera sound', 'c6 fest', 'todo mundo no rio',
];

/** Assunto de tecnologia no título tira a notícia, mesmo que fale em "evento" (lançamento de celular, feira de software). */
const TECH = [
  'tecnologias?', 'inteligencia artificial', 'chatgpt', 'openai', 'gemini', 'iphones?', 'ipads?', 'android', 'ios', 'smartphones?', 'celular(?:es)?',
  'notebooks?', 'softwares?', 'hardware', 'chips?', 'processador(?:es)?', 'aplicativos?', 'apps?', 'startups?', 'big techs?', 'whatsapp', 'windows', 'videogames?', 'consoles?',
];

/** "Show" que é programa de TV, não evento. */
const NOT_SHOW = /\b(?:reality|talk|game)[ -]shows?\b/g;

const eventRe = new RegExp(`\\b(?:${EVENT.join('|')})\\b`, 'g');
const techRe = new RegExp(`\\b(?:${TECH.join('|')})\\b`);

/** Minúsculas e sem acento, para a busca achar "inteligencia" em "Inteligência". */
export function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function eventWords(value: string): Set<string> {
  return new Set(fold(value).replace(NOT_SHOW, ' ').match(eventRe) ?? []);
}

/** Vale para o blog? O título fala de evento, ou o resumo fala com pelo menos duas palavras diferentes. */
export function isEventNews(item: { title: string; summary: string }): boolean {
  if (techRe.test(fold(item.title))) return false;
  return eventWords(item.title).size > 0 || eventWords(item.summary).size >= 2;
}
