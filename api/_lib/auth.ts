import { createRemoteJWKSet, jwtVerify } from 'jose';

export type JwtKeyResolver = Parameters<typeof jwtVerify>[1];

export interface VerifiedAuthUser {
  id: string;
  email?: string;
}

let testKeyResolver: JwtKeyResolver | null = null;
let cachedJwksUrl: string | null = null;
let cachedRemoteJwks: JwtKeyResolver | null = null;

export function setJwtKeyResolverForTests(resolver: JwtKeyResolver | null): void {
  testKeyResolver = resolver;
}

function getExpectedIssuer(): string | undefined {
  const issuer = process.env.NEON_AUTH_ISSUER?.trim() || process.env.NEON_AUTH_BASE_URL?.trim();
  return issuer ? issuer.replace(/\/+$/, '') : undefined;
}

function getKeyResolver(): JwtKeyResolver | null {
  if (testKeyResolver) {
    return testKeyResolver;
  }

  const explicitJwks = process.env.NEON_AUTH_JWKS_URL?.trim();
  const baseUrl = process.env.NEON_AUTH_BASE_URL?.trim()?.replace(/\/+$/, '');
  const jwksUrl = explicitJwks || (baseUrl ? `${baseUrl}/.well-known/jwks.json` : '');
  if (!jwksUrl) {
    return null;
  }

  if (!cachedRemoteJwks || cachedJwksUrl !== jwksUrl) {
    cachedJwksUrl = jwksUrl;
    cachedRemoteJwks = createRemoteJWKSet(new URL(jwksUrl));
  }

  return cachedRemoteJwks;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization');
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token ? token : null;
}

export async function tryOptionalAuth(req: Request): Promise<VerifiedAuthUser | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  const resolver = getKeyResolver();
  if (!resolver) return null;

  try {
    const issuer = getExpectedIssuer();
    const verifyOpts = issuer ? { issuer } : undefined;
    const { payload } = await jwtVerify(token, resolver, verifyOpts);
    if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0) {
      return null;
    }
    return {
      id: payload.sub.trim(),
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: Request
): Promise<{ ok: true; user: VerifiedAuthUser } | { ok: false; response: Response }> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      response: Response.json(
        { error: 'Authentication required.', code: 'UNAUTHORIZED' },
        { status: 401 }
      ),
    };
  }

  const resolver = getKeyResolver();
  if (!resolver) {
    return {
      ok: false,
      response: Response.json(
        { error: 'Cloud authentication verification is not configured on the server.', code: 'AUTH_NOT_CONFIGURED' },
        { status: 503 }
      ),
    };
  }

  try {
    const issuer = getExpectedIssuer();
    const verifyOpts = issuer ? { issuer } : undefined;
    const { payload } = await jwtVerify(token, resolver, verifyOpts);
    if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0) {
      return {
        ok: false,
        response: Response.json(
          { error: 'Token missing subject claim.', code: 'UNAUTHORIZED' },
          { status: 401 }
        ),
      };
    }

    return {
      ok: true,
      user: {
        id: payload.sub.trim(),
        email: typeof payload.email === 'string' ? payload.email : undefined,
      },
    };
  } catch {
    return {
      ok: false,
      response: Response.json(
        { error: 'Invalid or expired authentication token.', code: 'UNAUTHORIZED' },
        { status: 401 }
      ),
    };
  }
}
