import { requireAuth, tryOptionalAuth } from './_lib/auth';
import { getSql, isDatabaseConfigured } from './_lib/db';
import { enforceRateLimit } from './_lib/rateLimit';
import { validateDisplayName } from './_lib/validation';

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function toProfileDto(row: Record<string, unknown>) {
  return {
    userId: String(row.user_id),
    displayName: String(row.display_name),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function GET(req: Request): Promise<Response> {
  if (!isDatabaseConfigured()) {
    return Response.json(
      { error: 'Cloud database is not configured.', code: 'DB_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const url = new URL(req.url);
  const checkHandle = url.searchParams.get('check');

  if (checkHandle !== null) {
    const caller = await tryOptionalAuth(req);
    const limited = await enforceRateLimit(req, {
      bucket: 'profile_check',
      userId: caller?.id,
      limit: 30,
      windowSeconds: 60,
    });
    if (limited) return limited;

    const validated = validateDisplayName(checkHandle);
    if (!validated.ok) {
      return Response.json({
        valid: false,
        available: false,
        error: validated.error,
      });
    }

    const sql = getSql();
    const rows = await sql`
      SELECT user_id
      FROM user_profiles
      WHERE display_name_lower = ${validated.normalized}
      LIMIT 1
    `;

    const existingOwner = rows[0]?.user_id ? String(rows[0].user_id) : null;
    const available = !existingOwner || (caller !== null && existingOwner === caller.id);
    return Response.json({
      valid: true,
      available,
      error: available ? undefined : 'That display name is already taken.',
    });
  }

  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const limited = await enforceRateLimit(req, {
    bucket: 'profile_get',
    userId: auth.user.id,
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const sql = getSql();
  const rows = await sql`
    SELECT user_id, display_name, created_at, updated_at
    FROM user_profiles
    WHERE user_id = ${auth.user.id}
    LIMIT 1
  `;

  return Response.json({
    profile: rows[0] ? toProfileDto(rows[0]) : null,
  });
}

export async function PUT(req: Request): Promise<Response> {
  if (!isDatabaseConfigured()) {
    return Response.json(
      { error: 'Cloud database is not configured.', code: 'DB_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const limited = await enforceRateLimit(req, {
    bucket: 'profile_put',
    userId: auth.user.id,
    limit: 10,
    windowSeconds: 60,
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const validated = validateDisplayName(body?.displayName);
  if (!validated.ok) {
    return Response.json({ error: validated.error }, { status: 400 });
  }

  const sql = getSql();
  try {
    const rows = await sql`
      INSERT INTO user_profiles (user_id, display_name, display_name_lower, created_at, updated_at)
      VALUES (${auth.user.id}, ${validated.displayName}, ${validated.normalized}, NOW(), NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        display_name = EXCLUDED.display_name,
        display_name_lower = EXCLUDED.display_name_lower,
        updated_at = NOW()
      RETURNING user_id, display_name, created_at, updated_at
    `;

    return Response.json({
      profile: rows[0]
        ? toProfileDto(rows[0])
        : {
            userId: auth.user.id,
            displayName: validated.displayName,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
    });
  } catch (err) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      return Response.json(
        { error: 'That display name is already taken.', code: 'DISPLAY_NAME_TAKEN' },
        { status: 409 }
      );
    }
    throw err;
  }
}

export const POST = PUT;
