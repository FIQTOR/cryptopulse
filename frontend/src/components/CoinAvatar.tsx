import { useEffect, useState } from 'react';
import { clsx } from 'clsx';

/**
 * Coin logo with a deterministic letter fallback — some failover sources
 * (e.g. CoinLore) do not provide icons.
 */
export function CoinAvatar({
  src,
  name,
  size = 24,
  className,
}: {
  src?: string;
  name: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <span
        aria-hidden
        className={clsx(
          'inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--color-surface-2)] text-[10px] font-bold uppercase text-accent',
          className,
        )}
        style={{ width: size, height: size }}
      >
        {name.slice(0, 2)}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className={clsx('shrink-0 rounded-full object-cover', className)}
      style={{ width: size, height: size }}
    />
  );
}
