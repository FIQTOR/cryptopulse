import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart,
  type IChartApi,
  type UTCTimestamp,
  ColorType,
  LineStyle,
  CrosshairMode,
} from 'lightweight-charts';
import { Download, Maximize2, Minimize2, RotateCcw, Settings2 } from 'lucide-react';
import type { ChartPoint, ChartRange, ChartType, OhlcCandle } from '../lib/types';
import { useSettings } from '../lib/store';
import { sma, ema, bollinger, rsi, macd } from '../lib/indicators';
import type { IndicatorConfig, IndicatorParams } from '../lib/indicatorsConfig';
import { clsx } from 'clsx';

const RANGES: Array<{ key: ChartRange; label: string }> = [
  { key: '1', label: '1D' },
  { key: '7', label: '7D' },
  { key: '30', label: '1M' },
  { key: '90', label: '3M' },
  { key: '365', label: '1Y' },
  { key: 'max', label: 'ALL' },
];

const CHART_TYPES: Array<{ key: ChartType; label: string }> = [
  { key: 'area', label: 'Area' },
  { key: 'line', label: 'Line' },
  { key: 'candle', label: 'Candle' },
  { key: 'bar', label: 'Bar' },
];

const INDICATOR_TOGGLES: Array<{ key: keyof IndicatorConfig; label: string }> = [
  { key: 'sma20', label: 'SMA fast' },
  { key: 'sma50', label: 'SMA slow' },
  { key: 'ema200', label: 'EMA' },
  { key: 'bollinger', label: 'BB' },
  { key: 'volume', label: 'Vol' },
  { key: 'rsi', label: 'RSI' },
  { key: 'macd', label: 'MACD' },
];

type Colors = { text: string; grid: string; border: string; up: string; down: string };

function themeColors(theme: 'dark' | 'light'): Colors {
  return theme === 'light'
    ? { text: '#475569', grid: '#e2e8f0', border: '#d8e0ec', up: '#16a34a', down: '#dc2626' }
    : { text: '#94a3b8', grid: '#1a2233', border: '#24304a', up: '#22c55e', down: '#ef4444' };
}

function baseOptions(width: number, height: number, c: Colors) {
  return {
    width,
    height,
    layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: c.text },
    grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
    rightPriceScale: { borderColor: c.border },
    timeScale: { borderColor: c.border, timeVisible: true, secondsVisible: false },
    crosshair: { mode: CrosshairMode.Normal },
  };
}

function toLine(data: Array<{ t: number }>, series: Array<number | null>) {
  const seen = new Set<number>();
  const out: { time: UTCTimestamp; value: number }[] = [];
  for (let i = 0; i < data.length; i++) {
    const v = series[i];
    if (v == null) continue;
    const time = Math.floor(data[i].t / 1000) as UTCTimestamp;
    if (seen.has(time)) continue;
    seen.add(time);
    out.push({ time, value: v });
  }
  return out;
}

