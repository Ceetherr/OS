import type { Database, SqlJsStatic } from 'sql.js';

export interface SqlQueryResult {
  columns: string[];
  values: unknown[][];
  rowCount: number;
  elapsedMs: number;
}

export interface SqlTableSchema {
  name: string;
  columns: Array<{ name: string; type: string; pk: boolean }>;
  rowCount: number;
}

let sqlJsPromise: Promise<SqlJsStatic> | null = null;
const activeDbs = new Map<string, Database>();
const seedSqlByPath = new Map<string, string>();

async function loadSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = import('sql.js').then((mod) => {
      const initSqlJs = mod.default;
      const base = import.meta.env.BASE_URL || './';
      const normalizedBase = base.endsWith('/') ? base : `${base}/`;
      return initSqlJs({
        locateFile: (file: string) => `${normalizedBase}${file}`,
      });
    });
  }
  return sqlJsPromise;
}

export async function ensureDatabase(dbPath: string, seedSql: string): Promise<Database> {
  seedSqlByPath.set(dbPath, seedSql);
  const existing = activeDbs.get(dbPath);
  if (existing) return existing;

  const SQL = await loadSqlJs();
  const db = new SQL.Database();
  db.run(seedSql);
  activeDbs.set(dbPath, db);
  return db;
}

export async function resetDatabase(dbPath: string): Promise<void> {
  const existing = activeDbs.get(dbPath);
  if (existing) {
    existing.close();
    activeDbs.delete(dbPath);
  }
  const seed = seedSqlByPath.get(dbPath);
  if (seed) {
    await ensureDatabase(dbPath, seed);
  }
}

export async function getDatabaseSchema(dbPath: string, seedSql: string): Promise<SqlTableSchema[]> {
  const db = await ensureDatabase(dbPath, seedSql);
  const tablesRes = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
  );
  if (!tablesRes[0]) return [];

  const schemas: SqlTableSchema[] = [];
  for (const row of tablesRes[0].values) {
    const tableName = String(row[0]);
    const infoRes = db.exec(`PRAGMA table_info("${tableName}");`);
    const countRes = db.exec(`SELECT COUNT(*) FROM "${tableName}";`);
    const rowCount = countRes[0] ? Number(countRes[0].values[0][0]) : 0;
    const columns = infoRes[0]
      ? infoRes[0].values.map((c) => ({
          name: String(c[1]),
          type: String(c[2] || 'TEXT'),
          pk: Number(c[5]) === 1,
        }))
      : [];
    schemas.push({ name: tableName, columns, rowCount });
  }
  return schemas;
}

export async function executeUserQuery(
  dbPath: string,
  seedSql: string,
  sql: string
): Promise<{ result: SqlQueryResult | null; explainPlan: string[]; error?: string }> {
  const db = await ensureDatabase(dbPath, seedSql);
  const start = performance.now();
  try {
    const trimmed = sql.trim();
    if (!trimmed) {
      return { result: null, explainPlan: [], error: 'Enter a SQL statement to execute.' };
    }

    const statements = trimmed
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    const lastStmt = statements[statements.length - 1];

    let explainPlan: string[] = [];
    if (/^(SELECT|WITH)\b/i.test(lastStmt)) {
      try {
        const planRes = db.exec(`EXPLAIN QUERY PLAN ${lastStmt};`);
        if (planRes[0]) {
          explainPlan = planRes[0].values.map((r) => String(r[3] ?? r.join(' | ')));
        }
      } catch {
        explainPlan = [];
      }
    }

    const resSets = db.exec(trimmed);
    const elapsedMs = Math.max(0.1, performance.now() - start);

    if (resSets.length === 0) {
      return {
        result: { columns: ['status'], values: [['Statement executed successfully (0 rows returned)']], rowCount: 0, elapsedMs },
        explainPlan,
      };
    }

    const last = resSets[resSets.length - 1];
    return {
      result: {
        columns: last.columns,
        values: last.values,
        rowCount: last.values.length,
        elapsedMs,
      },
      explainPlan,
    };
  } catch (err) {
    return {
      result: null,
      explainPlan: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function normalizeRows(values: unknown[][], orderMatters: boolean): string {
  const stringified = values.map((row) =>
    JSON.stringify(row.map((cell) => (cell === null || cell === undefined ? null : String(cell))))
  );
  if (!orderMatters) {
    stringified.sort();
  }
  return JSON.stringify(stringified);
}

export async function evaluateSqlResultRule(
  dbPath: string,
  seedSql: string,
  userSql: string,
  expectedSql: string,
  orderMatters = false
): Promise<boolean> {
  try {
    const SQL = await loadSqlJs();
    const isolated = new SQL.Database();
    isolated.run(seedSql);
    try {
      const expectedRes = isolated.exec(expectedSql);
      const userRes = isolated.exec(userSql);
      if (!expectedRes[0] || !userRes[0]) return false;
      const exp = expectedRes[0];
      const usr = userRes[0];
      if (exp.columns.length !== usr.columns.length) return false;
      // Compare column names case-insensitively
      for (let i = 0; i < exp.columns.length; i++) {
        if (exp.columns[i].toLowerCase() !== usr.columns[i].toLowerCase()) {
          return false;
        }
      }
      return normalizeRows(exp.values, orderMatters) === normalizeRows(usr.values, orderMatters);
    } finally {
      isolated.close();
    }
  } catch {
    return false;
  }
}

export async function evaluateSqlUsesIndexRule(
  dbPath: string,
  seedSql: string,
  targetQuery: string,
  tableName: string
): Promise<{ passed: boolean; planLines: string[] }> {
  try {
    const db = await ensureDatabase(dbPath, seedSql);
    const planRes = db.exec(`EXPLAIN QUERY PLAN ${targetQuery}`);
    if (!planRes[0]) return { passed: false, planLines: [] };
    const planLines = planRes[0].values.map((r) => String(r[3] ?? r.join(' ')));
    const combined = planLines.join(' ').toUpperCase();
    const upperTable = tableName.toUpperCase();
    const usesSearch =
      combined.includes(`SEARCH ${upperTable} USING INDEX`) ||
      combined.includes(`SEARCH TABLE ${upperTable} USING INDEX`);
    const hasScan =
      combined.includes(`SCAN ${upperTable}`) ||
      combined.includes(`SCAN TABLE ${upperTable}`);
    return {
      passed: usesSearch && !hasScan,
      planLines,
    };
  } catch {
    return { passed: false, planLines: [] };
  }
}
