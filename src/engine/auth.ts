import { createInternalNeonAuth } from '@neondatabase/neon-js/auth';

export interface AuthUser {
  id: string;
  email: string;
  name?: string | null;
}

export interface AuthActionResult<T = unknown> {
  data?: T | null;
  error?: { message?: string } | null;
}

export interface AuthClientAdapter {
  signUp: {
    email: (input: {
      email: string;
      password: string;
      name?: string;
    }) => Promise<AuthActionResult<{ user?: AuthUser | null }>>;
  };
  signIn: {
    email: (input: {
      email: string;
      password: string;
    }) => Promise<AuthActionResult<{ user?: AuthUser | null }>>;
  };
  signOut: () => Promise<unknown>;
  getSession: () => Promise<
    AuthActionResult<{
      session?: { token?: string; userId?: string } | null;
      user?: AuthUser | null;
    }>
  >;
  requestPasswordReset: (input: {
    email: string;
    redirectTo?: string;
  }) => Promise<AuthActionResult<unknown>>;
  resetPassword: (input: {
    newPassword: string;
    token: string;
  }) => Promise<AuthActionResult<unknown>>;
  updateUser: (input: { name?: string }) => Promise<AuthActionResult<unknown>>;
  deleteUser: (input?: { password?: string }) => Promise<AuthActionResult<unknown>>;
}

let testAuthAdapter: AuthClientAdapter | null = null;
let cachedBaseUrl: string | null = null;
let cachedNeonClient: ReturnType<typeof createInternalNeonAuth> | null = null;

export function setAuthClientForTests(client: AuthClientAdapter | null): void {
  testAuthAdapter = client;
}

function getNeonAuthBaseUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_NEON_AUTH_URL?.trim()?.replace(/\/+$/, '') || '';
}

export function isCloudAuthConfigured(): boolean {
  return Boolean(testAuthAdapter || getNeonAuthBaseUrl());
}

function getNeonInternalClient() {
  const url = getNeonAuthBaseUrl();
  if (!url) return null;
  if (!cachedNeonClient || cachedBaseUrl !== url) {
    cachedBaseUrl = url;
    cachedNeonClient = createInternalNeonAuth(url);
  }
  return cachedNeonClient;
}

function getAuthAdapter(): AuthClientAdapter | null {
  if (testAuthAdapter) return testAuthAdapter;
  const neonClient = getNeonInternalClient();
  if (!neonClient) return null;

  const raw = neonClient.adapter as unknown as {
    signUp: AuthClientAdapter['signUp'];
    signIn: AuthClientAdapter['signIn'];
    signOut: AuthClientAdapter['signOut'];
    getSession: AuthClientAdapter['getSession'];
    requestPasswordReset?: AuthClientAdapter['requestPasswordReset'];
    forgetPassword?: AuthClientAdapter['requestPasswordReset'];
    resetPassword: AuthClientAdapter['resetPassword'];
    updateUser: AuthClientAdapter['updateUser'];
    deleteUser: AuthClientAdapter['deleteUser'];
  };

  return {
    signUp: raw.signUp,
    signIn: raw.signIn,
    signOut: raw.signOut,
    getSession: raw.getSession,
    requestPasswordReset: (input) => {
      if (typeof raw.requestPasswordReset === 'function') {
        return raw.requestPasswordReset(input);
      }
      if (typeof raw.forgetPassword === 'function') {
        return raw.forgetPassword(input);
      }
      return Promise.resolve({
        error: { message: 'Password reset is not supported by this auth client.' },
      });
    },
    resetPassword: raw.resetPassword,
    updateUser: raw.updateUser,
    deleteUser: raw.deleteUser,
  };
}

function isOfflineNow(err?: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return msg.includes('failed to fetch') || msg.includes('network');
}