export function PriceChart({
  data,
  candles,
  indicators,
  onToggleIndicator,
  range,
  onRangeChange,
  chartType,
  onChartTypeChange,
  params,
  onParamsChange,
  priceLevels = [],
  height = 380,
  showToolbar = true,
  compact = false,
}: {
  data: ChartPoint[];
  candles: OhlcCandle[] | null;
  indicators: IndicatorConfig;
  onToggleIndicator: (key: keyof IndicatorConfig) => void;
  range: ChartRange;
  onRangeChange: (r: ChartRange) => void;
  chartType: ChartType;
  onChartTypeChange: (t: ChartType) => void;
  params: IndicatorParams;
  onParamsChange?: (patch: Partial<IndicatorParams>) => void;
  priceLevels?: number[];
  height?: number;
  showToolbar?: boolean;
  /** Simple mode: hide expert indicator toggles. */
  compact?: boolean;
}) {
  const theme = useSettings((s) => s.theme);
  const c = themeColors(theme);
  const [fullscreen, setFullscreen] = useState(false);
  const [showParams, setShowParams] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const priceRef = useRef<HTMLDivElement>(null);
  const volRef = useRef<HTMLDivElement>(null);
  const rsiRef = useRef<HTMLDivElement>(null);
  const macdRef = useRef<HTMLDivElement>(null);
  const priceChartRef = useRef<IChartApi | null>(null);

  const showVolume = indicators.volume;
  const showRsi = indicators.rsi;
  const showMacd = indicators.macd;
  const useCandles =
    (chartType === 'candle' || chartType === 'bar') && Boolean(candles && candles.length > 0);

  // Candles can have a coarser interval than the line series (e.g. 4h vs 1h).
  // Plotting both on one time scale gives each candle a single hourly slot,
  // which leaves large gaps between them. In candle mode every series
  // (price fallback, overlays, RSI/MACD, volume) uses the candle timestamps.
  const series = useMemo(
    () =>
      useCandles && candles
        ? candles.map((k) => ({ t: k.t, price: k.c, volume: k.v }))
        : data,
    [useCandles, candles, data],
  );
  const prices = useMemo(() => series.map((d) => d.price), [series]);
  const ind = useMemo(
    () => ({
      smaFast: sma(prices, params.smaFast),
      smaSlow: sma(prices, params.smaSlow),
      ema: ema(prices, params.ema),
      bb: bollinger(prices, params.bbPeriod, params.bbMult),
      rsi: rsi(prices, params.rsi),
      macd: macd(prices, params.macdFast, params.macdSlow, params.macdSignal),
    }),
    [prices, params],
  );

  // --- Price chart (overlays + optional candles + price levels) ---
  useEffect(() => {
    if (!priceRef.current) return;
    const chart = createChart(priceRef.current, baseOptions(priceRef.current.clientWidth, height, c));
    priceChartRef.current = chart;

    if (useCandles && candles) {
      const candleSeries =
        chartType === 'bar'
          ? chart.addBarSeries({ upColor: c.up, downColor: c.down, thinBars: false })
          : chart.addCandlestickSeries({ upColor: c.up, downColor: c.down, borderVisible: false });
      const seen = new Set<number>();
      candleSeries.setData(
        candles
          .map((k) => ({
            time: Math.floor(k.t / 1000) as UTCTimestamp,
            open: k.o,
            high: k.h,
            low: k.l,
            close: k.c,
          }))
          .filter((p) => {
            const t = p.time as unknown as number;
            if (seen.has(t)) return false;
            seen.add(t);
            return true;
          }),
      );
    } else {
      const priceSeries =
        chartType === 'line'
          ? chart.addLineSeries({ color: '#22d3ee', lineWidth: 2 })
          : chart.addAreaSeries({
              lineColor: '#22d3ee',
              topColor: 'rgba(34,211,238,0.35)',
              bottomColor: 'rgba(34,211,238,0.02)',
              lineWidth: 2,
            });
      priceSeries.setData(toLine(series, prices));
    }

    // Horizontal price levels (the lightweight "drawing" tool).
    if (priceLevels.length > 0) {
      const levelSeries = chart.addLineSeries({
        color: 'rgba(245,158,11,0.01)',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      for (const price of priceLevels) {
        levelSeries.createPriceLine({
          price,
          color: '#f59e0b',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'level',
        });
      }
    }

    const addLine = (values: Array<number | null>, color: string, width = 1, dashed = false) => {
      const s = chart.addLineSeries({
        color,
        lineWidth: width as 1 | 2 | 3 | 4,
        lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      s.setData(toLine(series, values));
    };
    if (indicators.bollinger) {
      addLine(ind.bb.upper, '#a78bfa');
      addLine(ind.bb.middle, '#a78bfa', 1, true);
      addLine(ind.bb.lower, '#a78bfa');
    }
    if (indicators.sma20) addLine(ind.smaFast, '#f59e0b');
    if (indicators.sma50) addLine(ind.smaSlow, '#3b82f6');
    if (indicators.ema200) addLine(ind.ema, '#ec4899', 2);

    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      if (priceRef.current) chart.applyOptions({ width: priceRef.current.clientWidth });
    });
    ro.observe(priceRef.current);

    return () => {
      ro.disconnect();
      chart.remove();
      priceChartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, candles, indicators, chartType, useCandles, height, theme, ind, prices, priceLevels, params]);

  // --- Volume pane ---
  useEffect(() => {
    if (!showVolume || !volRef.current) return;
    const chart = createChart(volRef.current, baseOptions(volRef.current.clientWidth, 92, c));
    const hist = chart.addHistogramSeries({ priceFormat: { type: 'volume' } });
    hist.setData(
      series.map((d) => ({
        time: Math.floor(d.t / 1000) as UTCTimestamp,
        value: d.volume,
        color: 'rgba(34,211,238,0.45)',
      })),
    );
    chart.timeScale().fitContent();
    const ro = new ResizeObserver(() => {
      if (volRef.current) chart.applyOptions({ width: volRef.current.clientWidth });
    });
    ro.observe(volRef.current);
    return () => {
      ro.disconnect();
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, showVolume, theme]);

  // --- RSI pane ---
  useEffect(() => {
    if (!showRsi || !rsiRef.current) return;
    const chart = createChart(rsiRef.current, baseOptions(rsiRef.current.clientWidth, 120, c));
    const line = chart.addLineSeries({ color: '#eab308', lineWidth: 2, priceLineVisible: false });
    line.setData(toLine(series, ind.rsi));
    line.createPriceLine({ price: 70, color: c.down, lineStyle: LineStyle.Dashed, title: '70' });
    line.createPriceLine({ price: 30, color: c.up, lineStyle: LineStyle.Dashed, title: '30' });
    chart.timeScale().fitContent();
    const ro = new ResizeObserver(() => {
      if (rsiRef.current) chart.applyOptions({ width: rsiRef.current.clientWidth });
    });
    ro.observe(rsiRef.current);
    return () => {
      ro.disconnect();
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, showRsi, theme, ind]);

  // --- MACD pane ---
  useEffect(() => {
    if (!showMacd || !macdRef.current) return;
    const chart = createChart(macdRef.current, baseOptions(macdRef.current.clientWidth, 120, c));
    const hist = chart.addHistogramSeries({ priceLineVisible: false });
    hist.setData(
      toLine(series, ind.macd.histogram).map((p) => ({
        ...p,
        color: p.value >= 0 ? 'rgba(34,197,94,0.6)' : 'rgba(239,68,68,0.6)',
      })),
    );
    const macdLine = chart.addLineSeries({ color: '#22d3ee', lineWidth: 1, priceLineVisible: false });
    macdLine.setData(toLine(series, ind.macd.macd));
    const signalLine = chart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false });
    signalLine.setData(toLine(series, ind.macd.signal));
    chart.timeScale().fitContent();
    const ro = new ResizeObserver(() => {
      if (macdRef.current) chart.applyOptions({ width: macdRef.current.clientWidth });
    });
    ro.observe(macdRef.current);
    return () => {
      ro.disconnect();
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, showMacd, theme, ind]);

  const resetZoom = () => priceChartRef.current?.timeScale().fitContent();

  const exportPng = () => {
    const canvas = priceChartRef.current?.takeScreenshot();
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = 'cryptopulse-chart.png';
    a.click();
  };

  return (
    <div
      ref={wrapRef}
      className={clsx(
        'space-y-2',
        fullscreen && 'fixed inset-0 z-50 overflow-auto bg-[var(--color-bg)] p-4',
      )}
    >
      {showToolbar && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-[var(--color-border)] p-0.5">
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  onClick={() => onRangeChange(r.key)}
                  className={clsx(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition',
                    range === r.key ? 'bg-accent text-black' : 'text-slate-400 hover:text-slate-200',
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <div className="flex rounded-lg border border-[var(--color-border)] p-0.5">
              {CHART_TYPES.map((t) => (
                <button
                  key={t.key}
                  onClick={() => onChartTypeChange(t.key)}
                  className={clsx(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition',
                    chartType === t.key ? 'bg-accent text-black' : 'text-slate-400 hover:text-slate-200',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {!compact && (
              <div className="flex flex-wrap gap-1">
                {INDICATOR_TOGGLES.map((t) => (
                  <button
                    key={t.key}
                    onClick={() => onToggleIndicator(t.key)}
                    aria-pressed={indicators[t.key]}
                    className={clsx(
                      'rounded-lg px-2 py-1 text-xs font-medium transition',
                      indicators[t.key]
                        ? 'bg-[var(--color-surface-2)] text-accent'
                        : 'text-slate-500 hover:text-slate-300',
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            <div className="ml-auto flex gap-1">
              {onParamsChange && (
                <button
                  onClick={() => setShowParams((v) => !v)}
                  title="Indicator periods"
                  aria-label="Indicator periods"
                  className={clsx('rounded-lg p-1.5', showParams ? 'text-accent' : 'text-slate-400 hover:text-slate-200')}
                >
                  <Settings2 size={14} />
                </button>
              )}
              <button onClick={resetZoom} title="Reset zoom" aria-label="Reset zoom grafik" className="rounded-lg p-1.5 text-slate-400 hover:text-slate-200">
                <RotateCcw size={14} />
              </button>
              <button onClick={exportPng} title="Export PNG" aria-label="Export chart PNG" className="rounded-lg p-1.5 text-slate-400 hover:text-slate-200">
                <Download size={14} />
              </button>
              <button
                onClick={() => setFullscreen((f) => !f)}
                title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                aria-label={fullscreen ? 'Keluar dari layar penuh' : 'Layar penuh'}
                className="rounded-lg p-1.5 text-slate-400 hover:text-slate-200"
              >
                {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            </div>
          </div>

          {showParams && onParamsChange && (
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-2 sm:grid-cols-3 lg:grid-cols-5">
              {(
                [
                  ['smaFast', 'SMA fast', 2, 200],
                  ['smaSlow', 'SMA slow', 3, 400],
                  ['ema', 'EMA', 5, 400],
                  ['bbPeriod', 'BB period', 5, 100],
                  ['bbMult', 'BB mult', 1, 5],
                  ['rsi', 'RSI', 2, 50],
                  ['macdFast', 'MACD fast', 2, 100],
                  ['macdSlow', 'MACD slow', 3, 200],
                  ['macdSignal', 'MACD signal', 2, 100],
                ] as const
              ).map(([key, label, min, max]) => (
                <label key={key} className="text-[10px] uppercase text-slate-500">
                  <span className="mb-0.5 block">{label}</span>
                  <input
                    type="number"
                    min={min}
                    max={max}
                    value={params[key]}
                    onChange={(e) => onParamsChange({ [key]: Number(e.target.value) })}
                    className="input w-full py-1 text-xs"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      <div ref={priceRef} className="w-full" style={{ height: fullscreen ? '60vh' : height }} />
      {showVolume && (
        <div>
          <div className="px-1 text-xs text-slate-500">Volume</div>
          <div ref={volRef} className="w-full" style={{ height: 92 }} />
        </div>
      )}
      {showRsi && (
        <div>
          <div className="px-1 text-xs text-slate-500">RSI ({params.rsi})</div>
          <div ref={rsiRef} className="w-full" style={{ height: 120 }} />
        </div>
      )}
      {showMacd && (
        <div>
          <div className="flex items-center gap-3 px-1 text-xs text-slate-500">
            <span>MACD ({params.macdFast}, {params.macdSlow}, {params.macdSignal})</span>
            <Legend color="#22d3ee" label="MACD" />
            <Legend color="#f59e0b" label="Signal" />
          </div>
          <div ref={macdRef} className="w-full" style={{ height: 120 }} />
        </div>
      )}
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1 text-slate-400">
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}
