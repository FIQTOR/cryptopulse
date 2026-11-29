export interface IndicatorConfig {
  sma20: boolean;
  sma50: boolean;
  ema200: boolean;
  bollinger: boolean;
  volume: boolean;
  rsi: boolean;
  macd: boolean;
}

export const DEFAULT_INDICATORS: IndicatorConfig = {
  sma20: true,
  sma50: true,
  ema200: false,
  bollinger: false,
  volume: true,
  rsi: false,
  macd: false,
};

export interface IndicatorParams {
  smaFast: number;
  smaSlow: number;
  ema: number;
  bbPeriod: number;
  bbMult: number;
  rsi: number;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
}

export const DEFAULT_INDICATOR_PARAMS: IndicatorParams = {
  smaFast: 20,
  smaSlow: 50,
  ema: 200,
  bbPeriod: 20,
  bbMult: 2,
  rsi: 14,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
};

export function clampParam(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.floor(n), min), max);
}

export function normalizeIndicatorParams(input: unknown): IndicatorParams {
  const p = (input ?? {}) as Partial<IndicatorParams>;
  return {
    smaFast: clampParam(p.smaFast, DEFAULT_INDICATOR_PARAMS.smaFast, 2, 200),
    smaSlow: clampParam(p.smaSlow, DEFAULT_INDICATOR_PARAMS.smaSlow, 3, 400),
    ema: clampParam(p.ema, DEFAULT_INDICATOR_PARAMS.ema, 5, 400),
    bbPeriod: clampParam(p.bbPeriod, DEFAULT_INDICATOR_PARAMS.bbPeriod, 5, 100),
    bbMult: clampParam(p.bbMult, DEFAULT_INDICATOR_PARAMS.bbMult, 1, 5),
    rsi: clampParam(p.rsi, DEFAULT_INDICATOR_PARAMS.rsi, 2, 50),
    macdFast: clampParam(p.macdFast, DEFAULT_INDICATOR_PARAMS.macdFast, 2, 100),
    macdSlow: clampParam(p.macdSlow, DEFAULT_INDICATOR_PARAMS.macdSlow, 3, 200),
    macdSignal: clampParam(p.macdSignal, DEFAULT_INDICATOR_PARAMS.macdSignal, 2, 100),
  };
}
