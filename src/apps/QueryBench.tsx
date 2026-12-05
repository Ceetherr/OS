import React, { useEffect, useRef, useState } from 'react';
import { History, Play, RotateCcw, Table2 } from 'lucide-react';
import { playAlertThud } from '../engine/audio';
import {
  executeUserQuery,
  getDatabaseSchema,
  resetDatabase,
  type SqlQueryResult,
  type SqlTableSchema,
} from '../engine/sql/client';
import { useTraceOS } from '../engine/store';

const DEFAULT_SQL_BY_DB: Record<string, string> = {
  '/opt/helios/audit.db':
    "SELECT employee_id, timestamp\nFROM access_logs\nWHERE location = 'SERVER_ROOM_B'\n  AND status = 'GRANTED'\n  AND timestamp BETWEEN '02:00:00' AND '03:00:00';",
  '/opt/helios/cache_audit.db':
    'SELECT id, shard_name, sync_status, bytes_transferred_mb, token_id\nFROM cache_shards;',
};

export function QueryBench({ initialSql }: { initialSql?: string }) {
  const { campaign, evaluateSqlSubmission, openApp, pushToast } = useTraceOS();
  const dbPath = Object.keys(campaign.databases)[0] || '/opt/helios/audit.db';
  const seedSql = campaign.databases[dbPath]?.seedSql || '';

  const [loading, setLoading] = useState(true);
  const [schemas, setSchemas] = useState<SqlTableSchema[]>([]);
  const [sql, setSql] = useState(
    initialSql || DEFAULT_SQL_BY_DB[dbPath] || "SELECT name FROM sqlite_master WHERE type = 'table';"
  );
  const [queryHistory, setQueryHistory] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'results' | 'plan'>('results');
  const [result, setResult] = useState<SqlQueryResult | null>(null);
  const [explainPlan, setExplainPlan] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (initialSql) {
      setSql(initialSql);
    }
  }, [initialSql]);

  useEffect(() => {
    setResult(null);
    setExplainPlan([]);
    setErrorMsg(null);
    if (!initialSql) {
      setSql(DEFAULT_SQL_BY_DB[dbPath] || "SELECT name FROM sqlite_master WHERE type = 'table';");
    }
  }, [dbPath, initialSql]);

  const refreshSchema = async () => {
    const s = await getDatabaseSchema(dbPath, seedSql);
    setSchemas(s);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getDatabaseSchema(dbPath, seedSql)
      .then((s) => {
        if (!alive) return;
        setSchemas(s);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed to initialize SQLite WASM');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [dbPath, seedSql]);

  const insertAtCursor = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setSql((prev) => (prev ? `${prev} ${token}` : token));
      return;
    }
    const start = el.selectionStart ?? sql.length;
    const end = el.selectionEnd ?? sql.length;
    const before = sql.slice(0, start);
    const after = sql.slice(end);
    const needsLeadingSpace = before.length > 0 && !/[\s(,.]$/.test(before);
    const inserted = (needsLeadingSpace ? ' ' : '') + token;
    const next = before + inserted + after;
    setSql(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + inserted.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleRun = async () => {
    if (running || loading) return;
    const trimmed = sql.trim();
    if (!trimmed) return;
    setRunning(true);
    setErrorMsg(null);
    setQueryHistory((prev) => [trimmed, ...prev.filter((q) => q !== trimmed)].slice(0, 10));
    try {
      const res = await executeUserQuery(dbPath, seedSql, sql);
      if (res.error) {
        setErrorMsg(res.error);
        setResult(null);
        setExplainPlan([]);
        playAlertThud();
      } else {
        setResult(res.result);
        setExplainPlan(res.explainPlan);
        await refreshSchema();
        await evaluateSqlSubmission(sql);
      }
    } finally {
      setRunning(false);
    }
  };

  const handleResetDb = async () => {
    await resetDatabase(dbPath);
    await refreshSchema();
    setResult(null);
    setExplainPlan([]);
    setErrorMsg(null);
    pushToast({
      title: 'Database Reset',
      detail: `${dbPath} restored to baseline snapshot.`,
      tone: 'info',
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleRun();
    }
  };

  return (
    <div
      className="flex flex-col h-full"
      style={{ backgroundColor: 'var(--t-surface)', color: 'var(--t-text)' }}
    >
      {/* Top Bar */}
      <div
        className="min-h-[42px] shrink-0 px-3 py-1.5 border-b-2 flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--t-surface-2)',
          borderColor: 'var(--t-border)',
        }}
      >
        <div className="flex items-center gap-2 t-text-xs truncate">
          <span className="font-semibold" style={{ color: 'var(--t-text-muted)' }}>
            Database:
          </span>
          <span className="t-text-mono font-bold" style={{ color: 'var(--t-accent-text)' }}>
            {dbPath}
          </span>
          {result && (
            <>
              <span style={{ color: 'var(--t-text-dim)' }}>·</span>
              <span className="t-text-mono" style={{ color: 'var(--t-text-muted)' }}>
                {result.rowCount} rows in {result.elapsedMs.toFixed(1)} ms
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {queryHistory.length > 0 && (
            <div className="flex items-center gap-1 t-input px-2 py-0.5">
              <History className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-text-muted)' }} />
              <select
                aria-label="Recent SQL queries"
                value=""
                onChange={(e) => {
                  if (e.target.value) setSql(e.target.value);
                }}
                className="bg-transparent t-text-xs font-medium outline-none max-w-[150px] truncate"
                style={{ color: 'var(--t-text)' }}
              >
                <option value="">History ({queryHistory.length})</option>
                {queryHistory.map((q, i) => (
                  <option key={i} value={q}>
                    {q.replace(/\s+/g, ' ').slice(0, 48)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            onClick={() => openApp('manual', { manualPageId: 'sql-ref' })}
            className="px-2.5 py-1 t-btn t-text-xs font-bold whitespace-nowrap shrink-0"
          >
            SQL Docs
          </button>
          <button
            type="button"
            onClick={handleResetDb}
            className="px-2.5 py-1 t-btn t-text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Reset DB</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={loading || running}
            className="px-3 py-1 t-btn-primary t-text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span>Run Query</span>
          </button>
        </div>
      </div>

      {/* Main Split: Schema Sidebar | Editor + Results */}
      <div className="flex-1 min-h-0 flex">
        {/* Schema Tree */}
        <aside
          className="w-64 shrink-0 border-r-2 overflow-y-auto p-3"
          style={{
            backgroundColor: 'var(--t-surface)',
            borderColor: 'var(--t-border)',
          }}
        >
          <div className="flex items-center justify-between gap-1 mb-2.5">
            <h3 className="t-text-xs font-bold">Tables &amp; Schema</h3>
            <span className="t-text-xs" style={{ color: 'var(--t-text-dim)' }}>
              Click col
            </span>
          </div>
          {loading ? (
            <div className="space-y-2 t-text-xs" style={{ color: 'var(--t-text-muted)' }}>
              <div className="h-5 t-bevel-inset" style={{ backgroundColor: 'var(--t-surface-inset)' }} />
              <div className="h-5 t-bevel-inset" style={{ backgroundColor: 'var(--t-surface-inset)' }} />
              <div className="h-5 t-bevel-inset" style={{ backgroundColor: 'var(--t-surface-inset)' }} />
            </div>
          ) : (
            <div className="space-y-3">
              {schemas.map((tbl) => (
                <div
                  key={tbl.name}
                  className="border-b-2 pb-2.5 last:border-b-0"
                  style={{ borderColor: 'var(--t-border-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => setSql(`SELECT * FROM ${tbl.name} LIMIT 25;`)}
                    className="w-full flex items-center justify-between text-left t-text-xs font-bold py-0.5 hover:underline"
                    style={{ color: 'var(--t-accent-text)' }}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Table2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-info)' }} />
                      <span className="truncate t-text-mono">{tbl.name}</span>
                    </span>
                    <span className="t-text-mono shrink-0" style={{ color: 'var(--t-text-muted)' }}>
                      {tbl.rowCount}
                    </span>
                  </button>
                  <div className="mt-1 pl-3 space-y-0.5">
                    {tbl.columns.map((col) => (
                      <button
                        key={col.name}
                        type="button"
                        onClick={() => insertAtCursor(col.name)}
                        title={`Insert ${col.name}`}
                        className="w-full flex items-center justify-between gap-2 text-left t-text-mono px-1.5 py-0.5 hover:bg-black/5 transition-colors"
                      >
                        <span
                          className="truncate font-semibold"
                          style={{ color: col.pk ? 'var(--t-warning)' : 'var(--t-text)' }}
                        >
                          {col.name}
                        </span>
                        <span className="shrink-0" style={{ color: 'var(--t-text-dim)' }}>
                          {col.pk ? `PK ${col.type}` : col.type}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Right: SQL Editor + Output Tabs */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* SQL Editor */}
          <div
            className="h-44 shrink-0 border-b-2 flex flex-col"
            style={{
              backgroundColor: 'var(--t-code-bg)',
              borderColor: 'var(--t-border)',
            }}
          >
            <textarea
              ref={textareaRef}
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={handleKeyDown}
              spellCheck={false}
              aria-label="SQL Query Editor"
              placeholder="Write SQL query here... (Ctrl+Enter to run)"
              className="flex-1 w-full p-3 bg-transparent t-text-mono-lg leading-relaxed outline-none resize-none"
              style={{ color: 'var(--t-code-body)' }}
            />
            <div
              className="px-3 py-1 border-t flex items-center justify-between t-text-xs"
              style={{
                backgroundColor: 'var(--t-surface-2)',
                borderColor: 'var(--t-border)',
                color: 'var(--t-text-muted)',
              }}
            >
              <span>Press Ctrl+Enter (or Cmd+Enter) to execute</span>
              <span className="t-text-mono font-bold">SQLite 3 WASM</span>
            </div>
          </div>

          {/* Results / Explain Tabs */}
          <div
            className="shrink-0 px-3 py-1.5 border-b-2 flex items-center gap-2"
            style={{
              backgroundColor: 'var(--t-surface-2)',
              borderColor: 'var(--t-border)',
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('results')}
              className={`px-3 py-1 t-text-xs font-bold whitespace-nowrap shrink-0 ${
                activeTab === 'results' ? 't-btn-primary' : 't-btn'
              }`}
            >
              Query Results
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('plan')}
              className={`px-3 py-1 t-text-xs font-bold whitespace-nowrap shrink-0 ${
                activeTab === 'plan' ? 't-btn-primary' : 't-btn'
              }`}
            >
              EXPLAIN QUERY PLAN
            </button>
          </div>

          {/* Output Body */}
          <div
            className="flex-1 min-h-0 overflow-auto p-3"
            style={{ backgroundColor: 'var(--t-surface)' }}
          >
            {errorMsg && (
              <div
                className="p-3 border-2 t-text-mono mb-3 font-bold"
                style={{
                  backgroundColor: 'var(--t-alert-bg)',
                  borderColor: 'var(--t-alert)',
                  color: 'var(--t-alert)',
                }}
              >
                SQL Error: {errorMsg}
              </div>
            )}

            {activeTab === 'results' && (
              <>
                {!result && !errorMsg && (
                  <div
                    className="t-text-sm py-8 text-center"
                    style={{ color: 'var(--t-text-muted)' }}
                  >
                    Run a SQL query or click any table on the left to inspect rows.
                  </div>
                )}
                {result && (
                  <div
                    className="overflow-auto t-bevel-inset"
                    style={{ backgroundColor: 'var(--t-surface-inset)' }}
                  >
                    <table className="w-full text-left border-collapse t-text-mono">
                      <thead
                        className="border-b-2 sticky top-0"
                        style={{
                          backgroundColor: 'var(--t-surface-2)',
                          borderColor: 'var(--t-border)',
                          color: 'var(--t-text)',
                        }}
                      >
                        <tr>
                          {result.columns.map((col, idx) => (
                            <th key={idx} className="px-3 py-1.5 font-bold whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.values.slice(0, 100).map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className="border-b hover:bg-black/5"
                            style={{ borderColor: 'var(--t-border-subtle)' }}
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3 py-1 whitespace-nowrap"
                                style={{ color: 'var(--t-text)' }}
                              >
                                {cell === null ? (
                                  <span className="italic font-bold" style={{ color: 'var(--t-warning)' }}>
                                    NULL
                                  </span>
                                ) : (
                                  String(cell)
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            {activeTab === 'plan' && (
              <div className="space-y-2">
                {explainPlan.length === 0 ? (
                  <div
                    className="t-text-sm py-8 text-center"
                    style={{ color: 'var(--t-text-muted)' }}
                  >
                    Execute a SELECT query to inspect its SQLite query execution plan.
                  </div>
                ) : (
                  explainPlan.map((line, i) => {
                    const isScan = /\bSCAN\b/i.test(line);
                    const isIndex = /\bUSING INDEX\b|\bUSING COVERING INDEX\b/i.test(line);
                    return (
                      <div
                        key={i}
                        className="p-3 border-2 t-text-mono flex items-center justify-between gap-3"
                        style={{
                          backgroundColor: isIndex
                            ? 'var(--t-success-bg)'
                            : isScan
                            ? 'var(--t-warning-bg)'
                            : 'var(--t-surface-inset)',
                          borderColor: isIndex
                            ? 'var(--t-success)'
                            : isScan
                            ? 'var(--t-warning)'
                            : 'var(--t-border)',
                          color: isIndex
                            ? 'var(--t-success)'
                            : isScan
                            ? 'var(--t-warning)'
                            : 'var(--t-text)',
                        }}
                      >
                        <span>{line}</span>
                        <span className="t-text-xs font-bold shrink-0">
                          {isIndex ? 'INDEXED SEARCH' : isScan ? 'FULL TABLE SCAN' : 'PLAN STEP'}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
