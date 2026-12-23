// Decisions of the join-cover function. No Deno or URL imports: tested by
// src/lib/joinCover.test.ts under tsx.

export type JoinCoverDeps = {
  /** The signed-in user behind a token, or null. */
  userId(token: string): Promise<string | null>;
  /** capsules.cover_key, or null when there is no capsule or no cover. Throws on failure. */
  coverKey(capsuleId: string): Promise<string | null>;
  /** A signed capsule-media URL. Throws on failure. */
  sign(key: string, seconds: number): Promise<string>;
};

export type JoinCoverReply = { status: number; body: { url: string | null } | { error: string } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGN_SECONDS = 600;
const fail = (status: number, error: string): JoinCoverReply => ({ status, body: { error } });

export async function handleJoinCover(
  request: { method: string; authorization: string | null; json: () => Promise<unknown> },
  deps: JoinCoverDeps,
): Promise<JoinCoverReply> {
  if (request.method !== 'POST') return fail(405, 'method not allowed');
  try {
    // The anon key passes the gateway's JWT check, so ask who this really is.
    const token = request.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token || !(await deps.userId(token))) return fail(401, 'unauthorized');

    const input = await request.json().catch(() => null) as { capsule_id?: unknown } | null;
    const id = input?.capsule_id;
    if (typeof id !== 'string' || !UUID.test(id)) return fail(400, 'bad request');
    const capsuleId = id.toLowerCase();

    // Signed with the service role, so only ever a file in this capsule's cover
    // folder. No capsule and no cover answer alike.
    const key = await deps.coverKey(capsuleId);
    if (!key || !key.startsWith(`${capsuleId}/cover/`) || key.includes('..')) {
      return { status: 200, body: { url: null } };
    }
    return { status: 200, body: { url: await deps.sign(key, SIGN_SECONDS) } };
  } catch {
    return fail(500, 'unavailable');
  }
}
