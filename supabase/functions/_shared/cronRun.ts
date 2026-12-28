// How the per-minute senders run. No imports, so it is also tested under node.

// Stops claiming before the next minute's run starts. Work left over waits for it.
export const RUN_BUDGET_MS = 45_000;

/** Runs `batch` until it finds nothing or `until` passes. A batch claims, sends, then returns its size. */
export async function drain(until: number, batch: () => Promise<number>): Promise<number> {
  let total = 0;
  while (Date.now() < until) {
    const n = await batch();
    if (n === 0) break;
    total += n;
  }
  return total;
}

/**
 * Answers at once and does the work as a background task: pg_net stops waiting
 * after 5 seconds, and a run may take RUN_BUDGET_MS.
 */
export async function respondThenRun(work: () => Promise<Record<string, unknown>>): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const runtime = (globalThis as any).EdgeRuntime;
  const run = work();
  if (typeof runtime?.waitUntil === 'function') {
    runtime.waitUntil(
      run.then(
        (result) => console.log(JSON.stringify(result)),
        (e) => console.error('run failed:', e instanceof Error ? e.message : e),
      ),
    );
    return json({ started: true });
  }
  try {
    return json(await run);
  } catch (e) {
    console.error('run failed:', e instanceof Error ? e.message : e);
    return json({ error: 'Internal error' }, 500);
  }
}
