// Retries a PostgREST request once when the server says the access token has
// expired (REACT-NATIVE-C). Seen in production: on returning to the foreground
// the app sent 60+ requests with a token 99 minutes past expiry, and every one
// came back 401. supabase-js should have renewed it first; why it didn't is
// unknown, so this acts on the server's answer rather than the client's clock.
//
// Only /rest/v1/ is renewed and replayed. The auth client uses this same fetch to
// renew, so doing that for /auth/v1/ could make a renewal wait on itself. A 401
// is rejected before anything executes, so replaying a write is safe.
//
// The one /auth/v1/ change: auth-js deletes the stored session when a token
// refresh answers 429 or 500, signing the user out over a rate limit or a brief
// outage. Those are reported as 503, which it retries. A 400/401/403 (revoked
// token) and every sign-in request pass through untouched.

interface Deps {
  fetch: typeof globalThis.fetch;
  currentToken: () => Promise<string | null>;
  refreshToken: () => Promise<string | null>;
}

function isTransientRefreshFailure(url: string, status: number): boolean {
  return url.includes('/auth/v1/token')
    && /[?&]grant_type=refresh_token(&|$)/.test(url)
    && (status === 402 || status === 408 || status === 429 || status >= 500);
}

async function isExpiredToken(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  try {
    return (await res.clone().json())?.code === 'PGRST303';
  } catch {
    return false;
  }
}

export function createAuthRetryFetch(deps: Deps): typeof globalThis.fetch {
  let renewing: Promise<string | null> | null = null;

  // One renewal at a time, and none at all if the session already moved on:
  // each extra refresh would rotate the refresh token again.
  const renew = (stale: string) => {
    renewing ??= (async () => {
      const current = await deps.currentToken();
      if (current && current !== stale) return current;
      return deps.refreshToken();
    })()
      .catch(() => null)
      .finally(() => { renewing = null; });
    return renewing;
  };

  return async (input, init) => {
    const res = await deps.fetch(input, init);
    if (isTransientRefreshFailure(String(input), res.status)) return new Response(null, { status: 503 });
    if (!String(input).includes('/rest/v1/') || !(await isExpiredToken(res))) return res;

    const headers = new Headers(init?.headers);
    const stale = headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!stale) return res;
    const token = await renew(stale);
    if (!token || token === stale) return res;

    headers.set('Authorization', `Bearer ${token}`);
    return deps.fetch(input, { ...init, headers });
  };
}
