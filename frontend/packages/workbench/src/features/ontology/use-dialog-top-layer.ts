import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';

type ModalDialog = HTMLElement & { open?: boolean; showModal?: () => void; close?: () => void };

/**
 * Put a fullscreen workbench dialog in the browser top layer.
 *
 * The host chat composer lives in a shell overlay above the workbench. A fixed overlay inside the
 * workbench stacking context can be covered even with a very large z-index, so pointer input lands
 * on the composer instead of the dialog. Native modal dialogs are painted above every stacking
 * context and restore focus when closed. Node render tests have no DOM, where this is a no-op.
 */
export function useDialogTopLayer(dialog: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const node = dialog.current as ModalDialog | null;
    if (!node || typeof node.showModal !== 'function' || node.open) return;
    node.showModal();
    return () => { if (node.open) node.close?.(); };
  }, [dialog]);
}
