/**
 * Se as buscas da pessoa podem virar sinal de gosto. Segue a opção "usar meu comportamento nas recomendações" (Privacidade):
 * desligada, o app manda `track=false` e a busca não guarda nada. Começa ligado, como a opção.
 */
let on = true;

export function setTrackSearches(value: boolean): void {
  on = value;
}

export function trackSearches(): boolean {
  return on;
}
