/** Isolate the covered business canvas without replacing any official host input. */
export function installModalBoundary(dialog: HTMLElement, background: HTMLElement, onEscape: () => void, returnFocus: HTMLElement | null): () => void {
  const document = dialog.ownerDocument, wasInert = background.inert, previousAria = background.getAttribute('aria-hidden');
  const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]'))
    .filter(control => control.tabIndex >= 0 && !control.matches(':disabled') && control.getClientRects().length > 0 && !control.closest('[hidden],[inert]'));
  const focusFirst = () => {
    const items = controls(), input = items.find(item => item.matches('[data-modal-autofocus],input:not([type=checkbox]),textarea'));
    (input ?? items[0] ?? dialog).focus({ preventScroll: true });
  };
  background.inert = true; background.setAttribute('aria-hidden', 'true');
  const containFocus = (event: FocusEvent) => { if (!dialog.contains(event.target as Node)) { event.stopPropagation(); focusFirst(); } };
  const keyboard = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); onEscape(); return; }
    if (event.key !== 'Tab') return;
    event.stopPropagation();
    const items = controls(), first = items[0], last = items[items.length - 1];
    if (!first) { event.preventDefault(); dialog.focus(); return; }
    if (!dialog.contains(document.activeElement) || document.activeElement === dialog) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  document.addEventListener('focusin', containFocus, true); document.addEventListener('keydown', keyboard, true); focusFirst();
  return () => {
    document.removeEventListener('focusin', containFocus, true); document.removeEventListener('keydown', keyboard, true);
    background.inert = wasInert;
    if (previousAria === null) background.removeAttribute('aria-hidden'); else background.setAttribute('aria-hidden', previousAria);
    if (returnFocus?.isConnected && !returnFocus.closest('[inert]')) returnFocus.focus({ preventScroll: true });
  };
}
