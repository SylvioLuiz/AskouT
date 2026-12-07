/** Aviso rápido no pé da tela, fora da árvore do React: continua visível mesmo que a tela que o chamou feche. */
export function showToast(text: string, ms = 800): void {
  if (typeof document === 'undefined' || text === '') return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = text;
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), ms);
}

/** Aviso de sucesso fora da árvore do React, no mesmo visual do `<Notice tone="ok">` (pílula escura com check). */
export function showSuccessToast(text: string, ms = 3500): void {
  if (typeof document === 'undefined' || text === '') return;
  const el = document.createElement('div');
  el.className = 'toast toast--ok';
  el.setAttribute('role', 'status');
  const check = document.createElement('span');
  check.className = 'toast__check';
  check.setAttribute('aria-hidden', 'true');
  check.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L19 8"/></svg>';
  const label = document.createElement('span');
  label.className = 'toast__text';
  label.textContent = text;
  el.append(check, label);
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), ms);
}
