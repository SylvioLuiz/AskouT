/**
 * Notificação da gestão (admin): o link chega com `pn=<id>` (ver markedPushUrl na API). Ao abrir essa tela, o app
 * avisa a API que a pessoa tocou e tira o `pn` da URL (sem mudar a tela nem o histórico).
 */
export const PUSH_OPENED_PARAM = 'pn';

/** Tira o `pn` da URL atual e devolve o id, ou null se não tinha. */
export function takePushOpened(win: Pick<Window, 'location' | 'history'> = window): string | null {
  const params = new URLSearchParams(win.location.search);
  const id = params.get(PUSH_OPENED_PARAM);
  if (id === null) return null;
  params.delete(PUSH_OPENED_PARAM);
  const search = params.toString();
  win.history.replaceState(win.history.state, '', `${win.location.pathname}${search ? `?${search}` : ''}${win.location.hash}`);
  return id.trim() !== '' && id.length <= 64 ? id : null;
}
