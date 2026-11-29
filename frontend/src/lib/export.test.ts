import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from './export';

describe('CSV helpers', () => {
  it('quotes commas, quotes and newlines', () => {
    const csv = toCsv(
      [
        { name: 'Bitcoin, "BTC"', price: 100 },
        { name: 'Line\nbreak', price: 200 },
      ],
      ['name', 'price'],
    );
    expect(csv).toContain('"Bitcoin, ""BTC"""');
    expect(csv).toContain('"Line\nbreak"');
  });

  it('round-trips quoted cells', () => {
    const csv = 'coinId,type,amount\nbitcoin,buy,1.5\n"ethereum","sell","2,0"\n';
    expect(parseCsv(csv)).toEqual([
      ['coinId', 'type', 'amount'],
      ['bitcoin', 'buy', '1.5'],
      ['ethereum', 'sell', '2,0'],
    ]);
  });

  it('ignores blank lines', () => {
    expect(parseCsv('a,b\n\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});
