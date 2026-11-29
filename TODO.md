# TODO — CryptoPulse big update

## 1. Bug: currency switch (USD→IDR lalu balik ke USD saat refresh harga) ✅
- [x] Root cause: live Binance tick = USDT selalu dipakai override harga, padahal label IDR
- [x] Endpoint FX rate gratis (frankfurter + open-er-api + static fallback)
- [x] CoinTable konversi tick USDT → currency terpilih via FX rate
- [x] Test regresi (4 test convertFromUsd)

## 2. Multi-source API (anti rate-limit) ✅
- [x] Markets: CoinGecko → CoinCap → CoinPaprika
- [x] Chart/candles: CoinGecko → Binance klines
- [x] Coin detail: CoinGecko → CoinPaprika
- [x] FX: frankfurter → open-er-api → static
- [x] /api/sources observability + verified failover (CoinGecko dimatikan → Binance)

## 3. Home page "/" ✅
- [x] Chart Bitcoin di paling atas (hero, dengan toolbar penuh)
- [x] Section "Hot News"
- [x] Market overview tabel + global stats

## 4. Coin detail /coin/[code] — layout ala Binance ✅
- [x] Header: logo + nama + harga besar + %24h + watch
- [x] Strip statistik 24h (High/Low/Volume/Market Cap)
- [x] Tabs: Chart / Info / News
- [x] Layout: chart kiri (2fr) + order book & trades kanan (1fr)

## 5. Chart lebih easy-use & lengkap ✅
- [x] Tipe chart: Area / Line / Candle / Bar (OHLC)
- [x] Toolbar: range, chart type, indikator, fullscreen, reset zoom
- [x] Volume + SMA/EMA/Bollinger/RSI/MACD
- [x] Backend endpoint OHLC (candle)

## 6. Verifikasi ✅
- [x] backend tsc + tests
- [x] frontend tsc + lint + 33 tests
- [x] build
- [x] e2e smoke + failover test

## 7. v1.1 — analytics, AI, reliability ✅
- [x] Fix currency leaks: global stats, order book, recent trades, alerts, portfolio cost basis
- [x] Strict query validation (no more `limit=NaN`) + NaN-safe analytics
- [x] Markets failover: CoinGecko → CoinPaprika → CoinLore (CoinCap removed), circuit breakers
- [x] Cache in-flight de-duplication (no stampede) + per-source timeouts
- [x] WS fan-out: one upstream connection shared by all clients, auto-reconnect, heartbeat
- [x] Optional Gemini AI (env-gated) with per-coin analysis + market brief
- [x] Analytics endpoint (volatility, drawdown, Sharpe, volume trend) + UI
- [x] Simple/Advanced mode, AI panels, gainers/losers, market breadth, a11y fixes
- [x] Graceful shutdown, helmet/compression, structured logs, `/api/status`
- [x] PWA offline deep links + SPA rewrites for static hosts
- [x] Tests: 34 backend, 45 frontend (cache, circuit, analytics, AI, routes, alerts, store)

## 8. v1.2 — analytics expansion ✅
- [x] Derivatives: CoinGecko funding/OI/basis snapshot + estimated liquidation bands
- [x] Binance Futures enrichment (funding/OI history, long-short) with graceful fallback
- [x] Screener (search/sort/multi-factor) and compare (normalised performance, correlation, beta)
- [x] Market context: altseason, dominance/mcap approximation, BTC 30d vol, outperformers
- [x] On-chain: blockchain.info BTC metrics + DefiLlama protocol/chain/stablecoin TVL
- [x] News sentiment lexicon + coin tagging
- [x] Server-side alerts (SQLite, crossing + cooldown) with Telegram/webhook/Web Push
- [x] Anonymous device identity, push subscriptions, sync-code snapshots (≤200 KB, versions)
- [x] Order flow: CVD, whale filter, order-book imbalance; volume profile; MTF trend
- [x] Backtester, configurable indicator periods, price levels, PNG export, CSV import/export
- [x] Simple/Advanced modes preserved; English/Indonesian i18n; native share
- [x] Prometheus metrics, client-error reporting, static SPA serving, Docker + healthcheck
- [x] Tests: 59 backend / 56 frontend, Chrome e2e smoke, live endpoint checks

### Known limitations
- [ ] Networks blocking `fapi.binance.com` show snapshot-only derivatives (UI labels it)
- [ ] CoinGecko global market-cap chart is Pro-only → total mcap history is approximated
- [ ] Token-unlock calendar not implemented (CoinGecko events endpoint unavailable)
- [ ] Real Gemini, Telegram and Web Push delivery need real credentials/HTTPS to verify live

## 9. Open source · polish ✅
- [x] README screenshots (home dark/light, coin detail, candle, news)
- [x] Deep-linkable chart state (`/coin/:id?type=candle&range=30`)
- [x] Fix news HTML entities (`&#39;` → `'`, `&amp;` decoded last) + 4 tests
- [x] AGENTS.md / CONTRIBUTING.md / LICENSE (MIT)
- [x] Public repo FIQTOR/cryptopulse, tag v1.0.0 + release, topics
