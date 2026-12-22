/**
 * Fotos do feed, das capas e dos álbuns aparecem com um fade quando chegam, em vez de pipocar. O CSS (motion.css)
 * deixa essas imagens transparentes até ganharem `is-loaded`; aqui cada uma ganha a classe quando carrega, quando
 * falha (para não sumir) ou na hora, se já veio do cache.
 */
export const FADE_IMAGES = '.pcarousel__slide > img, .evcover > img, img.albumgrid__img, img.placerow__cover, img.vhero__bg';

function arm(img: HTMLImageElement): void {
  if (img.classList.contains('is-loaded')) return;
  const done = () => img.classList.add('is-loaded');
  if (img.complete) {
    done();
    return;
  }
  img.addEventListener('load', done, { once: true });
  img.addEventListener('error', done, { once: true });
}

function scan(root: ParentNode): void {
  if (root instanceof HTMLImageElement) {
    if (root.matches(FADE_IMAGES)) arm(root);
    return;
  }
  root.querySelectorAll?.<HTMLImageElement>(FADE_IMAGES).forEach(arm);
}

export function installImageFade(): void {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
  document.documentElement.classList.add('imgfade');
  scan(document);
  const watch = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes' && change.target instanceof HTMLImageElement) {
        // src trocou: espera a foto nova (o mesmo elemento pode ser reaproveitado).
        change.target.classList.remove('is-loaded');
        if (change.target.matches(FADE_IMAGES)) arm(change.target);
        continue;
      }
      change.addedNodes.forEach((node) => {
        if (node instanceof Element) scan(node);
      });
    }
  });
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
}
