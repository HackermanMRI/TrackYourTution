/**
 * App shell: auth gate, the aurora, one top bar and one tab bar (control layer), and the current
 * page sliding in direction-aware (animation 3, < 300 ms). A 401 anywhere returns to Login with a
 * message; after unlocking you land back on the page you were on.
 */
import { WifiOff } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { lazy, memo, Suspense, useEffect, useState } from 'react';
import { ApiError, get, post, sessionEvents } from './lib/api';
import { useBadges } from './lib/badges';
import { usePrefs } from './lib/prefs';
import { currentPath, navigate, useRoute, type RouteName } from './lib/router';
import { clearCache } from './lib/store';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { AuroraBackground } from './ui/components/AuroraBackground';
import { CardSkeleton, OfflineBanner } from './ui/components/controls';
import { DebugOverlay, debugEnabled } from './ui/components/DebugOverlay';
import { GlassFilters } from './ui/components/GlassFilters';
import { TabBar } from './ui/components/TabBar';
import { ToastHost } from './ui/components/Toast';
import { TopBarHost } from './ui/components/TopBar';
import { calibrate, skip } from './ui/motion/director';
import { preloadEffectsWhenIdle } from './ui/motion/effects';
import { fade, page } from './ui/motion/presets';

// Home ships in the first load; the other tabs load on demand (first-load budget < 200 KB gz).
const Students = lazy(() => import('./pages/Students').then((x) => ({ default: x.Students })));
const Salary = lazy(() => import('./pages/Salary').then((x) => ({ default: x.Salary })));
const Lifetime = lazy(() => import('./pages/Lifetime').then((x) => ({ default: x.Lifetime })));
const Settings = lazy(() => import('./pages/Settings').then((x) => ({ default: x.Settings })));

const PAGES: Record<RouteName, React.ComponentType> = {
  home: Home,
  students: Students,
  salary: Salary,
  lifetime: Lifetime,
  settings: Settings,
};

type Auth = 'checking' | 'offline' | 'out' | 'in';

export function App() {
  const [auth, setAuth] = useState<Auth>('checking');
  const [message, setMessage] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState<string | null>(null);

  useEffect(() => {
    // offline (the shell came from the service worker): don't show a Login that can't succeed;
    // wait for the connection and check again
    const check = () =>
      get('/auth/session')
        .then(() => setAuth('in'))
        .catch((e) => setAuth(e instanceof ApiError && e.status === 0 ? 'offline' : 'out'));
    void check();
    window.addEventListener('online', check);
    return () => window.removeEventListener('online', check);
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setAuth((was) => {
        if (was === 'in') {
          setMessage('Signed out, please unlock again');
          setReturnTo(currentPath());
          clearCache();
        }
        return 'out';
      });
    };
    sessionEvents.addEventListener('session-expired', onExpired);
    return () => sessionEvents.removeEventListener('session-expired', onExpired);
  }, []);

  useEffect(() => {
    if (auth !== 'in') return;
    preloadEffectsWhenIdle();
    calibrate();
  }, [auth]);

  return (
    <>
      <AuroraBackground />
      <GlassFilters />
      {auth === 'checking' && <div className="min-h-[100dvh]" aria-busy="true" />}
      {auth === 'offline' && <OfflineStart />}
      {auth === 'out' && (
        <Login
          message={message}
          onSuccess={() => {
            setMessage(null);
            if (returnTo) navigate(returnTo, { replace: true });
            setReturnTo(null);
            setAuth('in');
          }}
        />
      )}
      {auth === 'in' && <Shell />}
      <ToastHost />
      {debugEnabled() && <DebugOverlay />}
    </>
  );
}

const PageView = memo(function PageView({ name }: { name: RouteName }) {
  const Page = PAGES[name];
  return (
    <Suspense fallback={<PageFallback />}>
      <Page />
    </Suspense>
  );
});

function PageFallback() {
  return (
    <div className="page space-y-4">
      <CardSkeleton rows={2} />
      <CardSkeleton rows={4} />
    </div>
  );
}

function Shell() {
  const route = useRoute();
  const badges = useBadges();
  const { motionReduced } = usePrefs();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.name]);

  // the dashboard fades in as the login card dissolves
  return (
    <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: motionReduced ? 0.15 : 0.4 }} onPointerDownCapture={skipOnTap}>
      <TopBarHost />
      <OfflineBanner />
      <AnimatePresence mode="popLayout" initial={false} custom={route.direction}>
        <m.div
          key={route.name}
          custom={route.direction}
          variants={{
            enter: (d: number) => (motionReduced ? { opacity: 0 } : { opacity: 0, x: d * 48 }),
            center: { opacity: 1, x: 0 },
            exit: (d: number) => (motionReduced ? { opacity: 0 } : { opacity: 0, x: d * -48 }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={motionReduced ? fade : page}
        >
          <PageView name={route.name} />
        </m.div>
      </AnimatePresence>
      {route.name !== 'settings' && <TabBar badges={badges} />}
    </m.div>
  );
}

/**
 * A tap anywhere skips the heavy sequence that's playing to its final state, and the tap still
 * does what you tapped (capture phase, never prevented).
 */
function skipOnTap() {
  skip();
}

export async function logout(everywhere = false) {
  try {
    await post(everywhere ? '/auth/logout-all' : '/auth/logout');
  } finally {
    clearCache();
    window.location.assign('/');
  }
}

/** Opened without a connection: the app shell works, but unlocking needs the server. */
function OfflineStart() {
  return (
    <main className="grid min-h-[100dvh] place-items-center px-6">
      <div className="frost max-w-sm p-6 text-center" role="status">
        <WifiOff size={36} className="mx-auto mb-3 text-lo" aria-hidden="true" />
        <h1 className="font-display text-h2 font-bold">You’re offline</h1>
        <p className="mt-2 text-sm text-lo">Your tuitions will load as soon as you’re back online. This page checks again by itself.</p>
        <button type="button" className="btn btn-ghost btn-block mt-5" onClick={() => location.reload()}>
          Try again
        </button>
      </div>
    </main>
  );
}
