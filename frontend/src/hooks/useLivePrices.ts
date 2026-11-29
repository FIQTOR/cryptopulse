import { useEffect, useMemo, useState } from 'react';
import { liveSocketUrl } from '../lib/api';
import type { LiveTick } from '../lib/types';

/**
 * Subscribes to live ticker updates for the given symbols (base or full
 * Binance pair, e.g. "btc" or "BTCUSDT"). Returns a map keyed by uppercase pair.
 *
 * Reconnects with exponential backoff so a dropped socket recovers without a
 * page refresh.
 */
export function useLivePrices(symbols: string[]) {
  const [ticks, setTicks] = useState<Record<string, LiveTick>>({});
  const [connected, setConnected] = useState(false);

  const key = useMemo(
    () =>
      [...new Set(symbols.map((s) => s.toLowerCase().replace(/usdt$/, '')).filter(Boolean))]
        .sort()
        .join(','),
    [symbols],
  );

  useEffect(() => {
    const bases = key ? key.split(',') : [];
    setTicks({});
    setConnected(false);
    if (!bases.length) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let timer: number | undefined;
    let retry = 0;

    const connect = () => {
      ws = new WebSocket(liveSocketUrl());

      ws.onopen = () => {
        if (disposed) return;
        retry = 0;
        setConnected(true);
        ws?.send(JSON.stringify({ symbols: bases.map((b) => `${b}usdt`) }));
      };

      ws.onmessage = (ev) => {
        try {
          const tick = JSON.parse(ev.data) as LiveTick & { error?: string };
          if (tick.error || !tick.symbol) return;
          setTicks((prev) => ({ ...prev, [tick.symbol.toUpperCase()]: tick }));
        } catch {
          /* ignore malformed frames */
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setConnected(false);
        const delay = Math.min(15_000, 1000 * 2 ** Math.min(retry, 4));
        retry++;
        timer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => ws?.close();
    };

    connect();

    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [key]);

  return { ticks, connected };
}
