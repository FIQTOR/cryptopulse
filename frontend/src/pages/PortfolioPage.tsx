import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { usePortfolio, useSettings } from '../lib/store';
import { Card, EmptyState, Skeleton } from '../components/ui';
import { CoinAvatar } from '../components/CoinAvatar';
import { classForChange, formatCurrency, formatPercent } from '../lib/format';
import { useFxRates, toUsd } from '../hooks/useFxRates';
import { downloadCsv, parseCsv } from '../lib/export';
import { useT } from '../lib/i18n';
import type { Transaction } from '../lib/types';
import { clsx } from 'clsx';

const COLORS = ['#22d3ee', '#a78bfa', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#60a5fa'];

export function PortfolioPage() {
  const t = useT();
  const currency = useSettings((s) => s.currency);
  const rates = useFxRates();
  const { holdings, transactions, realizedPnlUsd, add, sell, remove, clear, importTransactions } =
    usePortfolio();
  const [form, setForm] = useState({ coinId: '', amount: '', buyPrice: '' });
  const [sellForm, setSellForm] = useState({ coinId: '', amount: '', price: '', fee: '' });
  const [msg, setMsg] = useState('');

  const marketsQ = useQuery({
    queryKey: ['markets', currency, 250],
    queryFn: ({ signal }) => api.markets(currency, 250, 1, { signal }),
    refetchInterval: 60_000,
  });

  const known = useMemo(() => new Set((marketsQ.data ?? []).map((c) => c.id)), [marketsQ.data]);
  const missing = useMemo(
    () => [...new Set(holdings.map((h) => h.coinId))].filter((id) => !known.has(id)).slice(0, 50),
    [holdings, known],
  );
  const missingKey = missing.slice().sort().join(',');

  const missingQ = useQuery({
    queryKey: ['markets', 'ids', currency, missingKey],
    queryFn: ({ signal }) => api.marketsByIds(missing, currency, { signal }),
    enabled: missing.length > 0,
    staleTime: 60_000,
  });

  const priceMap = useMemo(() => {
    const m = new Map<string, { price: number; name: string; symbol: string; image: string }>();
    for (const c of [...(marketsQ.data ?? []), ...(missingQ.data ?? [])]) {
      m.set(c.id, { price: c.current_price, name: c.name, symbol: c.symbol, image: c.image });
    }
    return m;
  }, [marketsQ.data, missingQ.data]);

  const rate = rates?.[currency] ?? 1;

  const rows = holdings.map((h) => {
    const meta = priceMap.get(h.coinId);
    const price = meta?.price ?? 0;
    const value = price * h.amount;
    const costUsd = h.buyPrice * h.amount;
    const cost = costUsd * rate;
    const pnl = value - cost;
    const pnlPct = cost > 0 ? (pnl / cost) * 100 : 0;
    return { ...h, price, value, cost, pnl, pnlPct, image: meta?.image };
  });

  const totalValue = rows.reduce((a, r) => a + r.value, 0);
  const totalCost = rows.reduce((a, r) => a + r.cost, 0);
  const totalPnl = totalValue - totalCost;
  const totalPnlPct = totalCost > 0 ? (totalPnl / totalCost) * 100 : 0;
  const realized = realizedPnlUsd * rate;

  const pieData = rows.filter((r) => r.value > 0).map((r) => ({ name: r.symbol.toUpperCase(), value: r.value }));

  const heldIds = rows.map((r) => r.coinId);
  const benchmarkIds = [...new Set([...heldIds, 'bitcoin'])];
  const benchmarkQ = useQuery({
    queryKey: ['compare', benchmarkIds.join(','), '90'],
    queryFn: ({ signal }) => api.compare(benchmarkIds, '90', { signal }),
    enabled: rows.length > 0,
    staleTime: 5 * 60_000,
  });

  const benchmarkRows = useMemo(() => {
    const data = benchmarkQ.data;
    if (!data || totalValue <= 0) return [];
    const weights = new Map(rows.map((r) => [r.coinId, r.value / totalValue]));
    const byT = new Map<number, { t: number; portfolio: number; btc: number | null }>();
    const btc = data.series.find((s) => s.id === 'bitcoin');
    for (const p of btc?.points ?? []) {
      const row = byT.get(p.t) ?? { t: p.t, portfolio: 0, btc: p.value };
      row.btc = p.value;
      byT.set(p.t, row);
    }
    for (const series of data.series) {
      if (series.id === 'bitcoin' && !heldIds.includes('bitcoin')) continue;
      const weight = weights.get(series.id) ?? 0;
      for (const p of series.points) {
        const row = byT.get(p.t) ?? { t: p.t, portfolio: 0, btc: null };
        row.portfolio += p.value * weight;
        byT.set(p.t, row);
      }
    }
    return [...byT.values()].sort((a, b) => a.t - b.t);
  }, [benchmarkQ.data, rows, totalValue, heldIds]);

  function submitBuy(e: React.FormEvent) {
    e.preventDefault();
    const meta = priceMap.get(form.coinId.trim().toLowerCase());
    const amount = Number(form.amount);
    const buyPrice = Number(form.buyPrice);
    if (!form.coinId.trim() || !amount || !buyPrice) return;
    add({
      coinId: form.coinId.trim().toLowerCase(),
      name: meta?.name ?? form.coinId,
      symbol: meta?.symbol ?? form.coinId.slice(0, 4),
      image: meta?.image,
      amount,
      buyPrice: toUsd(buyPrice, currency, rates),
      currency,
    });
    setForm({ coinId: '', amount: '', buyPrice: '' });
  }

  function submitSell(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(sellForm.amount);
    const price = Number(sellForm.price);
    const fee = Number(sellForm.fee || 0);
    if (!sellForm.coinId || !amount || !price) return;
    sell(sellForm.coinId, amount, toUsd(price, currency, rates), toUsd(fee, currency, rates));
    setSellForm({ coinId: '', amount: '', price: '', fee: '' });
  }

  function exportTransactions() {
    downloadCsv(
      'cryptopulse-transactions.csv',
      transactions.map((tx) => ({
        coinId: tx.coinId,
        symbol: tx.symbol,
        name: tx.name,
        type: tx.type,
        amount: tx.amount,
        priceUsd: tx.priceUsd,
        feeUsd: tx.feeUsd,
        at: new Date(tx.at).toISOString(),
      })),
    );
  }

  async function importFile(file: File) {
    try {
      const rowsRaw = parseCsv(await file.text());
      if (rowsRaw.length < 2) throw new Error('CSV kosong');
      const header = rowsRaw[0].map((h) => h.trim());
      const idx = (name: string) => header.indexOf(name);
      const read = (row: string[], name: string) => {
        const i = idx(name);
        return i >= 0 ? row[i] : '';
      };
      const txs: Transaction[] = [];
      for (const row of rowsRaw.slice(1)) {
        const coinId = read(row, 'coinId').trim().toLowerCase();
        const type = read(row, 'type').trim().toLowerCase() === 'sell' ? 'sell' : 'buy';
        const amount = Number(read(row, 'amount'));
        const priceUsd = Number(read(row, 'priceUsd'));
        if (!coinId || !(amount > 0) || !(priceUsd > 0)) continue;
        const atRaw = read(row, 'at');
        const at = Date.parse(atRaw);
        txs.push({
          id: `${coinId}-${at || Date.now()}-${txs.length}`,
          coinId,
          symbol: read(row, 'symbol') || coinId.slice(0, 4),
          name: read(row, 'name') || coinId,
          type,
          amount,
          priceUsd,
          feeUsd: Number(read(row, 'feeUsd')) || 0,
          at: Number.isFinite(at) ? at : Date.now(),
        });
      }
      if (txs.length === 0) throw new Error('Tidak ada transaksi valid');
      importTransactions(txs);
      setMsg(`${txs.length} transaksi diimpor.`);
    } catch (err) {
      setMsg(`Impor gagal: ${(err as Error).message}`);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">{t('portfolio.title')}</h1>
      {msg && <Card className="py-2 text-sm text-slate-300">{msg}</Card>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <SummaryCard label={t('portfolio.totalValue')} value={formatCurrency(totalValue, currency)} />
        <SummaryCard label={t('portfolio.totalCost')} value={formatCurrency(totalCost, currency)} />
        <SummaryCard label={t('portfolio.pnl')} value={formatCurrency(totalPnl, currency)} accent={totalPnl >= 0 ? 'up' : 'down'} sub={formatPercent(totalPnlPct)} />
        <SummaryCard label={t('portfolio.realized')} value={formatCurrency(realized, currency)} accent={realized >= 0 ? 'up' : 'down'} />
        <SummaryCard label={t('portfolio.assets')} value={String(rows.length)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 font-semibold">{t('portfolio.addHolding')}</div>
          <form onSubmit={submitBuy} className="flex flex-wrap gap-2">
            <input list="coin-options" placeholder="Coin id (e.g. bitcoin)" value={form.coinId} onChange={(e) => setForm({ ...form, coinId: e.target.value })} aria-label="ID koin" className="input" />
            <datalist id="coin-options">
              {(marketsQ.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.symbol})</option>
              ))}
            </datalist>
            <input type="number" step="any" min="0" placeholder={t('portfolio.amount')} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} aria-label={t('portfolio.amount')} className="input w-28" />
            <input type="number" step="any" min="0" placeholder={`${t('portfolio.buyPrice')} (${currency.toUpperCase()})`} value={form.buyPrice} onChange={(e) => setForm({ ...form, buyPrice: e.target.value })} aria-label={t('portfolio.buyPrice')} className="input w-40" />
            <button type="submit" className="btn-accent flex items-center gap-1"><Plus size={15} /> {t('common.add')}</button>
          </form>
          <p className="mt-2 text-[11px] text-slate-500">{t('portfolio.note')}</p>
        </Card>

        <Card>
          <div className="mb-3 font-semibold">{t('portfolio.sellHolding')}</div>
          <form onSubmit={submitSell} className="flex flex-wrap gap-2">
            <select value={sellForm.coinId} onChange={(e) => setSellForm({ ...sellForm, coinId: e.target.value })} className="input" aria-label="Pilih holding">
              <option value="">—</option>
              {holdings.map((h) => (
                <option key={h.coinId} value={h.coinId}>{h.name} ({h.amount})</option>
              ))}
            </select>
            <input type="number" step="any" min="0" placeholder="Qty" value={sellForm.amount} onChange={(e) => setSellForm({ ...sellForm, amount: e.target.value })} className="input w-24" aria-label="Jumlah jual" />
            <input type="number" step="any" min="0" placeholder={`${t('portfolio.sellPrice')} (${currency.toUpperCase()})`} value={sellForm.price} onChange={(e) => setSellForm({ ...sellForm, price: e.target.value })} className="input w-40" aria-label={t('portfolio.sellPrice')} />
            <input type="number" step="any" min="0" placeholder={t('portfolio.fee')} value={sellForm.fee} onChange={(e) => setSellForm({ ...sellForm, fee: e.target.value })} className="input w-24" aria-label={t('portfolio.fee')} />
            <button type="submit" className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:text-down">{t('portfolio.sellHolding')}</button>
          </form>
        </Card>
      </div>

      {marketsQ.isLoading && <Skeleton className="h-40" />}
      {rows.length === 0 && !marketsQ.isLoading && (
        <EmptyState title={t('portfolio.empty')} hint={t('portfolio.emptyHint')} />
      )}

      {rows.length > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <Card className="overflow-hidden p-0">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-500">
                  <tr className="border-b border-[var(--color-border)]">
                    <th className="px-3 py-2 font-normal">Aset</th>
                    <th className="px-3 py-2 text-right font-normal">Qty</th>
                    <th className="px-3 py-2 text-right font-normal">{t('common.price')}</th>
                    <th className="px-3 py-2 text-right font-normal">Value</th>
                    <th className="px-3 py-2 text-right font-normal">P&L</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.coinId} className="border-b border-[var(--color-border)]/50">
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <CoinAvatar src={r.image} name={r.name} size={20} />
                          <span className="font-medium">{r.name}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular">{r.amount}</td>
                      <td className="px-3 py-2 text-right tabular">{formatCurrency(r.price, currency)}</td>
                      <td className="px-3 py-2 text-right tabular">{formatCurrency(r.value, currency)}</td>
                      <td className={clsx('px-3 py-2 text-right tabular', classForChange(r.pnl))}>
                        {formatCurrency(r.pnl, currency)}
                        <div className="text-xs">{formatPercent(r.pnlPct)}</div>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button type="button" onClick={() => remove(r.coinId)} aria-label={`Hapus ${r.name}`} className="text-slate-500 hover:text-down"><Trash2 size={15} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button type="button" onClick={clear} className="w-full py-2 text-xs text-slate-500 hover:text-down">{t('portfolio.clearAll')}</button>
            </Card>

            <Card>
              <div className="mb-2 font-semibold">Alokasi</div>
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>
                      {pieData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v: number) => formatCurrency(v, currency)} contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 8 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 space-y-1 text-sm">
                {pieData.map((d, i) => (
                  <div key={d.name} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                    <span>{d.name}</span>
                    <span className="ml-auto text-slate-400">{totalValue > 0 ? ((d.value / totalValue) * 100).toFixed(1) : 0}%</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {benchmarkRows.length > 2 && (
            <Card>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-sm font-semibold">{t('portfolio.benchmark')}</span>
                <span className="text-[11px] text-slate-500">Approximation using current weights</span>
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={benchmarkRows}>
                  <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                  <XAxis dataKey="t" tickFormatter={(t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} fontSize={11} stroke="#64748b" />
                  <YAxis fontSize={11} stroke="#64748b" domain={['auto', 'auto']} width={44} />
                  <Tooltip labelFormatter={(v: number) => new Date(Number(v)).toLocaleDateString()} formatter={(v: number) => Number(v).toFixed(2)} contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 8 }} />
                  <Line type="monotone" dataKey="portfolio" name="Portfolio" stroke="#22d3ee" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="btc" name="BTC" stroke="#f59e0b" dot={false} strokeWidth={1.5} strokeDasharray="4 4" />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          )}
        </>
      )}

      {transactions.length > 0 && (
        <Card className="overflow-x-auto p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] px-4 py-3">
            <span className="text-sm font-semibold">{t('portfolio.history')}</span>
            <div className="ml-auto flex gap-1">
              <button type="button" onClick={exportTransactions} className="flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-xs hover:text-accent"><Download size={12} /> CSV</button>
              <label className="flex cursor-pointer items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-xs hover:text-accent">
                <Upload size={12} /> {t('portfolio.importCsv')}
                <input type="file" accept="text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
              </label>
            </div>
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr className="border-b border-[var(--color-border)]">
                <th className="px-3 py-2 font-normal">Date</th>
                <th className="px-3 py-2 font-normal">Coin</th>
                <th className="px-3 py-2 font-normal">Type</th>
                <th className="px-3 py-2 text-right font-normal">Qty</th>
                <th className="px-3 py-2 text-right font-normal">Price (USD)</th>
                <th className="px-3 py-2 text-right font-normal">Value</th>
              </tr>
            </thead>
            <tbody>
              {[...transactions].sort((a, b) => b.at - a.at).slice(0, 20).map((tx) => (
                <tr key={tx.id} className="border-b border-[var(--color-border)]/50">
                  <td className="px-3 py-1.5 text-slate-400">{new Date(tx.at).toLocaleDateString()}</td>
                  <td className="px-3 py-1.5">{tx.symbol.toUpperCase()}</td>
                  <td className={clsx('px-3 py-1.5 uppercase', tx.type === 'buy' ? 'text-up' : 'text-down')}>{tx.type}</td>
                  <td className="px-3 py-1.5 text-right tabular">{tx.amount}</td>
                  <td className="px-3 py-1.5 text-right tabular">{formatCurrency(tx.priceUsd * rate, currency)}</td>
                  <td className="px-3 py-1.5 text-right tabular">{formatCurrency(tx.priceUsd * tx.amount * rate, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

function SummaryCard({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: 'up' | 'down' }) {
  return (
    <Card>
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className={clsx('mt-1 text-lg font-semibold tabular', accent === 'up' && 'text-up', accent === 'down' && 'text-down')}>{value}</div>
      {sub && <div className={clsx('text-xs tabular', accent === 'up' ? 'text-up' : 'text-down')}>{sub}</div>}
    </Card>
  );
}
