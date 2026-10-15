import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { installModalBoundary } from './modal-boundary';
export function useBusinessModal(dialog: RefObject<HTMLElement>, background: RefObject<HTMLElement>, returnFocus: HTMLElement | null, onEscape: () => void) {
  const escape = useRef(onEscape); escape.current = onEscape;
  useLayoutEffect(() => {
    if (!dialog.current || !background.current) return;
    return installModalBoundary(dialog.current, background.current, () => escape.current(), returnFocus);
  }, [dialog, background, returnFocus]);
}
