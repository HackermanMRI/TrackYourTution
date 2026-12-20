/**
 * Dissolve engine (animation 16; Students End and auto-end; overdue month names; login card).
 * A row floats up ~16 px, fades, softens and shrinks to 0.96 while its name breaks into glowing
 * letters that drift up left→right. Letters are split into spans only during the exit and are
 * aria-hidden, so normal rendering stays light and screen readers never read letter by letter.
 * Undo plays it in reverse: the row condenses back out of dust (`condense`).
 */
import { m, useIsPresent, type TargetAndTransition } from 'motion/react';
import { getTier } from './director';

export function dissolveExit(reduced: boolean): TargetAndTransition {
  if (reduced) return { opacity: 0, transition: { duration: 0.15 } };
  return {
    opacity: 0,
    y: -16,
    scale: 0.96,
    filter: 'blur(4px)',
    transition: { duration: 0.45, ease: [0.4, 0, 0.6, 1] },
  };
}

/** Initial state for a row coming back (Undo / Mark unpaid): condenses out of dust. */
export function condense(reduced: boolean) {
  return reduced ? { opacity: 0 } : { opacity: 0, y: -16, scale: 0.96, filter: 'blur(4px)' };
}

/**
 * The name inside a dissolving row. While its row is present it renders plain text; when the row
 * starts exiting (AnimatePresence) or `active` is set, it splits into drifting letters.
 */
export function DissolveText({ text, active, className = '' }: { text: string; active?: boolean; className?: string }) {
  const present = useIsPresent();
  const dissolving = active || !present;
  const tier = getTier();
  if (!dissolving || tier === 'reduced') return <span className={className}>{text}</span>;

  if (tier === 'lite') {
    // Lite: the name dissolves as one word
    return (
      <span className={className}>
        <span className="sr-only">{text}</span>
        <m.span
          aria-hidden="true"
          className="inline-block"
          initial={{ opacity: 1, y: 0, color: 'var(--color-hi)' }}
          animate={{ opacity: 0, y: -14, color: 'var(--color-gold)', filter: 'blur(3px)' }}
          transition={{ duration: 0.45 }}
        >
          {text}
        </m.span>
      </span>
    );
  }

  const letters = [...text];
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex">
        {letters.map((ch, i) => (
          <m.span
            key={i}
            className="inline-block whitespace-pre"
            initial={{ opacity: 1, y: 0, color: 'var(--color-hi)', textShadow: '0 0 0 rgba(255,211,110,0)' }}
            animate={{
              opacity: [1, 1, 0],
              y: [0, -4, -18 - (i % 3) * 4],
              x: [0, 0, ((i * 37) % 9) - 4],
              color: ['var(--color-hi)', 'var(--color-gold)', 'var(--color-gold)'],
              textShadow: ['0 0 0 rgba(255,211,110,0)', '0 0 12px rgba(255,211,110,.9)', '0 0 2px rgba(255,211,110,0)'],
              filter: ['blur(0px)', 'blur(0px)', 'blur(2px)'],
            }}
            transition={{ duration: 0.45, delay: (i / Math.max(1, letters.length)) * 0.22, ease: 'easeOut' }}
          >
            {ch}
          </m.span>
        ))}
      </span>
    </span>
  );
}
