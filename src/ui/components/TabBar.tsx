/**
 * Floating liquid-glass tab bar (animation 2). The active tab's glass "droplet" morphs between icons
 * via a shared layoutId and stretches slightly on the way, like liquid being pulled.
 * Badges: Students = students waiting for Continue/End; Salary = overdue students.
 */
import { m } from 'motion/react';
import { House, Infinity as InfinityIcon, Users, Wallet } from 'lucide-react';
import { navigate, TABS, useRoute } from '../../lib/router';
import { usePrefs } from '../../lib/prefs';
import { smooth, fade } from '../motion/presets';

const ICONS = { home: House, students: Users, salary: Wallet, lifetime: InfinityIcon } as const;

export function TabBar({ badges }: { badges: { students: number; salary: number } }) {
  const route = useRoute();
  const { motionReduced } = usePrefs();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 z-40 mx-auto flex justify-center px-4"
      style={{ bottom: 'calc(var(--safe-bottom) + 10px)', maxWidth: 'var(--content-max)' }}
    >
      <div className="glass glass-refract glass-under flex w-full items-stretch justify-between rounded-full p-1.5" style={{ height: 'var(--tabbar-h)' }}>
        {TABS.map((tab) => {
          const Icon = ICONS[tab.name];
          const active = route.name === tab.name;
          const badge = tab.name === 'students' ? badges.students : tab.name === 'salary' ? badges.salary : 0;
          return (
            <button
              key={tab.name}
              type="button"
              onClick={() => navigate(tab.path)}
              aria-current={active ? 'page' : undefined}
              aria-label={badge ? `${tab.label}, ${badge} need attention` : tab.label}
              className="relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full"
              style={{ minWidth: 44 }}
            >
              {/* the droplet mounts in the new tab: it morphs over (layoutId) and its stretch settles */}
              {active && (
                <m.span
                  layoutId="tab-droplet"
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: 'linear-gradient(180deg, rgb(124 92 255 / .38), rgb(34 211 238 / .22))',
                    boxShadow: 'inset 0 1px 0 rgb(255 255 255 / .35), inset 0 0 0 1px rgb(255 255 255 / .16), 0 6px 18px -6px rgb(124 92 255 / .6)',
                  }}
                  initial={motionReduced ? false : { scaleX: 1.18, scaleY: 0.88 }}
                  animate={{ scaleX: 1, scaleY: 1 }}
                  transition={motionReduced ? fade : { layout: smooth, scaleX: { type: 'spring', stiffness: 380, damping: 16 }, scaleY: { type: 'spring', stiffness: 380, damping: 16 } }}
                />
              )}
              <span className={`relative order-2 text-[11px] font-semibold ${active ? 'text-hi' : 'text-lo'}`}>{tab.label}</span>
              {/* the label comes first in the DOM, then a space, then the badge, so the visible "Salary 2"
                  reads as part of the name "Salary, 2 need attention" (WCAG 2.5.3 label in name) */}{' '}
              <span className="relative order-1">
                <Icon size={22} strokeWidth={active ? 2.4 : 2} className={active ? 'text-hi' : 'text-lo'} aria-hidden="true" />
                {badge > 0 && (
                  <span className={`badge absolute -right-2.5 -top-1.5 ${tab.name === 'students' ? 'badge-violet' : ''}`}>
                    {badge}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
