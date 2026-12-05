import { neon } from '@neondatabase/serverless';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SqlRow = any;

export type SqlExecutor = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<SqlRow[]>;

let testSqlExecutor: SqlExecutor | null = null;
let cachedConnString: string | null = null;
let cachedNeonExecutor: SqlExecutor | null = null;

export function setSqlExecutorForTests(executor: SqlExecutor | null): void {
  testSqlExecutor = executor;
}

export function getSql(): SqlExecutor {
  if (testSqlExecutor) {
    return testSqlExecutor;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }

  if (!cachedNeonExecutor || cachedConnString !== databaseUrl) {
    const client = neon(databaseUrl);
    cachedConnString = databaseUrl;
    cachedNeonExecutor = (strings: TemplateStringsArray, ...values: unknown[]) =>
      client(strings, ...values) as Promise<SqlRow[]>;
  }

  return cachedNeonExecutor;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(testSqlExecutor || process.env.DATABASE_URL?.trim());
}
