# 🪙 CryptoPulse

Live cryptocurrency market dashboard — prices, charts, portfolio tracker, price
alerts, and news. **100% free data sources, no paid APIs, no accounts required.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)

> Open source & fully self-hostable. No account, login or paid API is required —
> market data comes from free, keyless public APIs with automatic multi-source
> failover so rate limits rarely bite. Server-side alerts and cross-device sync
> use a tiny local SQLite file; everything else stays in your browser.

## 📸 Screenshots

| Home — CoinMarketCap-style market overview, highlights & live table | Coin detail — live chart & analytics |
| :---: | :---: |
| ![Home (dark)](./docs/screenshots/home-dark.png) | ![Coin detail](./docs/screenshots/coin-dark.png) |

| Candlestick chart (Candle + indicators) | News feed |
| :---: | :---: |
| ![Candlestick chart](./docs/screenshots/coin-candle-dark.png) | ![News](./docs/screenshots/news-dark.png) |

| Home (light theme) |
| :---: |
| ![Home (light)](./docs/screenshots/home-light.png) |

## Stack

| Layer     | Tech                                                                 |
| --------- | -------------------------------------------------------------------- |
| Frontend  | React 19 · TypeScript · Vite · Tailwind CSS v4 · TanStack Query       |
| Charts    | lightweight-charts (TradingView, OSS) · Recharts                     |
| State     | Zustand (persisted to `localStorage`)                                |
| Backend   | Node · Express · TypeScript · WebSocket (`ws`)                       |
| Data      | CoinGecko · CoinPaprika · CoinLore (markets) · Binance (live WS + candles) · alternative.me (F&G) · RSS (news) |
| AI        | Optional Google Gemini (env-gated; app works fully without a key)                                     |

## Features

- 🏠 **Home** — Bitcoin hero chart at top, global stats, hot news feed, top-100 market table
- 📊 **Markets dashboard** — global market cap, BTC/ETH dominance, Fear & Greed gauge
- 📈 **Coin detail (Binance-style)** — header + 24h stat strip, tabbed Chart/Info/News, chart-left & order-book-right layout
- 🕯️ **Rich chart** — chart types (Area / Line / Candle / Bar), ranges, fullscreen, reset zoom
- 🔗 **Deep-linkable charts** — share a URL with the exact view, e.g. `/coin/bitcoin?type=candle&range=30`
- 📐 **Technical indicators** — SMA 20/50, EMA 200, Bollinger Bands, Volume, RSI (14), MACD (12,26,9)
- 🧭 **Simple / Advanced mode** — one tap switches from a guided essentials view to the full pro workspace (persisted locally)
- 📊 **Analytics** — annualised volatility, max drawdown, Sharpe, best/worst day, volume trend and distance from the high, over 30d and 90d
- 🧠 **Optional AI insight** (Gemini) — market brief and per-coin analysis; the whole feature disappears when no key is configured
- 🌡️ **Order book heatmap** — live bid/ask depth with liquidity intensity bars + spread
- ⚡ **Realtime trades** — streaming trade tape (price/size/side/value), pausable
- 📰 **News** — aggregated from free crypto RSS feeds (+ per-coin news tab)
- ⭐ **Watchlist** — persisted locally, live-updating
- 💼 **Portfolio tracker** — holdings, cost basis, P&L, allocation donut chart
- 🔔 **Price alerts** — browser notifications via the free Web Notifications API
- 💱 **Multi-currency** (USD/IDR/EUR) with live FX conversion of realtime prices
- 🌗 **Dark/Light theme**, 📱 **PWA** — installable + offline shell caching
- 🔁 **Multi-source failover** — CoinGecko → CoinPaprika → CoinLore (markets),
  CoinGecko → Binance (chart/candles), CoinGecko → CoinLore (search), plus
  per-source circuit breakers and in-flight request de-duplication
- 🧮 **Derivatives** — funding rate, open interest, basis and estimated liquidation
  bands from CoinGecko, enriched with Binance Futures history when reachable
- 🔍 **Screener & compare** — sortable multi-factor screener, up to 6-coin compare
  with normalised performance, correlation matrix, beta, volatility and drawdown
- 🌐 **Market context** — altseason score, BTC dominance history, 30d volatility,
  outperformers, on-chain TVL/stablecoins and Bitcoin network activity
- 📰 **Sentiment** — lexicon-scored bullish/bearish tags and coin detection on news
- 🔔 **Server-side alerts** — alerts evaluated on the server, delivered to Telegram,
  a webhook and/or Web Push; per-device identity, no account required
- ☁️ **Cloud sync** — portable sync code moves portfolio, watchlist and settings
  between browsers with optimistic version conflict handling
- 📉 **Pro chart & research** — configurable indicator periods, horizontal price
  levels, PNG export, volume profile, multi-timeframe trend, CVD/order flow,
  whale-trade filter, order-book imbalance and a strategy backtester
