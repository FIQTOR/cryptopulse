import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { log } from '../log.js';
import type {
  PushSubscriptionRecord,
  ServerAlert,
  SyncSnapshot,
} from '../types.js';

/**
 * Durable storage for server-side alerts, Web Push subscriptions and the
 * optional "sync code" backups. Uses Node's built-in `node:sqlite` (Node 22.5+)
 * so there is no native dependency to compile.
 *
 * Single-instance by design: the app is a personal analytics dashboard. If you
 * scale horizontally, point every instance at a shared database instead.
 */

interface AlertRow {
  id: string;
  device: string;
  coin_id: string;
  symbol: string;
  name: string;
  direction: string;
  target_usd: number;
  currency: string;
  created_at: number;
  armed: number;
  last_triggered_at: number | null;
  last_price_usd: number | null;
}

interface PushRow {
  endpoint: string;
  device: string;
  p256dh: string;
  auth: string;
  created_at: number;
}

interface SyncRow {
  code: string;
  payload: string;
  updated_at: number;
  version: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  coin_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  direction TEXT NOT NULL,
  target_usd REAL NOT NULL,
  currency TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  armed INTEGER NOT NULL DEFAULT 1,
  last_triggered_at INTEGER,
  last_price_usd REAL
);
CREATE INDEX IF NOT EXISTS alerts_device_idx ON alerts(device);
CREATE INDEX IF NOT EXISTS alerts_armed_idx ON alerts(armed);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_device_idx ON push_subs(device);
CREATE TABLE IF NOT EXISTS sync_snapshots (
  code TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  version INTEGER NOT NULL
);
`;

interface SqlStatement {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

interface SqlDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqlStatement;
  close(): void;
}

/**
 * Load `node:sqlite` at runtime. Vite's SSR resolver does not know the newer
 * `node:sqlite` builtin and rewrites it to a package called "sqlite"; using
 * createRequire keeps tests and the bundled server working on Node 22.5+.
 */
const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire('node:sqlite') as {
  DatabaseSync: new (path: string) => SqlDatabase;
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode(): string {
  let out = '';
  for (let i = 0; i < 10; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

function mapAlert(row: AlertRow): ServerAlert {
  return {
    id: row.id,
    device: row.device,
    coinId: row.coin_id,
    symbol: row.symbol,
    name: row.name,
    direction: row.direction === 'below' ? 'below' : 'above',
    targetUsd: Number(row.target_usd),
    currency: (['usd', 'idr', 'eur'].includes(row.currency) ? row.currency : 'usd') as ServerAlert['currency'],
    createdAt: Number(row.created_at),
    armed: Boolean(row.armed),
    lastTriggeredAt: row.last_triggered_at === null ? null : Number(row.last_triggered_at),
    lastPriceUsd: row.last_price_usd === null ? null : Number(row.last_price_usd),
  };
}

export class AlertStore {
  private db: SqlDatabase;

  constructor(dbPath: string = config.alerts.dbPath) {
    if (dbPath !== ':memory:') {
      mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
  }

  listAlerts(device: string): ServerAlert[] {
    const rows = this.db
      .prepare('SELECT * FROM alerts WHERE device = ? ORDER BY created_at DESC')
      .all(device) as unknown as AlertRow[];
    return rows.map(mapAlert);
  }

  upsertAlert(device: string, alert: ServerAlert): ServerAlert {
    this.db
      .prepare(
        `INSERT INTO alerts (
          id, device, coin_id, symbol, name, direction, target_usd, currency,
          created_at, armed, last_triggered_at, last_price_usd
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          coin_id = excluded.coin_id,
          symbol = excluded.symbol,
          name = excluded.name,
          direction = excluded.direction,
          target_usd = excluded.target_usd,
          currency = excluded.currency,
          armed = excluded.armed
        WHERE alerts.device = excluded.device`,
      )
      .run(
        alert.id,
        device,
        alert.coinId,
        alert.symbol,
        alert.name,
        alert.direction,
        alert.targetUsd,
        alert.currency,
        alert.createdAt,
        alert.armed ? 1 : 0,
        alert.lastTriggeredAt,
        alert.lastPriceUsd,
      );
    const row = this.db
      .prepare('SELECT * FROM alerts WHERE id = ? AND device = ?')
      .get(alert.id, device) as unknown as AlertRow | undefined;
    return row ? mapAlert(row) : alert;
  }

  deleteAlert(device: string, id: string): void {
    this.db.prepare('DELETE FROM alerts WHERE id = ? AND device = ?').run(id, device);
  }

  replaceAlerts(device: string, alerts: ServerAlert[]): ServerAlert[] {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM alerts WHERE device = ?').run(device);
      for (const alert of alerts) this.upsertAlert(device, alert);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return this.listAlerts(device);
  }

  listActive(limit = 200): ServerAlert[] {
    const rows = this.db
      .prepare('SELECT * FROM alerts WHERE armed = 1 ORDER BY created_at ASC LIMIT ?')
      .all(limit) as unknown as AlertRow[];
    return rows.map(mapAlert);
  }

  updatePrice(id: string, priceUsd: number): void {
    this.db.prepare('UPDATE alerts SET last_price_usd = ? WHERE id = ?').run(priceUsd, id);
  }

  markTriggered(id: string, priceUsd: number, at = Date.now()): void {
    this.db
      .prepare(
        'UPDATE alerts SET last_triggered_at = ?, last_price_usd = ?, armed = 1 WHERE id = ?',
      )
      .run(at, priceUsd, id);
  }

  counts(): { total: number; active: number; devices: number } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN armed = 1 THEN 1 ELSE 0 END) AS active,
                COUNT(DISTINCT device) AS devices
         FROM alerts`,
      )
      .get() as unknown as { total: number; active: number | null; devices: number };
    return {
      total: Number(row?.total ?? 0),
      active: Number(row?.active ?? 0),
      devices: Number(row?.devices ?? 0),
    };
  }

  savePushSub(device: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }): void {
    this.db
      .prepare(
        `INSERT INTO push_subs (endpoint, device, p256dh, auth, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET
           device = excluded.device, p256dh = excluded.p256dh, auth = excluded.auth`,
      )
      .run(sub.endpoint, device, sub.keys.p256dh, sub.keys.auth, Date.now());
  }

  deletePushSub(endpoint: string): void {
    this.db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(endpoint);
  }

  listPushSubs(device?: string): PushSubscriptionRecord[] {
    const rows = device
      ? (this.db
          .prepare('SELECT * FROM push_subs WHERE device = ?')
          .all(device) as unknown as PushRow[])
      : (this.db.prepare('SELECT * FROM push_subs').all() as unknown as PushRow[]);
    return rows.map((r) => ({
      endpoint: r.endpoint,
      device: r.device,
      p256dh: r.p256dh,
      auth: r.auth,
      createdAt: Number(r.created_at),
    }));
  }

  pushCount(device?: string): number {
    const row = device
      ? (this.db
          .prepare('SELECT COUNT(*) AS n FROM push_subs WHERE device = ?')
          .get(device) as unknown as { n: number })
      : (this.db.prepare('SELECT COUNT(*) AS n FROM push_subs').get() as unknown as { n: number });
    return Number(row?.n ?? 0);
  }

  createSyncCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = newCode();
      const existing = this.db
        .prepare('SELECT code FROM sync_snapshots WHERE code = ?')
        .get(code);
      if (!existing) {
        this.db
          .prepare(
            'INSERT INTO sync_snapshots (code, payload, updated_at, version) VALUES (?, ?, ?, 0)',
          )
          .run(code, 'null', Date.now());
        return code;
      }
    }
    throw new Error('unable to allocate sync code');
  }

  getSync(code: string): SyncSnapshot | null {
    const row = this.db
      .prepare('SELECT * FROM sync_snapshots WHERE code = ?')
      .get(code) as unknown as SyncRow | undefined;
    if (!row) return null;
    let payload: unknown = null;
    try {
      payload = JSON.parse(row.payload);
    } catch {
      payload = null;
    }
    return {
      code: row.code,
      payload,
      version: Number(row.version),
      updatedAt: Number(row.updated_at),
    };
  }

  putSync(
    code: string,
    payload: unknown,
    expectedVersion?: number,
  ): { ok: true; snapshot: SyncSnapshot } | { ok: false; reason: 'not_found' | 'conflict'; snapshot?: SyncSnapshot } {
    const current = this.getSync(code);
    if (!current) return { ok: false, reason: 'not_found' };
    if (expectedVersion !== undefined && expectedVersion !== current.version) {
      return { ok: false, reason: 'conflict', snapshot: current };
    }
    const version = current.version + 1;
    this.db
      .prepare('UPDATE sync_snapshots SET payload = ?, updated_at = ?, version = ? WHERE code = ?')
      .run(JSON.stringify(payload ?? null), Date.now(), version, code);
    return {
      ok: true,
      snapshot: { code, payload: payload ?? null, version, updatedAt: Date.now() },
    };
  }

  close(): void {
    this.db.close();
  }
}

let singleton: AlertStore | null = null;

export function getAlertStore(): AlertStore {
  if (singleton) return singleton;
  try {
    singleton = new AlertStore();
  } catch (err) {
    log.error('alert store init failed, falling back to memory', {
      error: err instanceof Error ? err.message : String(err),
    });
    singleton = new AlertStore(':memory:');
  }
  return singleton;
}

export const alertStore = getAlertStore();

export function closeAlertStore(): void {
  if (!singleton) return;
  try {
    singleton.close();
  } catch {
    /* already closed */
  }
  singleton = null;
}
