import { useCallback, useEffect, useState } from 'react';
import type { PlacementResult } from '../../types/vocab';
import {
  loadPlacementResult,
  savePlacementResult,
  subscribePlacementResultChanged,
} from '../../lib/storage/db';

export function usePlacementResult(enabled = true) {
  const [result, setResult] = useState<PlacementResult | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    loadPlacementResult().then((saved) => {
      if (mounted) {
        setResult(saved);
        setLoaded(true);
      }
    });
    const unsubscribe = subscribePlacementResultChanged((next) => {
      if (mounted) {
        setResult(next);
      }
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [enabled]);

  const saveResult = useCallback(async (next: PlacementResult) => {
    const saved = await savePlacementResult(next, { notifySync: true });
    setResult(saved);
    return saved;
  }, []);

  return {
    result,
    loaded,
    saveResult,
  };
}
