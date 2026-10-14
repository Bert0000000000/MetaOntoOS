import { useEffect, type RefObject } from 'react';

/** One observer and delegated pointer listeners serve the whole marketing page. */
export function useWebsiteMotion(page: RefObject<HTMLDivElement>, animated: boolean) {
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const reveals = root.querySelectorAll('[data-reveal]');
    const sections = root.querySelectorAll('[data-motion-section]');
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target.hasAttribute('data-motion-section')) {
          entry.target.classList.toggle('motion-in-view', entry.isIntersecting);
        }
        if (entry.isIntersecting) entry.target.classList.add('is-visible');
      }
    }, { threshold: .08 });
    reveals.forEach(element => {
      if (!animated) element.classList.add('is-visible');
      observer.observe(element);
    });
    sections.forEach(element => observer.observe(element));

    let scrollFrame = 0;
    const updateScroll = () => {
      scrollFrame = 0;
      const range = document.documentElement.scrollHeight - innerHeight;
      root.style.setProperty('--scroll-progress', String(range > 0 ? Math.min(1, Math.max(0, scrollY / range)) : 0));
      root.style.setProperty('--hero-shift', `${animated ? Math.min(scrollY * .07, 65) : 0}px`);
    };
    const queueScroll = () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScroll); };
    const visibility = () => { root.dataset.pageVisible = String(!document.hidden); };
    const resize = new ResizeObserver(queueScroll);
    resize.observe(root);
    window.addEventListener('scroll', queueScroll, { passive: true });
    window.addEventListener('resize', queueScroll, { passive: true });
    document.addEventListener('visibilitychange', visibility);
    visibility(); updateScroll();

    let pointerFrame = 0, card: HTMLElement | null = null, pointerX = 0, pointerY = 0;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    function resetCard() {
      if (!card) return;
      delete card.dataset.pointerActive;
      card.style.removeProperty('--tilt-x'); card.style.removeProperty('--tilt-y');
      card = null;
    }
    const updatePointer = () => {
      pointerFrame = 0;
      if (!card) return;
      const box = card.getBoundingClientRect();
      const x = pointerX - box.left, y = pointerY - box.top;
      card.style.setProperty('--pointer-x', `${x}px`);
      card.style.setProperty('--pointer-y', `${y}px`);
      card.style.setProperty('--tilt-x', `${(0.5 - y / box.height) * 3}deg`);
      card.style.setProperty('--tilt-y', `${(x / box.width - 0.5) * 3}deg`);
      card.dataset.pointerActive = 'true';
    };
    const move = (event: PointerEvent) => {
      if (!animated || !finePointer.matches || event.pointerType === 'touch') return;
      const next = (event.target as Element).closest<HTMLElement>('[data-spotlight]');
      if (next !== card) { resetCard(); card = next; }
      pointerX = event.clientX; pointerY = event.clientY;
      if (card && !pointerFrame) pointerFrame = requestAnimationFrame(updatePointer);
    };
    const leave = (event: PointerEvent) => {
      if (card && (!(event.relatedTarget instanceof Node) || !card.contains(event.relatedTarget))) resetCard();
    };
    root.addEventListener('pointermove', move, { passive: true });
    root.addEventListener('pointerout', leave);
    return () => {
      observer.disconnect(); resize.disconnect();
      cancelAnimationFrame(scrollFrame); cancelAnimationFrame(pointerFrame); resetCard();
      window.removeEventListener('scroll', queueScroll); window.removeEventListener('resize', queueScroll);
      document.removeEventListener('visibilitychange', visibility);
      root.removeEventListener('pointermove', move); root.removeEventListener('pointerout', leave);
    };
  }, [page, animated]);
}
