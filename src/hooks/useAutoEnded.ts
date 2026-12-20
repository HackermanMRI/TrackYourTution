/**
 * Auto-ended students (no Continue/End within 5 days): the read that ran the sweep reports them
 * once. Each gets a toast "Rafi auto-ended (no update for 5 days) · Bring back"; Bring back opens
 * the Old dialog with them pre-selected.
 */
import { useEffect } from 'react';
import type { AutoEnded } from '../../shared/api-types';
import { navigate } from '../lib/router';
import { toast } from '../ui/components/Toast';

const seen = new Set<number>();

export function useAutoEnded(list: AutoEnded[] | undefined) {
  useEffect(() => {
    if (!list?.length) return;
    const fresh = list.filter((a) => !seen.has(a.tuition_id));
    if (!fresh.length) return;
    fresh.forEach((a) => seen.add(a.tuition_id));
    const first = fresh[0]!;
    toast({
      message:
        fresh.length === 1
          ? `${first.name} auto-ended (no update for 5 days)`
          : `${fresh.map((a) => a.name).join(', ')} auto-ended (no update for 5 days)`,
      action: { label: 'Bring back', onClick: () => navigate(`/students?bringBack=${first.student_id}`) },
      duration: 8000,
    });
  }, [list]);
}
