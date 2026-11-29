import { describe, expect, it } from 'vitest';
import { alertPriceInCurrency, isAlertHit } from './alerts';

const rates = { usd: 1, idr: 16_000, eur: 0.9 };
const base = { triggered: false, direction: 'above' as const };

describe('alert currency conversion', () => {
  it('scales a USDT tick into the alert currency', () => {
    expect(alertPriceInCurrency({ currency: 'idr' }, 60_000, rates)).toBe(960_000_000);
    expect(alertPriceInCurrency({ currency: 'eur' }, 60_000, rates)).toBe(54_000);
    expect(alertPriceInCurrency({}, 60_000, rates)).toBe(60_000);
  });

  it('fires an IDR alert only after the converted price crosses it', () => {
    const alert = { ...base, currency: 'idr' as const, target: 1_000_000_000 };

    expect(isAlertHit(alert, 60_000, rates)).toBe(false); // 960M < 1B
    expect(isAlertHit(alert, 65_000, rates)).toBe(true); // 1.04B >= 1B
  });

  it('supports below alerts and legacy USD alerts', () => {
    expect(
      isAlertHit({ ...base, direction: 'below', target: 60_000 }, 59_999, rates),
    ).toBe(true);
    expect(isAlertHit({ ...base, target: 60_000, currency: 'usd' }, 60_000, rates)).toBe(true);
  });

  it('never re-fires an already triggered alert', () => {
    expect(
      isAlertHit({ ...base, triggered: true, target: 1, currency: 'usd' }, 100, rates),
    ).toBe(false);
  });
});
