import '@fontsource/sora/latin-600.css';
import '@fontsource/sora/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import './styles/index.css';
import { domMax, LazyMotion, MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyToDocument, usePrefs } from './lib/prefs';
import { applyTierToDocument } from './ui/motion/director';
import { toast } from './ui/components/Toast';

applyToDocument();
applyTierToDocument();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => void registerServiceWorker());
}

/**
 * A new deploy installs a new worker in the background. It waits (so nothing changes under the
 * user mid-tap) until they choose Reload in the toast; then it takes over and the page reloads once.
 */
async function registerServiceWorker() {
  try {
    // A first install also fires controllerchange (clients.claim): only reload when a new version
    // replaces one that was already running, never on the first visit (it could wipe a typed password).
    const hadController = !!navigator.serviceWorker.controller;
    const reg = await navigator.serviceWorker.register('/sw.js');
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !hadController) return;
      reloading = true;
      location.reload();
    });
    const offer = (worker: ServiceWorker) =>
      toast({
        message: 'A new version is ready',
        action: { label: 'Reload', onClick: () => worker.postMessage('skip-waiting') },
        duration: 60_000,
      });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        // "installed" with an existing controller = an update (not the very first install)
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
      });
    });
    // check for a new version whenever the app comes back to the foreground
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update().catch(() => {});
    });
  } catch {
    /* no service worker (private mode, unsupported): the app still works online */
  }
}

/** The in-app Reduce motion switch (Follow system / On / Off) decides, not only the OS setting. */
function MotionRoot() {
  const { motionReduced } = usePrefs();
  return (
    <MotionConfig reducedMotion={motionReduced ? 'always' : 'never'}>
      <App />
    </MotionConfig>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* `m` components + domMax (layout animations, drag) instead of the full `motion` bundle */}
    <LazyMotion features={domMax} strict>
      <MotionRoot />
    </LazyMotion>
  </StrictMode>,
);
