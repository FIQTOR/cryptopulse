import { useEffect, useRef, useState } from 'react';

export type FlashDirection = 'up' | 'down' | null;

/**
 * Tracks tick-to-tick direction of a price so the UI can flash green/red.
 * `key` changes on every move, letting the caller remount the element and
 * restart the CSS animation even when the direction repeats.
 */
export function usePriceFlash(
  value: number | null | undefined,
  ms = 900,
): { dir: FlashDirection; key: number } {
  const prev = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [flash, setFlash] = useState<{ dir: FlashDirection; key: number }>({ dir: null, key: 0 });

  useEffect(() => {
    if (value == null || !Number.isFinite(value)) return;
    const previous = prev.current;
    prev.current = value;
    if (previous === null || value === previous) return;

    setFlash((f) => ({ dir: value > previous ? 'up' : 'down', key: f.key + 1 }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => setFlash((f) => ({ dir: null, key: f.key })),
      ms,
    );
  }, [value, ms]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return flash;
}
