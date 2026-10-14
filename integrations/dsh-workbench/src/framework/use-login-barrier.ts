import { useEffect, type RefObject } from 'react';

/** Browser modal ownership avoids competing with resident dsh portal dialogs. */
export function useLoginBarrier(rootRef: RefObject<HTMLDialogElement>, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const root = rootRef.current;
    if (!root) return;
    if (!root.open) root.showModal();
    const focusInside = () => {
      if (root.contains(document.activeElement)) return;
      const candidate = root.querySelector<HTMLElement>('input:not([disabled]), button:not([disabled]), [tabindex="0"]');
      (candidate || root).focus();
    };
    focusInside();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
      const targets = Array.from(root.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled]), [tabindex="0"]'));
      event.preventDefault();
      const index = targets.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (index <= 0 ? targets.length - 1 : index - 1) : (index + 1) % targets.length;
      (targets[next] || root).focus();
    };
    document.addEventListener('focusin', focusInside);
    document.addEventListener('keydown', keyboard, true);
    return () => {
      document.removeEventListener('focusin', focusInside);
      document.removeEventListener('keydown', keyboard, true);
      if (root.open) root.close();
    };
  }, [active, rootRef]);
}
