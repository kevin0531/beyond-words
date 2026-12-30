import { useCallback } from 'react';

export function useHaptics(enabled: boolean) {
  const tap = useCallback(
    (pattern: number | number[] = 12) => {
      if (!enabled) return;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(pattern);
        } catch {
          // Ignore unsupported browser errors
        }
      }
    },
    [enabled]
  );

  return { tap };
}
