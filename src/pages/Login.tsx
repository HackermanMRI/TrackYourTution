/**
 * Login (UI_PLAN §5.1, animation 14): a glass card floats in on the aurora; a wrong password shakes
 * the field; after 5 failures Unlock is disabled with a live countdown; on success the card
 * dissolves into the aurora as the dashboard fades in.
 * A hidden username field lets iPhone Keychain and Android password managers save and fill it.
 */
import { m, useAnimate } from 'motion/react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, post } from '../lib/api';
import { usePrefs } from '../lib/prefs';
import { fade, smooth } from '../ui/motion/presets';

export function Login({ message, onSuccess }: { message?: string | null; onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [fieldScope, animateField] = useAnimate<HTMLDivElement>();
  const input = useRef<HTMLInputElement>(null);
  const { motionReduced } = usePrefs();

  useEffect(() => {
    if (!lockedUntil) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= lockedUntil) {
        setLockedUntil(null);
        setError(null);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [lockedUntil]);

  const secondsLeft = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - now) / 1000)) : 0;
  const lockText = secondsLeft > 60 ? `${Math.ceil(secondsLeft / 60)} min` : `${secondsLeft} s`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || lockedUntil || !password) return;
    setBusy(true);
    setError(null);
    try {
      await post('/auth/login', { password });
      setLeaving(true);
      setTimeout(onSuccess, motionReduced ? 120 : 480);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 429) {
        const retry = Number(err.body?.retryAfter ?? 900);
        setLockedUntil(Date.now() + retry * 1000);
        setNow(Date.now());
        setError('Too many tries');
      } else if (err instanceof ApiError && err.status === 401) {
        const left = Number(err.body?.attemptsLeft ?? 0);
        setError(left > 0 && left <= 2 ? `Wrong password · ${left} ${left === 1 ? 'try' : 'tries'} left` : 'Wrong password');
        setPassword('');
        if (!motionReduced && fieldScope.current) {
          void animateField(fieldScope.current, { x: [0, -12, 10, -8, 6, -3, 0] }, { duration: 0.45 });
        }
        input.current?.focus();
      } else {
        setError(err instanceof ApiError && err.status === 0 ? 'You seem to be offline' : 'Something went wrong. Try again.');
      }
    }
  }

  return (
    <main className="relative z-10 flex min-h-[100dvh] items-center justify-center px-5">
      <m.div
        className="glass w-full max-w-[360px] p-6"
        style={{ borderRadius: 28 }}
        initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 30, scale: 0.96 }}
        animate={
          leaving
            ? motionReduced
              ? { opacity: 0 }
              : { opacity: 0, scale: 1.08, filter: 'blur(14px)', y: -10 }
            : { opacity: 1, y: 0, scale: 1 }
        }
        transition={leaving ? { duration: motionReduced ? 0.12 : 0.45, ease: [0.4, 0, 0.6, 1] } : motionReduced ? fade : smooth}
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div
            className="mb-3 grid h-14 w-14 place-items-center rounded-2xl"
            style={{ background: 'var(--gradient-primary)', boxShadow: '0 10px 30px -10px rgb(124 92 255 / .8), inset 0 1px 0 rgb(255 255 255 / .5)' }}
          >
            <span className="font-display text-2xl font-bold text-on-accent" aria-hidden="true">
              ৳
            </span>
          </div>
          <h1 className="font-display text-h1 font-bold">TrackYourTution</h1>
          {message ? (
            <p className="mt-1.5 text-sm text-due" role="status">
              {message}
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-lo">Unlock to see your tuitions</p>
          )}
        </div>
        <form onSubmit={submit} noValidate>
          {/* lets password managers pair the password with an account */}
          <input type="text" name="username" autoComplete="username" value="owner" readOnly hidden aria-hidden="true" tabIndex={-1} />
          <label htmlFor="password" className="field-label">
            Password
          </label>
          <div ref={fieldScope} className="relative">
            <Lock size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lo" aria-hidden="true" />
            <input
              ref={input}
              id="password"
              name="password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              autoFocus
              className="input pl-10 pr-12"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? 'login-error' : undefined}
              disabled={!!lockedUntil}
            />
            <button
              type="button"
              className="icon-btn absolute right-0.5 top-1/2 -translate-y-1/2"
              aria-label={show ? 'Hide password' : 'Show password'}
              onClick={() => setShow((s) => !s)}
            >
              {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          <p id="login-error" className="field-error min-h-[1.25rem]" role="alert">
            {lockedUntil ? `Too many tries. Try again in ${lockText}` : error}
          </p>
          <button type="submit" className="btn btn-primary btn-block shine mt-3" disabled={busy || !!lockedUntil || !password}>
            {busy ? 'Unlocking…' : 'Unlock'}
          </button>
        </form>
      </m.div>
    </main>
  );
}
