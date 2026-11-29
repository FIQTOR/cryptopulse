import type { ReactNode } from 'react';
import { clsx } from 'clsx';

/**
 * Tiny, dependency-free renderer for the short Markdown the AI returns.
 * Supports headings, bullet/numbered lists, bold and paragraphs — no HTML
 * injection, because we never use dangerouslySetInnerHTML.
 */
function inline(text: string, keyPrefix: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-b${i}`} className="font-semibold text-[var(--color-text)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={`${keyPrefix}-t${i}`}>{part}</span>;
  });
}

export function MarkdownLite({ text, className }: { text: string; className?: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let list: string[] = [];

  const flushList = () => {
    if (!list.length) return;
    const items = list;
    list = [];
    blocks.push(
      <ul key={`ul-${blocks.length}`} className="my-2 list-disc space-y-1 pl-5">
        {items.map((item, i) => (
          <li key={`li-${blocks.length}-${i}`}>{inline(item, `li-${blocks.length}-${i}`)}</li>
        ))}
      </ul>,
    );
  };

  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) {
      flushList();
      return;
    }

    const bullet = line.match(/^[-*•]\s+(.*)$/) ?? line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet) {
      list.push(bullet[1]);
      return;
    }

    flushList();

    const heading = line.match(/^#{1,4}\s+(.*)$/);
    const boldOnly = line.match(/^\*\*([^*]+)\*\*:?$/);
    if (heading || boldOnly) {
      blocks.push(
        <h4 key={`h-${index}`} className="mt-3 first:mt-0 text-sm font-semibold text-accent">
          {heading ? heading[1] : boldOnly?.[1]}
        </h4>,
      );
      return;
    }

    blocks.push(
      <p key={`p-${index}`} className="my-1.5">
        {inline(line.replace(/^["“]|["”]$/g, ''), `p-${index}`)}
      </p>,
    );
  });

  flushList();

  return (
    <div className={clsx('text-sm leading-relaxed text-slate-300', className)}>{blocks}</div>
  );
}
