/** Price-binned volume profile used by the chart's Volume Profile panel. */

export interface VolumeBin {
  price: number;
  volume: number;
}

export function volumeProfile(
  points: Array<{ price: number; volume: number }>,
  bins = 24,
): VolumeBin[] {
  const valid = points.filter(
    (p) => Number.isFinite(p.price) && p.price > 0 && Number.isFinite(p.volume) && p.volume > 0,
  );
  if (valid.length === 0 || bins < 1) return [];

  let min = Infinity;
  let max = -Infinity;
  for (const p of valid) {
    if (p.price < min) min = p.price;
    if (p.price > max) max = p.price;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];

  const size = (max - min) / bins;
  const sums = new Array<number>(bins).fill(0);
  for (const p of valid) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((p.price - min) / size)));
    sums[idx] += p.volume;
  }

  return sums.map((volume, i) => ({
    price: min + size * (i + 0.5),
    volume,
  }));
}

/** Point of control: the price bin with the most volume. */
export function pointOfControl(profile: VolumeBin[]): VolumeBin | null {
  if (profile.length === 0) return null;
  return profile.reduce((best, bin) => (bin.volume > best.volume ? bin : best), profile[0]);
}
