import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import { config } from './config.js';
import { log } from './log.js';

/**
 * Realtime relay backed by Binance's free public WebSocket.
 *
 * Client subscriptions:
 *   { "symbols": ["btcusdt"] }                  -> ticker (price/change)
 *   { "type": "depth",  "symbol": "btcusdt" }   -> order book (bids/asks)
 *   { "type": "trades", "symbol": "btcusdt" }   -> recent market trades
 *
 * IMPORTANT: upstream connections are shared. One Binance socket per stream
 * serves every connected browser, instead of one socket per client — and each
 * upstream reconnects with exponential backoff when Binance drops it.
 */
type ClientMsg = {
  symbols?: string[];
  type?: 'ticker' | 'depth' | 'trades';
  symbol?: string;
};

interface Upstream {
  stream: string;
  ws: WebSocket | null;
  url: string;
  subs: Set<WebSocket>;
  retry: number;
  urlIndex: number;
  timer: NodeJS.Timeout | null;
}

interface ClientState {
  streams: Set<string>;
  ticker: Set<string>;
  depth: string | null;
  trades: string | null;
  messages: number;
  windowStart: number;
}

const upstreams = new Map<string, Upstream>();
const MAX_TICKER_SYMBOLS = 30;
let shuttingDown = false;
let connectedClients = 0;

function sanitize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
}