- 🌍 **i18n** — Indonesian/English UI, plus CSV/JSON export and native share
- 📈 **Ops-ready** — Prometheus `/api/metrics`, client error reporting, Docker image,
  healthcheck, SQLite volume, and a Chrome e2e smoke test

## Quick start

```bash
# 1) Backend
cd backend
cp .env.example .env      # optional: CoinGecko demo key, GEMINI_API_KEY for AI
npm install
npm run dev               # http://localhost:8787

# 2) Frontend (new terminal)
cd frontend
npm install
npm run dev               # http://localhost:5173
```

Open http://localhost:5173 — the Vite dev server proxies `/api` and `/ws` to the
backend, so there is no CORS setup needed during development.

## Production

```bash
# Backend
cd backend && npm run build && npm start

# Frontend (set the API origin, then build)
cd frontend
VITE_API_URL=https://your-backend.example.com npm run build
# deploy the ./dist folder to any static host (Vercel, Netlify, Render, ...)
```

> When `VITE_API_URL` is empty, the frontend talks to the same origin — useful
> when you serve the built frontend from the backend or behind a reverse proxy.

### Docker (single container)

```bash
cp backend/.env.example backend/.env   # edit optional keys
DOCKER_BUILDKIT=1 docker compose up --build
# open http://localhost:8787
```

The image builds the SPA and the API, sets `SERVE_STATIC=1`, and stores SQLite
alerts/sync data in the named volume `cryptopulse-data` mounted at `/app/data`.
A healthcheck hits `/api/health`. To run without Compose:

```bash
docker build -t cryptopulse .
docker run -p 8787:8787 -v cryptopulse-data:/app/data --env-file backend/.env cryptopulse
```

## API

| Method | Endpoint                        | Description                        |
| ------ | ------------------------------- | ---------------------------------- |
| GET    | `/api/health`                   | Health check                       |
| GET    | `/api/global`                   | Global market stats                |
| GET    | `/api/markets?currency&per_page`| Top coins (multi-source failover)  |
| GET    | `/api/fx`                       | USD→IDR/EUR FX rates               |
| GET    | `/api/status`                   | Uptime, cache stats, circuit breakers, AI status |
| GET    | `/api/analytics/:id?currency&days` | Risk/return metrics for a window |
| GET    | `/api/ai/status`                | Whether the optional AI layer is enabled |
| POST   | `/api/ai/analyze`               | Per-coin AI analysis (`coinId`, `question?`, `currency?`, `lang?`) |
| POST   | `/api/ai/brief`                 | Market-wide AI brief (`currency?`, `lang?`) |
| GET    | `/api/coin/:id`                 | Coin detail                        |
| GET    | `/api/chart/:id?currency&days&type=line\|candle` | Price history / OHLC    |
| GET    | `/api/search?q`                 | Coin search                        |
| GET    | `/api/fear-greed`               | Fear & Greed index                 |
| GET    | `/api/news`                     | Aggregated crypto news (+ sentiment/coins) |
| GET    | `/api/derivatives/:id`          | Funding, OI, basis, liquidation bands |
| GET    | `/api/compare?ids&days`         | Normalised compare, correlation, beta |
| GET    | `/api/market-context`           | Altseason, dominance history, BTC vol |
| GET    | `/api/onchain/global`           | DeFi TVL + stablecoin supply       |
| GET    | `/api/onchain/:id`              | Bitcoin network / protocol TVL     |
| GET    | `/api/alerts`                   | List alerts (`X-Device-Id`)        |
| POST   | `/api/alerts`                   | Create alert (`X-Device-Id`)       |
| DELETE | `/api/alerts/:id`               | Delete alert                       |
| GET    | `/api/push/key`                 | VAPID public key (if configured)   |
| POST   | `/api/push/subscribe`           | Register a Web Push subscription   |
| POST   | `/api/sync`                     | Upload snapshot with sync code     |
| GET    | `/api/sync/:code`               | Download snapshot                  |
| GET    | `/api/metrics`                  | Prometheus text metrics            |
| POST   | `/api/client-errors`            | Client error reporting             |
| WS     | `/ws`                           | Live tickers (`{symbols:[...]}`)   |

### WebSocket message types

Send a JSON message after connecting to `/ws`:

```jsonc
// Live tickers for many symbols
{ "symbols": ["btcusdt", "ethusdt"] }

// Order book (bids/asks), refreshed ~10x per second
{ "type": "depth", "symbol": "btcusdt" }

// Realtime market trades (aggTrade)
{ "type": "trades", "symbol": "btcusdt" }
```

Server pushes messages tagged with a `stream` field: `ticker`, `depth`, or
`trade`. Order book and trades require the coin be listed on Binance (USDT pair).

## Environment (backend `.env`)

