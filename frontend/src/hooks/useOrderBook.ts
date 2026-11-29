import { useEffect, useState } from 'react';
import { liveSocketUrl } from '../lib/api';
import type { OrderBookSnapshot } from '../lib/types';

/**
 * Live order book (bids/asks) for a Binance symbol, e.g. "BTCUSDT".
 * Backed by Binance's free @depth20@100ms stream, reconnected automatically.
 */
export function useOrderBook(binanceSymbol: string | null, depth = 20) {
  const [book, setBook] = useState<OrderBookSnapshot | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    setBook(null);
    setConnected(false);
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
        ws?.send(JSON.stringify({ type: 'depth', symbol: binanceSymbol }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as OrderBookSnapshot & { error?: string };
          if (msg.error) return;
          if (msg.stream === 'depth') {
            setBook({
              ...msg,
              bids: msg.bids.slice(0, depth),
              asks: msg.asks.slice(0, depth),
            });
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
  }, [binanceSymbol, depth]);

  return { book, connected };
}
