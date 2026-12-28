// The one way a function sends Expo pushes. No imports, so it is also tested
// under node (src/lib/expoPush.test.ts).

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound: 'default';
};

// ok: Expo took it. rejected: Expo said no, trying again would not help.
// failed: no usable answer (429, 5xx, network, timeout), so it may be tried later.
export type PushOutcome = 'ok' | 'rejected' | 'failed';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const MAX_PER_REQUEST = 100; // more and Expo refuses the whole request
const MS_PER_MESSAGE = 2; // 500 a second; Expo allows a project 600
const ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Shared by every send in this isolate, so parallel callers stay under the limit together.
let nextSlot = 0;
async function waitForSlot(messages: number) {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + messages * MS_PER_MESSAGE;
  if (at > now) await sleep(at - now);
}

type Result = { outcomes: PushOutcome[]; deadTokens: string[]; errors: Record<string, number> };

/** Outcomes are in the order of `messages`. Never throws. */
export async function sendExpoPush(messages: PushMessage[]): Promise<Result> {
  const outcomes: PushOutcome[] = messages.map(() => 'rejected');
  const deadTokens: string[] = [];
  const errors: Record<string, number> = {};
  const count = (code: string, n = 1) => { errors[code] = (errors[code] ?? 0) + n; };

  // push_token is written by the client, so one bad value must not sink a request.
  const valid: number[] = [];
  messages.forEach((m, i) => {
    if (/^Expo(nent)?PushToken\[[^\]\s]+\]$/.test(m.to)) valid.push(i);
    else count('InvalidToken');
  });

  async function send(indexes: number[], regrouped: boolean): Promise<void> {
    let code = '';
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      await waitForSlot(indexes.length);
      let res: Response;
      try {
        res = await fetch(EXPO_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(indexes.map((i) => messages[i])),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (e) {
        code = (e as Error)?.name === 'TimeoutError' ? 'Timeout' : 'Network';
        // Expo may have taken a request that timed out: leave a repeat to the caller.
        if (code === 'Timeout') break;
        if (attempt < ATTEMPTS) await sleep(1000 * 2 ** (attempt - 1));
        continue;
      }

      // Read even when unused, or the connection stays open.
      const body: any = await res.json().catch(() => null);
      if (res.status === 429 || res.status >= 500) {
        code = `Http${res.status}`;
        const wait = Math.min(Number(res.headers.get('retry-after')) * 1000 || 0, 5000);
        if (attempt < ATTEMPTS) await sleep(Math.max(wait, 1000 * 2 ** (attempt - 1)));
        continue;
      }
      if (!res.ok) {
        const error = body?.errors?.[0];
        if (error?.code === 'PUSH_TOO_MANY_EXPERIENCE_IDS' && error.details && !regrouped) {
          // details: { "@owner/project": [tokens] }. Each project needs its own request.
          const byToken = new Map<string, string>();
          for (const [project, tokens] of Object.entries(error.details)) {
            if (Array.isArray(tokens)) for (const t of tokens) byToken.set(t, project);
          }
          const groups = new Map<string, number[]>();
          for (const i of indexes) {
            const project = byToken.get(messages[i].to) ?? '';
            groups.set(project, [...(groups.get(project) ?? []), i]);
          }
          await Promise.all([...groups.values()].map((g) => send(g, true)));
          return;
        }
        count(error?.code ?? `Http${res.status}`, indexes.length);
        return;
      }

      const tickets = Array.isArray(body?.data) ? body.data : [];
      indexes.forEach((i, n) => {
        const ticket = tickets[n];
        if (ticket?.status !== 'error') {
          outcomes[i] = 'ok';
          return;
        }
        const reason = ticket.details?.error ?? 'TicketError';
        count(reason);
        if (reason === 'DeviceNotRegistered') deadTokens.push(messages[i].to);
      });
      return;
    }
    count(code, indexes.length);
    for (const i of indexes) outcomes[i] = 'failed';
  }

  const requests: Promise<void>[] = [];
  for (let i = 0; i < valid.length; i += MAX_PER_REQUEST) {
    requests.push(send(valid.slice(i, i + MAX_PER_REQUEST), false));
  }
  await Promise.all(requests);
  return { outcomes, deadTokens, errors };
}

type Db = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }> };

/** Sends, logs what went wrong, and forgets the tokens of phones that removed the app. */
export async function pushToUsers(
  db: Db,
  recipients: { userId: string; message: PushMessage }[],
): Promise<PushOutcome[]> {
  if (recipients.length === 0) return [];
  const { outcomes, deadTokens, errors } = await sendExpoPush(recipients.map((r) => r.message));
  if (Object.keys(errors).length) {
    console.error(`push: ${recipients.length} to send, problems:`, JSON.stringify(errors));
  }
  if (deadTokens.length) {
    const dead = new Set(deadTokens);
    const gone = recipients.filter((r) => dead.has(r.message.to));
    // Matched on user and token, so a phone that registered again meanwhile keeps its new one.
    const { error } = await db.rpc('clear_push_tokens', {
      p_user_ids: gone.map((r) => r.userId),
      p_tokens: gone.map((r) => r.message.to),
    });
    if (error) console.error('clear_push_tokens failed:', error.message);
  }
  return outcomes;
}
