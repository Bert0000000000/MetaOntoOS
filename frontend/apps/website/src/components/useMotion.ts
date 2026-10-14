import { useEffect, useState } from 'react';

type MotionPreference = 'auto' | 'on' | 'off';
const storageKey = 'metaontoos.visual-motion.v1';

export function useMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [preference, setPreference] = useState<MotionPreference>(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved === 'on' || saved === 'off') return saved;
    } catch { /* A blocked preference store must not prevent playback. */ }
    return 'auto';
  });
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.motionPreference = preference;
    try { window.localStorage.setItem(storageKey, preference); } catch { /* Keep the choice in memory. */ }
    return () => {
      if (document.documentElement.dataset.motionPreference === preference) delete document.documentElement.dataset.motionPreference;
    };
  }, [preference]);
  const animated = preference === 'on' || (preference === 'auto' && !reduced);
  return {
    animated, reduced, preference,
    toggle: () => setPreference(current => current === 'on' || (current === 'auto' && !reduced) ? 'off' : 'on'),
    followSystem: () => setPreference('auto'),
  };
}
