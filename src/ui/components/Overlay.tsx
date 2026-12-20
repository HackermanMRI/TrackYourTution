/**
 * Sheets and dialogs (animation 9 and the grow-from-source dialogs).
 * - Focus moves in, stays in (Tab cycles), Esc closes, and focus returns to the opener.
 * - Dialogs grow out of the element that opened them (FLIP from its rect) and shrink back into it.
 * - Sheets spring up and can be dragged down to dismiss with velocity-based closing. With
 *   scrolling content the drag starts only from the handle/header, so scrolling never closes it.
 * - While open, html[data-overlay=open] makes the glass underneath stop sampling (glass budget).
 */
import { AnimatePresence, m, useAnimate, useDragControls, type PanInfo } from 'motion/react';
import { X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { usePrefs } from '../../lib/prefs';
import { fade, smooth } from '../motion/presets';

let openCount = 0;
function useOverlayFlag(open: boolean) {
  useEffect(() => {
    if (!open) return;
    openCount++;
    document.documentElement.dataset.overlay = 'open';
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      openCount--;
      if (openCount <= 0) {
        openCount = 0;
        delete document.documentElement.dataset.overlay;
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [open]);
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function useFocusTrap(ref: RefObject<HTMLElement | null>, onClose: () => void, initialFocus?: RefObject<HTMLElement | null>) {
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = initialFocus?.current ?? node?.querySelector<HTMLElement>('[data-autofocus]') ?? node?.querySelector<HTMLElement>(FOCUSABLE);
    requestAnimationFrame(() => first?.focus({ preventScroll: true }));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const firstEl = items[0]!;
      const lastEl = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
    // runs once per open: re-running would move focus while you type
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

interface BaseProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Element the dialog grows out of and shrinks back into. */
  origin?: RefObject<HTMLElement | null>;
  initialFocus?: RefObject<HTMLElement | null>;
  /** Sheet: drag only from the header (content scrolls). */
  scrollable?: boolean;
  /** Extra classes for the panel. */
  className?: string;
}

// ───────────────────────── Dialog ─────────────────────────

function DialogPanel({ onClose, title, children, footer, origin, initialFocus, className = '' }: Omit<BaseProps, 'open'>) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const { motionReduced } = usePrefs();
  const titleId = useId();
  // measured once when the dialog mounts (it grows out of the button that opened it)
  const [originBox] = useState<DOMRect | null>(() => origin?.current?.getBoundingClientRect() ?? null);
  const drag = useDragControls();
  useFocusTrap(panelRef, onClose, initialFocus);

  // FLIP: start at the opener's rect, spring to the centred dialog.
  useLayoutEffect(() => {
    const el = scope.current;
    const from = originBox;
    if (!el) return;
    if (motionReduced || !from) {
      void animate(el, { opacity: [0, 1], scale: [0.96, 1] }, motionReduced ? fade : smooth);
      return;
    }
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    void animate(
      el,
      { x: [dx, 0], y: [dy, 0], scaleX: [from.width / to.width, 1], scaleY: [from.height / to.height, 1], opacity: [0.4, 1], borderRadius: ['40px', '28px'] },
      smooth,
    );
  }, [animate, scope, motionReduced, originBox]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 650) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
      <m.div className="scrim absolute inset-0" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} />
      <m.div
        ref={scope}
        drag="y"
        dragListener={false}
        dragControls={drag}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.7 }}
        onDragEnd={onDragEnd}
        exit={
          motionReduced || !originBox
            ? { opacity: 0, scale: 0.97, transition: fade }
            : { opacity: 0, scale: 0.6, y: 40, transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }
        }
        className={`glass relative flex max-h-[calc(100dvh-32px)] w-full max-w-[420px] flex-col overflow-hidden ${className}`}
        style={{ borderRadius: 28 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div ref={panelRef} className="flex min-h-0 flex-1 flex-col">
          <div className="flex touch-none items-center gap-2 px-5 pb-2 pt-4" onPointerDown={(e) => drag.start(e)}>
            <h2 id={titleId} className="flex-1 text-h2">
              {title}
            </h2>
            <button type="button" className="icon-btn -mr-2" aria-label="Close" onClick={onClose}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4" onFocus={keepFieldVisible}>{children}</div>
          {footer && <div className="px-5 pb-5 pt-1">{footer}</div>}
        </div>
      </m.div>
    </div>
  );
}

export function Dialog(props: BaseProps) {
  useOverlayFlag(props.open);
  return createPortal(<AnimatePresence>{props.open && <DialogPanel key="dialog" {...props} />}</AnimatePresence>, document.body);
}

// ───────────────────────── Bottom sheet ─────────────────────────

function SheetPanel({ onClose, title, children, footer, initialFocus, scrollable, className = '' }: Omit<BaseProps, 'open'>) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { motionReduced } = usePrefs();
  const titleId = useId();
  const drag = useDragControls();
  useFocusTrap(panelRef, onClose, initialFocus);
  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 120 || info.velocity.y > 600) onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="presentation">
      <m.div className="scrim absolute inset-0" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} />
      <m.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`glass relative flex max-h-[88dvh] w-full max-w-[var(--content-max)] flex-col ${className}`}
        style={{ borderRadius: '28px 28px 0 0', paddingBottom: 'var(--safe-bottom)' }}
        initial={motionReduced ? { opacity: 0 } : { y: '100%' }}
        animate={motionReduced ? { opacity: 1 } : { y: 0 }}
        exit={motionReduced ? { opacity: 0 } : { y: '100%' }}
        transition={motionReduced ? fade : smooth}
        drag="y"
        dragListener={!scrollable}
        dragControls={drag}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.8 }}
        onDragEnd={onDragEnd}
      >
        <div className="touch-none px-5 pt-2" onPointerDown={(e) => drag.start(e)}>
          <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-white/25" aria-hidden="true" />
          <div className="flex items-center gap-2 pb-2">
            <h2 id={titleId} className="flex-1 text-h2">
              {title}
            </h2>
            <button type="button" className="icon-btn -mr-2" aria-label="Close" onClick={onClose}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4" onFocus={keepFieldVisible}>{children}</div>
        {footer && <div className="px-5 pb-5 pt-1">{footer}</div>}
      </m.div>
    </div>
  );
}

export function Sheet(props: BaseProps) {
  useOverlayFlag(props.open);
  return createPortal(<AnimatePresence>{props.open && <SheetPanel key="sheet" {...props} />}</AnimatePresence>, document.body);
}

/** On phones the keyboard covers the lower part of a sheet: once it has opened, bring the focused field into view. */
function keepFieldVisible(e: React.FocusEvent<HTMLDivElement>) {
  const t = e.target;
  if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) || !matchMedia('(pointer: coarse)').matches) return;
  setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
}
