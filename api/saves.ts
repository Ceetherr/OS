import { requireAuth } from './_lib/auth';
import { getSql, isDatabaseConfigured, type SqlExecutor, type SqlRow } from './_lib/db';
import { enforceRateLimit } from './_lib/rateLimit';
import {
  type SanitizedPersistedSave,
  validateCampaignId,
  validatePersistedSave,
} from './_lib/validation';

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function toSaveDto(row: SqlRow) {
  const rawPayload =
    typeof row.payload === 'string'
      ? (JSON.parse(row.payload) as SanitizedPersistedSave)
      : (row.payload as SanitizedPersistedSave);
  return {
    campaignId: String(row.campaign_id),
    payload: rawPayload,
    solvedCount: Number(row.solved_count) || 0,
    revision: Number(row.revision) || 1,
    updatedAt: toIso(row.updated_at),
  };
}

async function upsertCampaignSave(
  sql: SqlExecutor,
  userId: string,
  campaignId: string,
  save: SanitizedPersistedSave,
  solvedCount: number,
  expectedRevision: number | null,
  force: boolean
): Promise<
  | { ok: true; save: ReturnType<typeof toSaveDto> }
  | { ok: false; cloudSave: ReturnType<typeof toSaveDto> }
> {
  const payloadJson = JSON.stringify(save);

  if (force) {
    const rows = await sql`
      INSERT INTO campaign_saves (user_id, campaign_id, payload, solved_count, revision, updated_at)
      VALUES (${userId}, ${campaignId}, ${payloadJson}::jsonb, ${solvedCount}, 1, NOW())
      ON CONFLICT (user_id, campaign_id) DO UPDATE SET
        payload = EXCLUDED.payload,
        solved_count = EXCLUDED.solved_count,
        revision = campaign_saves.revision + 1,
        updated_at = NOW()
      RETURNING user_id, campaign_id, payload, solved_count, revision, updated_at
    `;
    return { ok: true, save: toSaveDto(rows[0]) };
  }

  if (expectedRevision === null) {
    const inserted = await sql`
      INSERT INTO campaign_saves (user_id, campaign_id, payload, solved_count, revision, updated_at)
      VALUES (${userId}, ${campaignId}, ${payloadJson}::jsonb, ${solvedCount}, 1, NOW())
      ON CONFLICT (user_id, campaign_id) DO NOTHING
      RETURNING user_id, campaign_id, payload, solved_count, revision, updated_at
    `;
    if (inserted[0]) {
      return { ok: true, save: toSaveDto(inserted[0]) };
    }
    const existing = await sql`
      SELECT user_id, campaign_id, payload, solved_count, revision, updated_at
      FROM campaign_saves
      WHERE user_id = ${userId} AND campaign_id = ${campaignId}
      LIMIT 1
    `;
    return { ok: false, cloudSave: toSaveDto(existing[0]) };
  }

  const updated = await sql`
    UPDATE campaign_saves SET
      payload = ${payloadJson}::jsonb,
      solved_count = ${solvedCount},
      revision = revision + 1,
      updated_at = NOW()
    WHERE user_id = ${userId} AND campaign_id = ${campaignId} AND revision = ${expectedRevision}
    RETURNING user_id, campaign_id, payload, solved_count, revision, updated_at
  `;
  if (updated[0]) {
    return { ok: true, save: toSaveDto(updated[0]) };
  }

  const existing = await sql`
    SELECT user_id, campaign_id, payload, solved_count, revision, updated_at
    FROM campaign_saves
    WHERE user_id = ${userId} AND campaign_id = ${campaignId}
    LIMIT 1
  `;
  if (existing[0]) {
    return { ok: false, cloudSave: toSaveDto(existing[0]) };
  }

  const inserted = await sql`
    INSERT INTO campaign_saves (user_id, campaign_id, payload, solved_count, revision, updated_at)
    VALUES (${userId}, ${campaignId}, ${payloadJson}::jsonb, ${solvedCount}, 1, NOW())
    ON CONFLICT (user_id, campaign_id) DO NOTHING
    RETURNING user_id, campaign_id, payload, solved_count, revision, updated_at
  `;
  if (inserted[0]) {
    return { ok: true, save: toSaveDto(inserted[0]) };
  }

  const raceExisting = await sql`
    SELECT user_id, campaign_id, payload, solved_count, revision, updated_at
    FROM campaign_saves
    WHERE user_id = ${userId} AND campaign_id = ${campaignId}
    LIMIT 1
  `;
  return { ok: false, cloudSave: toSaveDto(raceExisting[0]) };
}

