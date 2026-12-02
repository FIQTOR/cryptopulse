import { clsx } from 'clsx';
import { GraduationCap, LineChart } from 'lucide-react';
import { useSettings } from '../lib/store';

/** Simple = guided essentials; Advanced = indicators, order book, extra metrics. */
export function ModeToggle() {
  const mode = useSettings((s) => s.mode);
  const setMode = useSettings((s) => s.setMode);

  return (
    <div
      role="group"
      aria-label="Tingkat detail tampilan"
      className="flex rounded-lg border border-[var(--color-border)] p-0.5 text-xs"
    >
      <button
        type="button"
        onClick={() => setMode('simple')}
        aria-pressed={mode === 'simple'}
        title="Mode simpel: hanya data penting"
        className={clsx(
          'flex items-center gap-1 rounded-md px-2 py-1 transition',
          mode === 'simple' ? 'bg-accent text-white' : 'text-slate-400 hover:text-slate-200',
        )}
      >
        <GraduationCap size={13} />
        <span className="hidden sm:inline">Simple</span>
      </button>
      <button
        type="button"
        onClick={() => setMode('advanced')}
        aria-pressed={mode === 'advanced'}
        title="Mode lanjutan: indikator, order book, metrik lengkap"
        className={clsx(
          'flex items-center gap-1 rounded-md px-2 py-1 transition',
          mode === 'advanced' ? 'bg-accent text-white' : 'text-slate-400 hover:text-slate-200',
        )}
      >
        <LineChart size={13} />
        <span className="hidden sm:inline">Advanced</span>
      </button>
    </div>
  );
}
