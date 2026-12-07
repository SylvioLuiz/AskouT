import type { AtRule, Container, Plugin, Rule } from 'postcss';

/**
 * Plugin de PostCSS (rodado pelo Vite no build e no dev) que restringe todo `:hover` a quem tem mouse.
 *
 * No celular (o app Capacitor e o navegador mobile) não existe hover de verdade: o toque "gruda" o
 * `:hover` no último elemento tocado até tocar em outro lugar, e botões/itens ficam parecendo
 * selecionados. Aqui, cada seletor com `:hover` vai para dentro de
 * `@media (hover: hover) and (pointer: fine)`; os outros seletores da mesma regra (ex.: `:focus-visible`,
 * `--active`) continuam valendo para todos. Assim ninguém precisa lembrar de envolver hover novo à mão.
 *
 * Regras que já estão dentro de um `@media` que fala de hover/pointer ficam como estão.
 */
export const HOVER_MEDIA = '(hover: hover) and (pointer: fine)';

function insideHoverMedia(rule: Rule): boolean {
  for (let p: Container | undefined = rule.parent as Container | undefined; p; p = p.parent as Container | undefined) {
    if (p.type === 'atrule') {
      const at = p as AtRule;
      if (/keyframes$/i.test(at.name)) return true;
      if (at.name.toLowerCase() === 'media' && /\b(hover|pointer)\b/i.test(at.params)) return true;
    }
  }
  return false;
}

export function hoverOnlyPointer(): Plugin {
  return {
    postcssPlugin: 'askout-hover-only-pointer',
    Once(root, { AtRule }) {
      const targets: Rule[] = [];
      root.walkRules((rule) => {
        if (rule.selector.includes(':hover') && !insideHoverMedia(rule)) targets.push(rule);
      });
      for (const rule of targets) {
        const hover = rule.selectors.filter((s) => s.includes(':hover'));
        const rest = rule.selectors.filter((s) => !s.includes(':hover'));
        const media = new AtRule({ name: 'media', params: HOVER_MEDIA });
        media.append(rule.clone({ selectors: hover }));
        if (rest.length) {
          rule.selectors = rest;
          rule.after(media);
        } else {
          rule.replaceWith(media);
        }
      }
    },
  };
}
hoverOnlyPointer.postcss = true as const;
