// What one answer from auth-js says about who is signed in; undefined means it
// says nothing. A failed token refresh (offline, slow network) keeps the stored
// session but reports null, which is not the same as signed out.

export type LaunchAnswer<S> = { session: S | null };

export function fromGetSession<S>(session: S | null, error: unknown): LaunchAnswer<S> | undefined {
  if (session) return { session };
  return error ? undefined : { session: null };
}

// INITIAL_SESSION is null both when signed out and when the refresh failed, so
// only SIGNED_OUT counts. A revoked session always emits it.
export function fromAuthEvent<S>(event: string, session: S | null): LaunchAnswer<S> | undefined {
  if (session) return { session };
  return event === 'SIGNED_OUT' ? { session: null } : undefined;
}
