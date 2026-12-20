/**
 * Animation 1: three blurred blobs drifting on CSS loops (compositor only). The mood tint follows
 * the dashboard (more mint once last month is all paid, faint red when something is overdue).
 * Paused while the tab is hidden; the director pauses it during heavy sequences.
 */
import { useEffect } from 'react';

export function AuroraBackground() {
  useEffect(() => {
    const onVis = () => {
      document.documentElement.dataset.ambient = document.hidden ? 'paused' : 'running';
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  return (
    <div className="aurora" aria-hidden="true">
      <div className="aurora-blob b1" />
      <div className="aurora-blob b2" />
      <div className="aurora-blob b3" />
    </div>
  );
}

export function setMood(mood: 'calm' | 'paid' | 'overdue') {
  document.documentElement.dataset.mood = mood;
}
