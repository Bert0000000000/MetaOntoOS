/** Native customizable pickers own Escape before any enclosing dialog. */
export function installNativeSelectBoundary(document: Document): () => void {
  const view = document.defaultView;
  if (!view?.CSS?.supports('appearance', 'base-select')) return () => {};
  const keyboard = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && document.querySelector('select:open')) {
      // Stop dialog capture/bubble handlers, but keep the UA picker close action.
      event.stopImmediatePropagation();
    }
  };
  view.addEventListener('keydown', keyboard, true);
  return () => view.removeEventListener('keydown', keyboard, true);
}
