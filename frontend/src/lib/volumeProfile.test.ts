import { describe, expect, it } from 'vitest';
import { pointOfControl, volumeProfile } from './volumeProfile';

describe('volumeProfile', () => {
  it('bins volume by price and finds the point of control', () => {
    const profile = volumeProfile(
      [
        { price: 100, volume: 10 },
        { price: 101, volume: 50 },
        { price: 102, volume: 20 },
        { price: 103, volume: 5 },
      ],
      2,
    );
    expect(profile).toHaveLength(2);
    expect(profile[0].price).toBeLessThan(profile[1].price);
    const poc = pointOfControl(profile);
    expect(poc).not.toBeNull();
    expect(poc!.volume).toBe(60);
  });

  it('returns an empty profile for invalid or flat data', () => {
    expect(volumeProfile([], 10)).toEqual([]);
    expect(volumeProfile([{ price: 100, volume: 1 }, { price: 100, volume: 2 }], 5)).toEqual([]);
    expect(volumeProfile([{ price: 100, volume: 0 }], 5)).toEqual([]);
  });
});
