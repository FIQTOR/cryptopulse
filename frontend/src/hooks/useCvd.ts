import { useEffect, useMemo, useState } from 'react';
import { liveSocketUrl } from '../lib/api';
import type { TradeTick } from '../lib/types';

export interface CvdBucket {
  t: number;
  buy: number;
  sell: number;
}

/**
 * Builds a session CVD (cumulative volume delta) from Binance aggTrade frames
 * relayed by our WebSocket hub. History starts when the page opens — this is a
 * flow gauge, not a full historical order-flow database.
 */
export function useCvd(symbol: string | null, whaleUsd = 100_000) {
  const [buckets, setBuckets] = useState<CvdBucket[]>([]);
  const [whales, setWhales] = useState<TradeTick[]>([]);

  useEffect(() => {
    setBuckets([]);
    setWhales([]);
    if (!symbol) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let retry = 0;
    let timer: number | undefined;

    const connect = () => {
      ws = new WebSocket(liveSocketUrl());
      ws.onopen = () => {
        if (disposed) return;
        retry = 0;
        ws?.send(JSON.stringify({ type: 'trades', symbol }));
      };
      ws.onmessage = (ev) => {
        try {
          const tick = JSON.parse(ev.data) as TradeTick & { error?: string };
          if (tick.error || tick.stream !== 'trade' || !Number.isFinite(tick.price)) return;
          const notional = tick.price * tick.qty;
          const bucketTime = Math.floor(tick.ts / 60_000) * 60_000;
          setBuckets((prev) => {
            const buy = tick.side === 'buy' ? notional : 0;
            const sell = tick.side === 'sell' ? notional : 0;
            const last = prev[prev.length - 1];
            if (last && last.t === bucketTime) {
              return [...prev.slice(0, -1), { ...last, buy: last.buy + buy, sell: last.sell + sell }];
            }
            return [...prev, { t: bucketTime, buy, sell }].slice(-90);
          });
          if (notional >= whaleUsd) {
            setWhales((prev) => [tick, ...prev].slice(0, 8));
          }
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        if (disposed) return;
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
  }, [symbol, whaleUsd]);

  const cvd = useMemo(() => {
    let acc = 0;
    return buckets.map((b) => {
      acc += b.buy - b.sell;
      return { t: b.t, cvd: acc };
    });
  }, [buckets]);

  const totals = useMemo(() => {
    let buy = 0;
    let sell = 0;
    for (const b of buckets) {
      buy += b.buy;
      sell += b.sell;
    }
    return { buy, sell };
  }, [buckets]);

  return {
    buckets,
    cvd,
    buyVolume: totals.buy,
    sellVolume: totals.sell,
    whales,
    whalesEnabled: Boolean(symbol),
  };
}
