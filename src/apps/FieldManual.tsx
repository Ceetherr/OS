import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Search } from 'lucide-react';
import { useTraceOS } from '../engine/store';

function renderInlineCode(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((p, idx) => {
    if (p.startsWith('`') && p.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 t-text-mono"
          style={{
            backgroundColor: 'var(--t-code-bg)',
            color: 'var(--t-code-text)',
          }}
        >
          {p.slice(1, -1)}
        </code>
      );
    }
    if (p.startsWith('**') && p.endsWith('**')) {
      return (
        <strong key={idx} className="font-bold" style={{ color: 'var(--t-text)' }}>
          {p.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{p}</React.Fragment>;
  });
}

export function FieldManual({ initialPageId }: { initialPageId?: string }) {
  const { campaign, pushToast } = useTraceOS();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | 'cli' | 'hex' | 'sql' | 'net'>('all');
  const [selectedId, setSelectedId] = useState<string>(
    initialPageId || campaign.manualPages[0]?.id || ''
  );

  useEffect(() => {
    if (initialPageId) {
      setCategory('all');
      setSelectedId(initialPageId);
    }
  }, [initialPageId]);

  const filteredPages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaign.manualPages.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (!q) return true;
      return p.title.toLowerCase().includes(q) || p.markdown.toLowerCase().includes(q);
    });
  }, [campaign.manualPages, category, search]);

  const activePage =
    filteredPages.find((p) => p.id === selectedId) || filteredPages[0] || null;

  const renderMarkdown = (md: string) => {
    const lines = md.split('\n');
    const elements: React.ReactNode[] = [];
    let codeBlock: string[] | null = null;

    lines.forEach((line, idx) => {
      if (line.trim().startsWith('```')) {
        if (codeBlock === null) {
          codeBlock = [];
        } else {
          const codeText = codeBlock.join('\n');
          elements.push(
            <div key={`code-${idx}`} className="relative my-2.5">
              <pre
                className="p-3 border-2 t-text-mono overflow-x-auto"
                style={{
                  backgroundColor: 'var(--t-code-bg)',
                  borderColor: 'var(--t-code-border)',
                  color: 'var(--t-code-success)',
                }}
              >
                {codeText}
              </pre>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(codeText);
                  pushToast({ title: 'Copied Snippet', detail: 'Code snippet copied to clipboard.', tone: 'info' });
                }}
                title="Copy snippet"
                className="absolute top-2 right-2 p-1 t-btn"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          );
          codeBlock = null;
        }
        return;
      }

      if (codeBlock !== null) {
        codeBlock.push(line);
        return;
      }

      if (line.startsWith('### ')) {
        elements.push(
          <h4
            key={idx}
            className="t-heading-sm font-bold mt-4 mb-1.5"
            style={{ color: 'var(--t-accent-text)' }}
          >
            {line.slice(4)}
          </h4>
        );
      } else if (line.startsWith('- ')) {
        elements.push(
          <li
            key={idx}
            className="t-text-sm ml-4 list-disc leading-relaxed my-1"
            style={{ color: 'var(--t-text)' }}
          >
            {renderInlineCode(line.slice(2))}
          </li>
        );
      } else if (line.trim() === '') {
        elements.push(<div key={idx} className="h-2" />);
      } else {
        elements.push(
          <p key={idx} className="t-text-sm leading-relaxed" style={{ color: 'var(--t-text)' }}>
            {renderInlineCode(line)}
          </p>
        );
      }
    });

    return elements;
  };

  return (
    <div
      className="flex flex-col h-full"
      style={{ backgroundColor: 'var(--t-surface)', color: 'var(--t-text)' }}
    >
      {/* Search + Category Bar */}
      <div
        className="shrink-0 p-2.5 border-b-2 flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--t-surface-2)',
          borderColor: 'var(--t-border-active)',
        }}
      >
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--t-text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference docs..."
            className="w-full t-input pl-8 pr-2.5 py-1.5 t-text-xs outline-none"
          />
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              ['all', 'All'],
              ['cli', 'CLI & Git'],
              ['hex', 'Hex'],
              ['sql', 'SQL'],
              ['net', 'NetOps'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCategory(id)}
              className={`px-2.5 py-1 t-text-xs font-bold whitespace-nowrap shrink-0 ${
                category === id ? 't-btn-primary' : 't-btn'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split */}
      <div className="flex-1 min-h-0 flex">
        <aside
          className="w-72 shrink-0 border-r-2 p-2 overflow-y-auto space-y-1"
          style={{
            backgroundColor: 'var(--t-surface-3)',
            borderColor: 'var(--t-border)',
          }}
        >
          {filteredPages.map((p) => {
            const active = activePage?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className={`w-full text-left px-2.5 py-2 t-text-xs ${
                  active ? 't-btn-primary font-bold' : 't-btn font-medium'
                }`}
              >
                <div className="leading-snug">{p.title}</div>
                <div
                  className="t-text-xs mt-0.5 uppercase"
                  style={{ color: active ? 'var(--t-accent)' : 'var(--t-text-muted)' }}
                >
                  {p.category}
                </div>
              </button>
            );
          })}
        </aside>

        <div
          className="flex-1 min-w-0 overflow-y-auto p-5"
          style={{ backgroundColor: 'var(--t-surface-inset)' }}
        >
          {activePage ? (
            <article className="max-w-2xl">
              <div className="t-text-xs font-bold mb-1" style={{ color: 'var(--t-info)' }}>
                FieldManual · {activePage.category.toUpperCase()} Reference
              </div>
              <h2
                className="t-heading font-bold pb-3 mb-3 border-b-2"
                style={{ color: 'var(--t-text)', borderColor: 'var(--t-border)' }}
              >
                {activePage.title}
              </h2>
              <div>{renderMarkdown(activePage.markdown)}</div>
            </article>
          ) : (
            <p className="t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
              No reference topics matched your search.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
