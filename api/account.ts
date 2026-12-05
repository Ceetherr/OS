import { requireAuth } from './_lib/auth';
import { getSql, isDatabaseConfigured } from './_lib/db';
import { enforceRateLimit } from './_lib/rateLimit';

export async function DELETE(req: Request): Promise<Response> {
  if (!isDatabaseConfigured()) {
    return Response.json(
      { error: 'Cloud database is not configured.', code: 'DB_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const limited = await enforceRateLimit(req, {
    bucket: 'account_delete',
    userId: auth.user.id,
    limit: 5,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const sql = getSql();
  await sql`
    DELETE FROM campaign_saves
    WHERE user_id = ${auth.user.id}
  `;
  await sql`
    DELETE FROM user_profiles
    WHERE user_id = ${auth.user.id}
  `;

  return Response.json({ deleted: true });
}
