import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, BrainCircuit, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { clsx } from 'clsx';
import { api } from '../lib/api';
import type { AiResult, Currency } from '../lib/types';
import { Card } from './ui';
import { MarkdownLite } from './MarkdownLite';

const COIN_PRESETS = ['Ringkas risiko utama', 'Jelaskan volatilitas 30 hari', 'Apa yang perlu dipantau?'];

/**
 * Optional AI analysis (Gemini). The whole feature disappears when the backend
 * has no GEMINI_API_KEY / AI_ENABLED=false, so the app stays fully usable free.
 */
export function AiPanel({
  coinId,
  currency,
  variant = 'coin',
  compact = false,
}: {
  coinId?: string;
  currency: Currency;
  variant?: 'coin' | 'brief';
  compact?: boolean;
}) {
  const [question, setQuestion] = useState('');
  const [lang, setLang] = useState<'id' | 'en'>('id');

  const statusQ = useQuery({
    queryKey: ['ai', 'status'],
    queryFn: ({ signal }) => api.aiStatus({ signal }),
    staleTime: 5 * 60_000,
    retry: 0,
  });

  const mutation = useMutation<AiResult, Error, void>({
    mutationFn: () =>
      variant === 'coin' && coinId
        ? api.aiAnalyze({ coinId, currency, question: question.trim() || undefined, lang })
        : api.aiBrief(currency, lang),
  });

  if (statusQ.isLoading || statusQ.isError || !statusQ.data?.enabled) return null;

  const disabled = mutation.isPending || (variant === 'coin' && !coinId);

  return (
    <Card className={clsx('space-y-3', compact && 'p-3')}>
      <div className="flex flex-wrap items-center gap-2">
        <BrainCircuit size={16} className="text-accent" aria-hidden />
        <span className="font-semibold">AI Insight</span>
        <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] text-slate-400">
          {statusQ.data.model}
        </span>
        <div className="ml-auto flex rounded-lg border border-[var(--color-border)] p-0.5 text-[11px]">
          {(['id', 'en'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLang(l)}
              aria-pressed={lang === l}
              className={clsx(
                'rounded-md px-2 py-0.5 uppercase',
                lang === l ? 'bg-accent text-black' : 'text-slate-400 hover:text-slate-200',
              )}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {variant === 'coin' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {COIN_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setQuestion(preset)}
                className="rounded-full border border-[var(--color-border)] px-2.5 py-1 text-[11px] text-slate-400 transition hover:border-accent hover:text-accent"
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={600}
              placeholder="Tanya sesuatu tentang data koin ini… (opsional)"
              aria-label="Pertanyaan untuk AI"
              className="input flex-1"
            />
            <button
              type="button"
              onClick={() => mutation.mutate()}
              disabled={disabled}
              className="btn-accent flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {mutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {mutation.isPending ? 'Menganalisis…' : 'Analisis'}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => mutation.mutate()}
          disabled={disabled}
          className="btn-accent flex items-center gap-1.5 disabled:opacity-50"
        >
          {mutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {mutation.isPending ? 'Menyusun ringkasan…' : 'Buat ringkasan pasar'}
        </button>
      )}

      {mutation.isError && (
        <div className="flex items-start gap-2 rounded-lg border border-down/30 bg-down/10 p-2 text-xs text-down">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <div className="flex-1">
            {mutation.error.message}
            <button
              type="button"
              onClick={() => mutation.mutate()}
              className="ml-1 inline-flex items-center gap-0.5 underline"
            >
              <RefreshCw size={10} /> coba lagi
            </button>
          </div>
        </div>
      )}

      {mutation.isPending && (
        <div className="space-y-2" aria-hidden>
          <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--color-surface-2)]" />
          <div className="h-3 w-full animate-pulse rounded bg-[var(--color-surface-2)]" />
          <div className="h-3 w-5/6 animate-pulse rounded bg-[var(--color-surface-2)]" />
        </div>
      )}

      {mutation.data && (
        <div aria-live="polite" className="space-y-2">
          <MarkdownLite text={mutation.data.text} />
          <div className="border-t border-[var(--color-border)] pt-2 text-[11px] text-slate-500">
            Dihasilkan {new Date(mutation.data.generatedAt).toLocaleTimeString()} ·{' '}
            {mutation.data.model} · Analisis data, bukan saran investasi.
          </div>
        </div>
      )}

      {!mutation.data && !mutation.isPending && !mutation.isError && (
        <p className="text-xs text-slate-500">
          AI merangkum harga, volatilitas, drawdown, sentimen, dan berita dari data di halaman
          ini. Bukan saran jual/beli.
        </p>
      )}
    </Card>
  );
}