| Var                   | Default | Notes                                       |
| --------------------- | ------- | ------------------------------------------- |
| `PORT`                | `8787`  |                                             |
| `COINGECKO_API_KEY`   | _(empty)_| Free Demo key → stable higher rate limit   |
| `CACHE_TTL_PRICES`    | `30`    | seconds                                     |
| `CACHE_TTL_CHART`     | `300`   | seconds                                     |
| `CACHE_TTL_NEWS`      | `600`   | seconds                                     |
| `CORS_ORIGINS`        | dev origins | comma-separated allowed origins         |
| `UPSTREAM_TIMEOUT_MS` | `6000`  | Per-source timeout (breaker opens after 3 failures) |
| `RATE_LIMIT_MAX`      | `240`   | Requests/min per IP                    |
| `TRUST_PROXY`         | `false` | Set when running behind a reverse proxy |
| `AI_ENABLED`          | `auto`  | `false` force-disables AI              |
| `GEMINI_API_KEY`      | _(empty)_ | Enables the optional AI analysis     |
| `GEMINI_MODEL`        | `gemini-3.8-flash` | Configurable; falls back to `gemini-2.5-flash` |
| `AI_LANGUAGE`         | `id`    | Default AI answer language (`id`/`en`)  |
| `BINANCE_WS_URL`      | mirror list | Comma-separated WS mirrors; rotates on failure |
| `BINANCE_FUTURES_REST`| `https://fapi.binance.com` | Optional derivatives enrichment; skipped when blocked |
| `DATA_DIR`            | `./data` | SQLite directory (Docker: `/app/data`) |
| `ALERT_DB_PATH`       | `<DATA_DIR>/cryptopulse.db` | Override DB file |
| `ALERTS_ENABLED`      | `true`  | Start the server-side alert watcher |
| `ALERT_CHECK_MS`      | `60000` | Watcher interval |
| `ALERT_COOLDOWN_MS`   | `300000`| Per-alert re-notify cooldown |
| `ALERT_MAX_PER_DEVICE`| `100`   | Alert cap per anonymous device |
| `TELEGRAM_BOT_TOKEN`  | _(empty)_ | Enables Telegram delivery |
| `TELEGRAM_CHAT_ID`    | _(empty)_ | Telegram target chat |
| `ALERT_WEBHOOK_URL`   | _(empty)_ | POST JSON to this webhook |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | _(empty)_ | Enables Web Push (`npx web-push generate-vapid-keys`) |
| `VAPID_SUBJECT`       | `mailto:alerts@example.com` | Web Push subject |
| `SERVE_STATIC`        | `0`     | Serve the built SPA from Express |
| `STATIC_DIR`          | `../frontend/dist` | SPA directory when `SERVE_STATIC=1` |
| `METRICS_ENABLED`     | `true`  | Expose Prometheus metrics |

## Tests

```bash
cd backend  && npm test    # vitest (services, routes, alerts, compare)
cd frontend && npm test    # vitest + testing-library

# End-to-end smoke against a built app (system Chrome, no browser download)
npm install
cd backend && npm run build
SERVE_STATIC=1 STATIC_DIR=../frontend/dist PORT=8899 node dist/server.js &
cd .. && E2E_URL=http://localhost:8899 npm run test:e2e
```

## Data source notes (free tier)

- **CoinGecko** public API is rate-limited (~10–30 req/min). The backend caches
  responses and falls back to **CoinPaprika** then **CoinLore** automatically,
  with a circuit breaker so a dead source is skipped for a cooldown window.
  For heavier use you may add a **free Demo key** via `COINGECKO_API_KEY`.
- **AI is optional.** Without `GEMINI_API_KEY` every AI endpoint returns
  `503 ai_disabled` and the UI hides the AI panels entirely.
- **Binance** WebSocket & public data mirror are free and need no key; charts
  fall back to Binance klines when CoinGecko is unavailable.
- News uses public RSS feeds — no API key required.
- Live prices from Binance are quoted in **USDT (≈USD)** and converted to the
  selected currency using live FX rates.

## Documentation

- [`AGENTS.md`](./AGENTS.md) — architecture & conventions for contributors and AI agents.
- [`CONTRIBUTING.md`](./CONTRIBUTING.md) — how to contribute.
- [`TODO.md`](./TODO.md) — recent feature work log.

## License

This project is **fully open source**, released under the [MIT License](./LICENSE).
You are free to use, modify, and distribute it (including commercially) as long
as you keep the copyright notice. No warranty is provided.

Feel free to ⭐ the repo and open issues / PRs!

---

## ☕ Support Developer

If you find this project helpful, consider supporting the developer:

<div align="center">

<a href="https://www.buymeacoffee.com/fiqtor" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="45" /></a>
&nbsp;&nbsp;
<a href="https://saweria.co/fiqtor" target="_blank"><img src="https://img.shields.io/badge/Saweria-Support_Developer-FAAD14?style=for-the-badge&logo=ko-fi&logoColor=black" alt="Saweria" height="45" /></a>

</div>
