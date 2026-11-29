import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Card, ErrorState, Skeleton } from '../components/ui';
import { timeAgo } from '../lib/format';
import { useT } from '../lib/i18n';
import type { NewsSentimentLabel } from '../lib/types';
import { clsx } from 'clsx';

type SentimentFilter = 'all' | NewsSentimentLabel;

const SENTIMENT_STYLE: Record<NewsSentimentLabel, string> = {
  bullish: 'border-up/40 bg-up/10 text-up',
  bearish: 'border-down/40 bg-down/10 text-down',
  neutral: 'border-[var(--color-border)] text-slate-400',
};

export function NewsPage() {
  const t = useT();
  const [sentiment, setSentiment] = useState<SentimentFilter>('all');
  const newsQ = useQuery({ queryKey: ['news'], queryFn: api.news, refetchInterval: 300_000 });

  const items = useMemo(() => {
    const all = newsQ.data ?? [];
    return sentiment === 'all' ? all : all.filter((n) => n.sentiment?.label === sentiment);
  }, [newsQ.data, sentiment]);

  if (newsQ.isLoading)
    return (
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-64" />
        ))}
      </div>
    );

  if (newsQ.isError) return <ErrorState message={(newsQ.error as Error).message} onRetry={() => newsQ.refetch()} />;

  const counts = (newsQ.data ?? []).reduce<Record<string, number>>((acc, n) => {
    const label = n.sentiment?.label ?? 'neutral';
    acc[label] = (acc[label] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">{t('news.title')}</h1>
        <div className="ml-auto flex flex-wrap gap-1">
          {(['all', 'bullish', 'bearish', 'neutral'] as SentimentFilter[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSentiment(s)}
              className={clsx(
                'rounded-lg border px-2.5 py-1 text-xs',
                sentiment === s
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-[var(--color-border)] text-slate-400 hover:text-slate-200',
              )}
            >
              {s === 'all'
                ? t('news.allNews')
                : `${t(s === 'bullish' ? 'news.bullish' : s === 'bearish' ? 'news.bearish' : 'news.neutral')}${
                    counts[s] ? ` (${counts[s]})` : ''
                  }`}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((n) => {
          const label = n.sentiment?.label ?? 'neutral';
          return (
            <a key={n.id} href={n.url} target="_blank" rel="noreferrer" className="group">
              <Card className="flex h-full flex-col gap-2 overflow-hidden p-0 transition group-hover:border-[var(--color-accent)]">
                {n.imageUrl && (
                  <img src={n.imageUrl} alt="" className="h-40 w-full object-cover" loading="lazy" />
                )}
                <div className="flex flex-1 flex-col p-4">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="text-accent">{n.source}</span>
                    <span>·</span>
                    <span>{timeAgo(n.publishedAt)}</span>
                    <span className={clsx('rounded border px-1.5 py-0.5 text-[10px] uppercase', SENTIMENT_STYLE[label])}>
                      {label}
                    </span>
                  </div>
                  <h3 className="font-medium leading-snug group-hover:text-accent">{n.title}</h3>
                  <p className="mt-2 line-clamp-3 text-sm text-slate-400">{n.body}</p>
                  {n.coins && n.coins.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {n.coins.slice(0, 4).map((coin) => (
                        <Link
                          key={coin}
                          to={`/coin/${coin}`}
                          onClick={(e) => e.stopPropagation()}
                          className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 text-[10px] uppercase text-slate-400 hover:text-accent"
                        >
                          {coin}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            </a>
          );
        })}
      </div>
      {items.length === 0 && (
        <Card className="py-8 text-center text-sm text-slate-500">{t('common.noData')}</Card>
      )}
    </div>
  );
}