export async function getSessionAndToken(): Promise<{
  user: AuthUser | null;
  token: string | null;
  offline?: boolean;
}> {
  if (isOfflineNow()) {
    return { user: null, token: null, offline: true };
  }

  const adapter = getAuthAdapter();
  if (!adapter) {
    return { user: null, token: null };
  }

  try {
    const res = await adapter.getSession();
    const user = res?.data?.user ?? null;
    if (!user) {
      return { user: null, token: null };
    }

    let token = res?.data?.session?.token ?? null;
    if (!token && !testAuthAdapter) {
      const neonClient = getNeonInternalClient();
      if (neonClient) {
        token = await neonClient.getJWTToken();
      }
    }

    return { user, token };
  } catch (err) {
    return { user: null, token: null, offline: isOfflineNow(err) };
  }
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<{ ok: true; user: AuthUser | null; token: string | null } | { ok: false; error: string }> {
  const adapter = getAuthAdapter();
  if (!adapter) {
    return { ok: false, error: 'Cloud authentication is not configured.' };
  }

  try {
    const res = await adapter.signIn.email({ email: email.trim(), password });
    if (res?.error) {
      return { ok: false, error: res.error.message || 'Invalid email or password.' };
    }
    const session = await getSessionAndToken();
    return {
      ok: true,
      user: session.user || res?.data?.user || null,
      token: session.token,
    };
  } catch (err) {
    return {
      ok: false,
      error: isOfflineNow(err)
        ? 'You appear to be offline. Reconnect to sign in.'
        : err instanceof Error
        ? err.message
        : 'Failed to sign in.',
    };
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<{ ok: true; user: AuthUser | null; token: string | null } | { ok: false; error: string }> {
  const adapter = getAuthAdapter();
  if (!adapter) {
    return { ok: false, error: 'Cloud authentication is not configured.' };
  }

  try {
    const res = await adapter.signUp.email({
      email: email.trim(),
      password,
      name: displayName.trim(),
    });
    if (res?.error) {
      return { ok: false, error: res.error.message || 'Unable to create account.' };
    }
    const session = await getSessionAndToken();
    return {
      ok: true,
      user: session.user || res?.data?.user || null,
      token: session.token,
    };
  } catch (err) {
    return {
      ok: false,
      error: isOfflineNow(err)
        ? 'You appear to be offline. Reconnect to create an account.'
        : err instanceof Error
        ? err.message
        : 'Unable to create account.',
    };
  }
}

export async function signOutAuth(): Promise<void> {
  const adapter = getAuthAdapter();
  if (!adapter) return;
  try {
    await adapter.signOut();
  } catch {
    // Allow local Guest transition even if network sign-out fails
  }
}

export async function requestPasswordResetEmail(
  email: string,
  redirectTo?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const adapter = getAuthAdapter();
  if (!adapter) {
    return { ok: false, error: 'Cloud authentication is not configured.' };
  }

  try {
    const res = await adapter.requestPasswordReset({ email: email.trim(), redirectTo });
    if (res?.error) {
      return { ok: false, error: res.error.message || 'Unable to send reset email.' };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to send reset email.',
    };
  }
}

export async function resetPasswordWithToken(
  newPassword: string,
  token: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const adapter = getAuthAdapter();
  if (!adapter) {
    return { ok: false, error: 'Cloud authentication is not configured.' };
  }

  try {
    const res = await adapter.resetPassword({ newPassword, token });
    if (res?.error) {
      return { ok: false, error: res.error.message || 'Invalid or expired reset token.' };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reset password.',
    };
  }
}

export async function updateAuthDisplayName(name: string): Promise<void> {
  const adapter = getAuthAdapter();
  if (!adapter) return;
  try {
    await adapter.updateUser({ name: name.trim() });
  } catch {
    // Postgres user_profiles remains authoritative
  }
}

export async function deleteAccountComplete(
  email: string,
  password: string,
  deleteCloudFn: (token: string) => Promise<{ ok: true } | { ok: false; error: string }>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const adapter = getAuthAdapter();
  if (!adapter) {
    return { ok: false, error: 'Cloud authentication is not configured.' };
  }

  try {
    const verifyRes = await adapter.signIn.email({ email: email.trim(), password });
    if (verifyRes?.error) {
      return {
        ok: false,
        error: verifyRes.error.message || 'Current password verification failed.',
      };
    }

    const session = await getSessionAndToken();
    if (!session.token) {
      return { ok: false, error: 'Unable to obtain verified session token for deletion.' };
    }

    const cloudDel = await deleteCloudFn(session.token);
    if (!cloudDel.ok) {
      return { ok: false, error: cloudDel.error };
    }

    const authDel = await adapter.deleteUser({ password });
    if (authDel?.error) {
      return { ok: false, error: authDel.error.message || 'Failed to delete auth account.' };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete account.',
    };
  }
}
