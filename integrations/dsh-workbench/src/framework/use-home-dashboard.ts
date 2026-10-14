import { useCallback, useEffect, useState } from 'react';
import { dashboardStorageKeys, loadDashboardModels, readDashboard } from './dashboard';
import type { DashboardSummary } from './dashboard';

export function useHomeDashboard() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadDashboardModels().then(models => {
      if (!active) return;
      // Accessing localStorage itself can throw when the browser blocks it.
      let next: DashboardSummary;
      try { next = readDashboard(window.localStorage, models); }
      catch { next = readDashboard({ getItem: () => null }, {}); }
      setSummary(next);
      setUpdatedAt(new Date());
      setLoading(false);
    });
    return () => { active = false; };
  }, [revision]);

  useEffect(() => {
    const keys: string[] = Object.values(dashboardStorageKeys);
    const storageChanged = (event: StorageEvent) => { if (event.key === null || keys.includes(event.key)) refresh(); };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('storage', storageChanged);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('storage', storageChanged);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);

  return { summary, loading, updatedAt, refresh };
}