export async function GET(req: Request): Promise<Response> {
  if (!isDatabaseConfigured()) {
    return Response.json(
      { error: 'Cloud database is not configured.', code: 'DB_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const limited = await enforceRateLimit(req, {
    bucket: 'saves_get',
    userId: auth.user.id,
    limit: 60,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const sql = getSql();
  const rows = await sql`
    SELECT user_id, campaign_id, payload, solved_count, revision, updated_at
    FROM campaign_saves
    WHERE user_id = ${auth.user.id}
  `;

  return Response.json({
    saves: rows.map(toSaveDto),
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
    bucket: 'saves_put',
    userId: auth.user.id,
    limit: 30,
    windowSeconds: 60,
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const campaignId = validateCampaignId(body?.campaignId);
  if (!campaignId) {
    return Response.json({ error: 'Unknown or invalid campaignId.' }, { status: 400 });
  }

  const validatedSave = validatePersistedSave(body?.payload);
  if (!validatedSave.ok) {
    return Response.json({ error: validatedSave.error }, { status: 400 });
  }

  const expectedRevision =
    typeof body.expectedRevision === 'number' && Number.isFinite(body.expectedRevision)
      ? Math.floor(body.expectedRevision)
      : null;
  const force = Boolean(body.force);

  const sql = getSql();
  const outcome = await upsertCampaignSave(
    sql,
    auth.user.id,
    campaignId,
    validatedSave.save,
    validatedSave.solvedCount,
    expectedRevision,
    force
  );

  if (!outcome.ok) {
    return Response.json(
      {
        error: 'Cloud save has a newer revision.',
        code: 'SAVE_CONFLICT',
        cloudSave: outcome.cloudSave,
      },
      { status: 409 }
    );
  }

  return Response.json({ save: outcome.save });
}

export async function POST(req: Request): Promise<Response> {
  if (!isDatabaseConfigured()) {
    return Response.json(
      { error: 'Cloud database is not configured.', code: 'DB_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const limited = await enforceRateLimit(req, {
    bucket: 'saves_post',
    userId: auth.user.id,
    limit: 20,
    windowSeconds: 60,
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const rawItems = Array.isArray(body?.items)
    ? body.items
    : Array.isArray(body?.saves)
    ? body.saves
    : null;

  if (!rawItems || rawItems.length > 10) {
    return Response.json({ error: 'Expected an items array (max 10 saves).' }, { status: 400 });
  }

  const sql = getSql();
  const saved: ReturnType<typeof toSaveDto>[] = [];
  const conflicts: Array<{ campaignId: string; cloudSave: ReturnType<typeof toSaveDto> }> = [];

  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem !== 'object') {
      return Response.json({ error: 'Invalid save item in batch.' }, { status: 400 });
    }
    const item = rawItem as Record<string, unknown>;
    const campaignId = validateCampaignId(item.campaignId);
    if (!campaignId) {
      return Response.json({ error: 'Unknown or invalid campaignId in batch.' }, { status: 400 });
    }
    const validatedSave = validatePersistedSave(item.payload);
    if (!validatedSave.ok) {
      return Response.json({ error: validatedSave.error }, { status: 400 });
    }

    const expectedRevision =
      typeof item.expectedRevision === 'number' && Number.isFinite(item.expectedRevision)
        ? Math.floor(item.expectedRevision)
        : null;
    const force = Boolean(item.force);

    const outcome = await upsertCampaignSave(
      sql,
      auth.user.id,
      campaignId,
      validatedSave.save,
      validatedSave.solvedCount,
      expectedRevision,
      force
    );

    if (outcome.ok) {
      saved.push(outcome.save);
    } else {
      conflicts.push({ campaignId, cloudSave: outcome.cloudSave });
    }
  }

  if (conflicts.length > 0) {
    return Response.json(
      {
        error: 'One or more saves conflicted with newer cloud revisions.',
        code: 'SAVE_CONFLICT',
        conflicts,
        saves: saved,
      },
      { status: 409 }
    );
  }

  return Response.json({ saves: saved });
}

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
    bucket: 'saves_delete',
    userId: auth.user.id,
    limit: 20,
    windowSeconds: 60,
  });
  if (limited) return limited;

  const url = new URL(req.url);
  const campaignParam = url.searchParams.get('campaignId');
  const sql = getSql();

  if (campaignParam !== null) {
    const campaignId = validateCampaignId(campaignParam);
    if (!campaignId) {
      return Response.json({ error: 'Invalid campaignId query parameter.' }, { status: 400 });
    }
    await sql`
      DELETE FROM campaign_saves
      WHERE user_id = ${auth.user.id} AND campaign_id = ${campaignId}
    `;
  } else {
    await sql`
      DELETE FROM campaign_saves
      WHERE user_id = ${auth.user.id}
    `;
  }

  return Response.json({ deleted: true });
}
