/**
 * Toasts: one at a time; a new one replaces the old, so Undo always undoes the newest change.
 * Undo toasts last 5 s. Errors are red with a Retry. A polite live region announces each toast.
 */
import { AnimatePresence, m } from 'motion/react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { usePrefs } from '../../lib/prefs';
import { fade, snappy } from '../motion/presets';

export interface ToastData {
  id: number;
  message: string;
  tone?: 'info' | 'success' | 'error';
  action?: { label: string; onClick: () => void };
  duration?: number;
}

let current: ToastData | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(t: Omit<ToastData, 'id'>) {
  current = { duration: t.action ? 5000 : 3200, tone: 'info', ...t, id: ++seq };
  emit();
  return current.id;
}
export function dismissToast(id?: number) {
  if (id === undefined || current?.id === id) {
    current = null;
    emit();
  }
}
export const toastError = (message: string, retry?: () => void) =>
  toast({ message, tone: 'error', action: retry ? { label: 'Retry', onClick: retry } : undefined, duration: 6000 });

export function ToastHost() {
  const t = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  const { motionReduced } = usePrefs();
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(() => dismissToast(t.id), t.duration);
    return () => clearTimeout(timer);
  }, [t]);
  const Icon = t?.tone === 'error' ? CircleAlert : t?.tone === 'success' ? CircleCheck : Info;
  return (
    <>
      <div className="sr-only" aria-live="polite" role="status">
        {t?.message}
      </div>
      <div
        className="pointer-events-none fixed inset-x-0 z-[60] mx-auto flex justify-center px-4"
        style={{ bottom: 'calc(var(--safe-bottom) + var(--tabbar-h) + 22px)', maxWidth: 'var(--content-max)' }}
      >
        <AnimatePresence mode="popLayout">
          {t && (
            <m.div
              key={t.id}
              data-toast
              className={`pointer-events-auto flex w-full items-center gap-3 rounded-2xl px-4 py-3 shadow-2xl ${
                t.tone === 'error' ? 'bg-[#3a1424]' : 'bg-[#1d1a3d]'
              }`}
              style={{ boxShadow: `inset 0 0 0 1px ${t.tone === 'error' ? 'rgb(255 122 138 / .5)' : 'rgb(255 255 255 / .14)'}, 0 16px 40px -12px rgb(0 0 0 / .7)` }}
              initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={motionReduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
              transition={motionReduced ? fade : snappy}
            >
              <Icon size={20} aria-hidden="true" className={t.tone === 'error' ? 'text-overdue' : t.tone === 'success' ? 'text-paid' : 'text-cyan'} />
              <p className="min-w-0 flex-1 text-sm font-medium text-hi">{t.message}</p>
              {t.action && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost shrink-0"
                  onClick={() => {
                    t.action!.onClick();
                    dismissToast(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" className="icon-btn -mr-2 shrink-0" aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
                <X size={18} aria-hidden="true" />
              </button>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