function safeParse(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function broadcast(up: Upstream, payload: unknown) {
  const text = JSON.stringify(payload);
  for (const client of up.subs) {
    if (client.readyState === WebSocket.OPEN) client.send(text);
  }
}

function transform(stream: string, msg: Record<string, unknown>): Record<string, unknown> | null {
  const data = (msg.data ?? msg) as Record<string, unknown>;

  if (stream.endsWith('@ticker')) {
    return {
      stream: 'ticker',
      symbol: data.s,
      price: Number(data.c),
      changePercent: Number(data.P),
      volume: Number(data.q),
      ts: Date.now(),
    };
  }

  if (stream.includes('@depth')) {
    const bids = Array.isArray(data.bids) ? (data.bids as [string, string][]) : [];
    const asks = Array.isArray(data.asks) ? (data.asks as [string, string][]) : [];
    return {
      stream: 'depth',
      symbol: stream.split('@')[0].toUpperCase(),
      bids: bids.map(([p, q]) => [Number(p), Number(q)]),
      asks: asks.map(([p, q]) => [Number(p), Number(q)]),
      ts: Date.now(),
    };
  }

  if (stream.endsWith('@aggTrade')) {
    return {
      stream: 'trade',
      symbol: stream.split('@')[0].toUpperCase(),
      price: Number(data.p),
      qty: Number(data.q),
      // m=true -> buyer is maker -> seller aggressor -> SELL side.
      side: data.m ? 'sell' : 'buy',
      ts: data.T,
      id: data.a,
    };
  }

  return null;
}

function wsUrlFor(stream: string, index: number): string {
  const urls = config.binance.wsUrls;
  const base = urls[index % urls.length] ?? urls[0];
  return `${base}?streams=${stream}`;
}

function openUpstream(stream: string, subs: Set<WebSocket>, urlIndex = 0): Upstream {
  const url = wsUrlFor(stream, urlIndex);
  const up: Upstream = { stream, ws: null, url, subs, retry: 0, urlIndex, timer: null };
  const ws = new WebSocket(url);
  up.ws = ws;

  ws.on('open', () => {
    up.retry = 0;
    log.info('ws upstream open', { stream, url, subscribers: subs.size });
  });

  ws.on('message', (raw) => {
    // A malformed frame must never take the process down.
    const parsed = safeParse(raw.toString());
    if (!parsed) return;
    const payload = transform(stream, parsed);
    if (payload) broadcast(up, payload);
  });

  const drop = () => {
    if (up.timer) return;
    up.ws = null;
    if (shuttingDown || up.subs.size === 0) {
      upstreams.delete(stream);
      return;
    }
    // Exponential backoff with jitter: 1s, 2s, 4s ... capped at 30s.
    const delay = Math.min(30_000, 1000 * 2 ** up.retry) + Math.floor(Math.random() * 400);
    up.retry = Math.min(up.retry + 1, 5);
    log.warn('ws upstream closed, reconnecting', { stream, delayMs: delay });
    up.timer = setTimeout(() => {
      up.timer = null;
      if (shuttingDown || up.subs.size === 0) {
        upstreams.delete(stream);
        return;
      }
      // Rotate to the next mirror so a blocked/dead host is not retried forever.
      upstreams.set(stream, openUpstream(stream, up.subs, up.urlIndex + 1));
    }, delay);
    up.timer.unref?.();
  };

  ws.on('close', drop);
  ws.on('error', (err) => log.warn('ws upstream error', { stream, url, error: err.message }));

  return up;
}

function attach(client: WebSocket, state: ClientState, stream: string) {
  if (state.streams.has(stream)) return;
  let up = upstreams.get(stream);
  if (!up) {
    up = openUpstream(stream, new Set());
    upstreams.set(stream, up);
  }
  up.subs.add(client);
  state.streams.add(stream);
}

function detach(client: WebSocket, state: ClientState, stream: string) {
  state.streams.delete(stream);
  const up = upstreams.get(stream);
  if (!up) return;
  up.subs.delete(client);
  if (up.subs.size === 0) {
    if (up.timer) {
      clearTimeout(up.timer);
      up.timer = null;
    }
    up.ws?.close();
    upstreams.delete(stream);
    log.debug('ws upstream closed (no subscribers)', { stream });
  }
}

function sendErr(client: WebSocket, message: string) {
  if (client.readyState === WebSocket.OPEN) {
    client.send(JSON.stringify({ error: message }));
  }
}

function handleMessage(client: WebSocket, state: ClientState, raw: string) {
  const msg = safeParse(raw) as ClientMsg | null;
  if (!msg) return;

  if (msg.type === 'depth' && msg.symbol) {
    const symbol = sanitize(msg.symbol);
    if (!symbol) return;
    if (state.depth) detach(client, state, `${state.depth}@depth20@100ms`);
    state.depth = symbol;
    attach(client, state, `${symbol}@depth20@100ms`);
    return;
  }

  if (msg.type === 'trades' && msg.symbol) {
    const symbol = sanitize(msg.symbol);
    if (!symbol) return;
    if (state.trades) detach(client, state, `${state.trades}@aggTrade`);
    state.trades = symbol;
    attach(client, state, `${symbol}@aggTrade`);
    return;
  }

  // Default: replace the ticker subscription with the supplied symbol list.
  const symbols = (msg.symbols ?? [])
    .map(sanitize)
    .filter(Boolean)
    .slice(0, MAX_TICKER_SYMBOLS);
  if (!symbols.length) return;

  for (const symbol of state.ticker) detach(client, state, `${symbol}@ticker`);
  state.ticker.clear();
  for (const symbol of new Set(symbols)) {
    state.ticker.add(symbol);
    attach(client, state, `${symbol}@ticker`);
  }
}

export function attachPriceSocket(server: Server) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 8 * 1024,
  });

  const alive = new WeakMap<WebSocket, boolean>();

  wss.on('connection', (client) => {
    connectedClients++;
    const state: ClientState = {
      streams: new Set(),
      ticker: new Set(),
      depth: null,
      trades: null,
      messages: 0,
      windowStart: Date.now(),
    };
    alive.set(client, true);

    client.on('pong', () => alive.set(client, true));

    client.on('message', (raw) => {
      // Cheap abuse guard: 40 client messages per 10s.
      const now = Date.now();
      if (now - state.windowStart > 10_000) {
        state.windowStart = now;
        state.messages = 0;
      }
      state.messages++;
      if (state.messages > 40) {
        sendErr(client, 'too_many_messages');
        return;
      }
      handleMessage(client, state, raw.toString());
    });

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      connectedClients = Math.max(0, connectedClients - 1);
      for (const stream of [...state.streams]) detach(client, state, stream);
      state.streams.clear();
      state.ticker.clear();
    };

    client.on('close', cleanup);
    client.on('error', cleanup);
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (alive.get(client) === false) {
        client.terminate();
        continue;
      }
      alive.set(client, false);
      client.ping();
    }
  }, 30_000);
  heartbeat.unref?.();

  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}

/** Lightweight stats for the metrics endpoint. */
export function wsStats() {
  let subscribers = 0;
  for (const up of upstreams.values()) subscribers += up.subs.size;
  return { upstreams: upstreams.size, subscribers, clients: connectedClients };
}

/** Called on shutdown so upstream sockets and timers do not keep us alive. */
export function closePriceSocket(wss: WebSocketServer) {
  shuttingDown = true;
  for (const up of upstreams.values()) {
    if (up.timer) clearTimeout(up.timer);
    up.timer = null;
    up.ws?.close();
  }
  upstreams.clear();
  for (const client of wss.clients) client.close(1001, 'server shutting down');
}
