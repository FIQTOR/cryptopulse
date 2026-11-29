import { useEffect, useRef, useState } from 'react';
import { liveSocketUrl } from '../lib/api';
import type { TradeTick } from '../lib/types';

const MAX_TRADES = 60;

/**
 * Live recent market trades for a Binance symbol, e.g. "BTCUSDT".
 * Backed by Binance's free @aggTrade stream. Newest trade is first.
 */
export function useTrades(binanceSymbol: string | null, limit = MAX_TRADES) {
  const [trades, setTrades] = useState<TradeTick[]>([]);
  const [connected, setConnected] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);

  useEffect(() => {
    setTrades([]);
    setConnected(false);
    pausedRef.current = false;
    setPaused(false);
    if (!binanceSymbol) return;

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
        ws?.send(JSON.stringify({ type: 'trades', symbol: binanceSymbol }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as TradeTick & { error?: string };
          if (msg.error) return;
          if (msg.stream === 'trade' && !pausedRef.current) {
            setTrades((prev) => [msg, ...prev].slice(0, limit));
          }
        } catch {
          /* ignore */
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
  }, [binanceSymbol, limit]);

  const togglePause = () => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };

  return { trades, connected, paused, togglePause };
}
