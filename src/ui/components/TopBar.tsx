/**
 * Slim glass top bar: title, an optional trailing slot (month chip / income pill), settings icon.
 * Rendered once by the shell (outside the sliding page, so `position: fixed` never jumps during a
 * page transition). Pages fill it with `useTopBar({...})`; the newest page wins.
 * A soft scroll-edge fade sits under it, where content scrolls beneath.
 */
import { ChevronLeft, Settings } from 'lucide-react';
import { useId, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import { navigate, useRoute } from '../../lib/router';

export interface TopBarConfig {
  title: string;
  trailing?: ReactNode;
  /** Back target (Settings → previous tab). */
  backTo?: string;
}

const entries: { id: string; config: TopBarConfig }[] = [];
const listeners = new Set<() => void>();
let snapshot: TopBarConfig | null = null;
const emit = () => {
  snapshot = entries[entries.length - 1]?.config ?? null;
  listeners.forEach((l) => l());
};

export function useTopBar(config: TopBarConfig) {
  const id = useId();
  useLayoutEffect(() => {
    const i = entries.findIndex((e) => e.id === id);
    if (i >= 0) entries[i]!.config = config;
    else entries.push({ id, config });
    emit();
  });
  useLayoutEffect(
    () => () => {
      const i = entries.findIndex((e) => e.id === id);
      if (i >= 0) entries.splice(i, 1);
      emit();
    },
    [id],
  );
}

export function TopBarHost() {
  const config = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
  const route = useRoute();
  if (!config) return null;
  return (
    <header className="fixed inset-x-0 top-0 z-40" style={{ paddingTop: 'var(--safe-top)' }}>
      <div className="glass glass-under" style={{ borderRadius: 0, boxShadow: 'inset 0 -1px 0 rgb(255 255 255 / .08)' }}>
        <div className="mx-auto flex items-center gap-1.5 px-3" style={{ height: 'var(--topbar-h)', maxWidth: 'var(--content-max)' }}>
          {config.backTo && (
            <button type="button" className="icon-btn -ml-1" aria-label="Back" onClick={() => navigate(config.backTo!)}>
              <ChevronLeft size={24} aria-hidden="true" />
            </button>
          )}
          <h1 className="min-w-0 flex-1 truncate pl-1 font-display text-h2 font-semibold">{config.title}</h1>
          {config.trailing}
          {route.name !== 'settings' && (
            <button type="button" className="icon-btn" aria-label="Settings" onClick={() => navigate('/settings')}>
              <Settings size={21} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div className="edge-fade-top pointer-events-none mx-auto h-4" style={{ maxWidth: 'var(--content-max)' }} />
    </header>
  );
}
