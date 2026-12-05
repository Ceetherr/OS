import { getSql, isDatabaseConfigured } from './db';

const memoryBuckets = new Map<string, { windowStartMs: number; count: number }>();

export function resetMemoryRateLimitsForTests(): void {
  memoryBuckets.clear();
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  return 'anonymous';
}

function checkMemoryRateLimit(
  bucketKey: string,
  limit: number,
  windowSeconds: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const prev = memoryBuckets.get(bucketKey);

  if (!prev || now - prev.windowStartMs >= windowMs) {
    memoryBuckets.set(bucketKey, { windowStartMs: now, count: 1 });
    return { allowed: true, retryAfterSeconds: windowSeconds };
  }

  prev.count += 1;
  if (prev.count > limit) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((prev.windowStartMs + windowMs - now) / 1000)
    );
    return { allowed: false, retryAfterSeconds };
  }

  return { allowed: true, retryAfterSeconds: windowSeconds };
}

export async function enforceRateLimit(
  req: Request,
  opts: {
    bucket: string;
    userId?: string;
    limit: number;
    windowSeconds: number;
  }
): Promise<Response | null> {
  const subject = opts.userId ? `u:${opts.userId}` : `ip:${getClientIp(req)}`;
  const bucketKey = `${opts.bucket}:${subject}`;

  let count = 0;
  let retryAfterSeconds = opts.windowSeconds;

  if (isDatabaseConfigured()) {
    try {
      const sql = getSql();
      const rows = await sql`
        INSERT INTO api_rate_limits (bucket_key, window_start, request_count)
        VALUES (${bucketKey}, NOW(), 1)
        ON CONFLICT (bucket_key) DO UPDATE SET
          request_count = CASE
            WHEN EXTRACT(EPOCH FROM (NOW() - api_rate_limits.window_start)) >= ${opts.windowSeconds}
            THEN 1
            ELSE api_rate_limits.request_count + 1
          END,
          window_start = CASE
            WHEN EXTRACT(EPOCH FROM (NOW() - api_rate_limits.window_start)) >= ${opts.windowSeconds}
            THEN NOW()
            ELSE api_rate_limits.window_start
          END
        RETURNING
          request_count,
          GREATEST(1, CEIL(${opts.windowSeconds} - EXTRACT(EPOCH FROM (NOW() - window_start))))::int AS reset_seconds
      `;
      const row = rows[0];
      if (row) {
        count = Number(row.request_count) || 0;
        retryAfterSeconds = Math.max(1, Number(row.reset_seconds) || opts.windowSeconds);
      }
    } catch {
      const fallback = checkMemoryRateLimit(bucketKey, opts.limit, opts.windowSeconds);
      if (!fallback.allowed) {
        return Response.json(
          {
            error: 'Rate limit exceeded. Please wait before retrying.',
            code: 'RATE_LIMITED',
            retryAfterSeconds: fallback.retryAfterSeconds,
          },
          {
            status: 429,
            headers: { 'Retry-After': String(fallback.retryAfterSeconds) },
          }
        );
      }
      return null;
    }
  } else {
    const fallback = checkMemoryRateLimit(bucketKey, opts.limit, opts.windowSeconds);
    if (!fallback.allowed) {
      return Response.json(
        {
          error: 'Rate limit exceeded. Please wait before retrying.',
          code: 'RATE_LIMITED',
          retryAfterSeconds: fallback.retryAfterSeconds,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(fallback.retryAfterSeconds) },
        }
      );
    }
    return null;
  }

  if (count > opts.limit) {
    return Response.json(
      {
        error: 'Rate limit exceeded. Please wait before retrying.',
        code: 'RATE_LIMITED',
        retryAfterSeconds,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfterSeconds) },
      }
    );
  }

  return null;
}
