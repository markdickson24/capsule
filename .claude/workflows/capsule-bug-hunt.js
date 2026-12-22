export const meta = {
  name: 'capsule-bug-hunt',
  description: 'Hunt UX, correctness and security bugs across Capsule; land test-gated fixes as individual commits on a new branch',
  phases: [
    { title: 'Setup', detail: 'Cut the fix branch off current HEAD', model: 'sonnet' },
    { title: 'Baseline', detail: 'Fable digests 20 prior audit docs + maps repo churn', model: 'fable' },
    { title: 'Plan', detail: 'One Opus planner per hunt dimension', model: 'opus' },
    { title: 'Hunt', detail: 'Two Sonnet investigators per dimension, strictly read-only', model: 'sonnet' },
    { title: 'Triage', detail: 'Fable dedupes, drops already-fixed, ranks', model: 'fable' },
    { title: 'Verify', detail: 'Perspective-diverse Opus verifiers kill false positives', model: 'opus' },
    { title: 'Fix', detail: 'Serial: failing test -> fix -> test passes -> tsc clean -> Opus reviews -> commit', model: 'sonnet + opus' },
    { title: 'Report', detail: 'Fable assembles the final report', model: 'fable' },
  ],
}

// ---------------------------------------------------------------------------
// Tunables. Caps exist to bound cost; every drop is logged (no silent caps).
// ---------------------------------------------------------------------------
const RUN_DATE = '2026-09-14' // set to today before each run; names the branch and the report
const BRANCH = `fix/bug-hunt-${RUN_DATE}`
const MAX_VERIFY = 12   // findings sent to adversarial verification
const MAX_FIX = 8       // confirmed findings that get an auto-applied fix

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    hypotheses: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          hypothesis: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
          howToCheck: { type: 'string' },
        },
        required: ['hypothesis', 'files', 'howToCheck'],
      },
    },
    notes: { type: 'string' },
  },
  required: ['hypotheses'],
}

const FINDINGS_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          file: { type: 'string' },
          line: { type: 'number' },
          severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          bugClass: { type: 'string', enum: ['ux', 'correctness', 'security'] },
          summary: { type: 'string' },
          repro: { type: 'string' },
          evidence: { type: 'string' },
          proposedFix: { type: 'string' },
          testable: { type: 'boolean' },
        },
        required: ['title', 'file', 'severity', 'bugClass', 'summary', 'repro', 'evidence', 'proposedFix', 'testable'],
      },
    },
  },
  required: ['findings'],
}

const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    real: { type: 'boolean' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    blastRadius: { type: 'string', enum: ['low', 'medium', 'high'] },
    explanation: { type: 'string' },
  },
  required: ['real', 'confidence', 'blastRadius', 'explanation'],
}

const BUILD_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    command: { type: 'string' },
    output: { type: 'string' },
    notes: { type: 'string' },
  },
  required: ['ok', 'notes'],
}

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    applied: { type: 'boolean' },
    committed: { type: 'boolean' },
    testFile: { type: 'string' },
    filesChanged: { type: 'array', items: { type: 'string' } },
    testFailedBeforeFix: { type: 'boolean' },
    testPassedAfterFix: { type: 'boolean' },
    typecheckPassed: { type: 'boolean' },
    notes: { type: 'string' },
  },
  required: ['applied', 'committed', 'testPassedAfterFix', 'typecheckPassed', 'notes'],
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    accept: { type: 'boolean' },
    explanation: { type: 'string' },
  },
  required: ['accept', 'explanation'],
}

// ---------------------------------------------------------------------------
// Hunt dimensions.
// ---------------------------------------------------------------------------
const DIMENSIONS = [
  {
    key: 'gallery-viewer',
    bugClass: 'ux',
    title: 'Gallery / viewer / modal presentation',
    brief: `Focus on CapsuleDetailScreen's MediaGalleryModal and MediaViewerModal, plus the 3-up
media preview grid. Investigate modal-over-modal presentation on iOS (a React Native
<Modal> rendered while another <Modal> is already visible frequently fails to present,
or presents behind, until the first unmounts), state updates batched a frame late,
missing onDismiss/onShow sequencing, animationType interactions, and the
zoomMath/pinch-zoom + swipe-to-close gesture code.`,
  },
  {
    key: 'camera-upload',
    bugClass: 'ux',
    title: 'Camera, preview and upload flows',
    brief: `CameraScreen (tap=photo, hold=video, double-tap=flip, mid-recording flip via
expo-video-stitcher), PreviewScreen (caption panel, video-length gate, trimVideo), and
the share-intent entry path. Look for gesture races (tap vs hold), state left dirty when
a screen unmounts mid-capture, the manual keyboard-height offset pattern CLAUDE.md
mandates instead of KeyboardAvoidingView, and navigation that fires before an async
capture settles.`,
  },
  {
    key: 'cache-queue',
    bugClass: 'correctness',
    title: 'Cache, upload queue and hooks',
    brief: `src/lib/cache.ts (TTL + invalidation + pub/sub), src/lib/uploadQueue.ts
(background queue), useCachedFetch, useAuth, useLoadingTimeout, sessionStore. Hunt stale
reads after invalidation, listeners never unsubscribed, queue entries lost on app
backgrounding or retried forever, races between cache write and refetch, and the
getFreshAccessToken vs sessionStore token distinction CLAUDE.md warns about.`,
  },
  {
    key: 'screen-state',
    bugClass: 'correctness',
    title: 'Screen data flow, effects and realtime',
    brief: `The app/ screens - Home, CapsuleDetail, Notifications, ManageMembers, Profile,
Groups. Hunt useEffect dependency bugs, setState after unmount, realtime subscriptions
not torn down, list key collisions, pagination that drops or duplicates rows, and error
paths that silently no-op (CLAUDE.md notes multi-button Alert.alert silently no-ops on
web, so any action behind its callback never runs).`,
  },
  {
    key: 'rls-storage',
    bugClass: 'security',
    title: 'RLS policies, migrations and storage',
    brief: `supabase/migrations/* and the storage bucket policies. The migrations are the
source of truth; supabase-schema.sql has drifted. Hunt policies that reference a function
the querying role cannot EXECUTE (docs/architecture/database-and-rls.md documents this killing all superlative voting
for four days), column grants that are wider than intended, missing WITH CHECK clauses,
check-then-act races not covered by an advisory lock, and any new client write path that
needs a column-level grant it does not have.`,
  },
  {
    key: 'edge-auth',
    bugClass: 'security',
    title: 'Edge functions, secrets, deep links and auth',
    brief: `supabase/functions/* (unlock-capsules, send-invite-push, send-superlative-pushes,
dispatch-capsule-start, revenuecat-webhook), src/lib/deepLinkRoute.ts, googleAuth,
appleAuth, supabase.ts. Hunt missing or comparable-in-non-constant-time secret checks,
functions that fail open instead of closed, EXPO_PUBLIC_ leakage of anything server-side,
deep-link parsing that lets a token reach a route, and the web accessToken override path.`,
  },
]

const VERIFY_LENSES = [
  {
    key: 'reproduce',
    ask: `Can this actually be reproduced by reading the code? Trace the exact execution path
that produces the claimed symptom. If you cannot name the concrete sequence of calls and
state transitions that causes it, it is not real.`,
  },
  {
    key: 'already-handled',
    ask: `Is this already handled somewhere the reporter did not look - a guard further up the
call stack, an RLS policy, a platform split file (.native/.web), a patch in patches/, or a
prior fix listed in audits/? Search before you accept the claim.`,
  },
]

const TIEBREAK_LENS = {
  key: 'fix-correctness',
  ask: `Two prior reviewers disagreed on whether this is real. Decide. Also judge whether the
proposed fix would itself introduce a regression. A finding whose
only available fix is riskier than the bug should be marked not real.`,
}

const REPO_RULES = `This is the Capsule repo. CLAUDE.md is in your context already - follow it, and
read the docs/architecture/ file it lists for the area you are working in. Report file:line for
everything you claim. Never invent a line number - open the file and read it.`

// ---------------------------------------------------------------------------
// Phase: Setup
// ---------------------------------------------------------------------------
phase('Setup')
log(`Cutting ${BRANCH} off current HEAD`)

await agent(
  `In the Capsule repo, create and check out a new branch named exactly "${BRANCH}" off the
current HEAD. Do not commit, stash, or discard anything. Untracked files (.agents/, .mcp.json,
APP_CONTEXT.md, skills-lock.json) must be left untracked and untouched. Then run
\`git status --porcelain\` and \`git branch --show-current\` and report both verbatim.
Do nothing else.`,
  { label: 'cut branch', phase: 'Setup', model: 'sonnet', effort: 'low', schema: BUILD_SCHEMA },
)

// ---------------------------------------------------------------------------
// Phase: Baseline - cheap Fable passes, deliberately short output
// ---------------------------------------------------------------------------
phase('Baseline')

const [knownGround, repoMap] = await parallel([
  () => agent(
    `Read every file in audits/ and CLAUDE-SECURITY-20260801-164000/CLAUDE-SECURITY-RESULTS.md
in the Capsule repo. Produce a COMPACT "known ground" digest for other agents about to hunt
for new bugs.

One bullet line per item, format
"<area> | <what was found> | FIXED in <migration or commit> | or OPEN".
No prose, no preamble, no restating the audit structure. Drop low-severity noise, but keep every
item a hunter could otherwise re-report. This is injected into ~20 downstream agent prompts, so
keep it compact.`,
    { label: 'digest prior audits', phase: 'Baseline', model: 'fable', effort: 'low' },
  ),
  () => agent(
    `In the Capsule repo, map the code for a bug hunt. Run \`git log --format= --name-only -n 400
-- src supabase modules | sort | uniq -c | sort -rn | head -40\` to find churn hotspots, and
\`find src supabase modules -name '*.ts' -o -name '*.tsx' | xargs wc -l | sort -rn | head -30\`
for the largest files.

Output only the hotspot list (path + churn count), the largest-file list
(path + LOC), and a one-line note naming any file that is both hot AND large. No prose.`,
    { label: 'map repo churn', phase: 'Baseline', model: 'fable', effort: 'low' },
  ),
])

const BASE_CONTEXT = `
--- KNOWN GROUND (prior audits; do not re-report anything marked FIXED unless you can show it
regressed, in which case say so explicitly) ---
${knownGround || '(baseline digest unavailable)'}

--- REPO HOTSPOTS ---
${repoMap || '(repo map unavailable)'}
`

const huntRaw = await pipeline(
  DIMENSIONS,
  // Stage 1: an Opus planner turns the dimension brief into concrete hypotheses.
  (dim) => agent(
    `${REPO_RULES}
${BASE_CONTEXT}

You are planning a bug hunt for ONE dimension: ${dim.title}

${dim.brief}

Read the relevant code and the matching docs/architecture/ file. Produce concrete, falsifiable
hypotheses - each naming specific files and exactly how an investigator should check it.
Aim for 5-9 hypotheses. A hypothesis like "there may be race conditions" is useless; "the
listener registered in cache.ts:NN is never removed when useCachedFetch unmounts, so a
capsule detail remount double-fires" is useful.

Do NOT edit any files. Do NOT report findings yourself - you are producing the investigation
plan that two investigators will execute.`,
    { label: `plan:${dim.key}`, phase: 'Plan', model: 'opus', effort: 'high', schema: PLAN_SCHEMA },
  ),
  // Stage 2: two Sonnet investigators split the plan and report findings.
  (plan, dim) => parallel([0, 1].map((half) => () => agent(
    `${REPO_RULES}
${BASE_CONTEXT}

You are investigator ${half + 1} of 2 on the dimension: ${dim.title}

Here is the approved investigation plan:
${JSON.stringify(plan, null, 2)}

${half === 0
  ? 'Take the ODD-numbered hypotheses (1st, 3rd, 5th, ...).'
  : 'Take the EVEN-numbered hypotheses (2nd, 4th, 6th, ...).'}
If you finish early, work the other half too - overlap is fine, we dedupe later.

You are strictly read-only: the other investigators share this working tree.
Do not edit, create, delete, stage, or commit any file. Do
not run npm install. Read, grep, and run git commands that only read.

For each hypothesis: open the code, trace it, and decide. Report a finding ONLY when you can
point at the specific lines and describe the concrete sequence that goes wrong. Set testable=true
only if a Jest/RNTL or node:assert test could actually prove it (iOS-native-only and
visual-rendering bugs are usually testable=false; pure logic and state bugs are usually true).

Report zero findings if you find nothing real. An empty list is a perfectly good result and is
far more useful than padding.`,
    { label: `hunt:${dim.key}:${half + 1}`, phase: 'Hunt', model: 'sonnet', effort: 'high', schema: FINDINGS_SCHEMA },
  ))),
)

// ---------------------------------------------------------------------------
// Phase: Triage - barrier is genuinely required (cross-item dedupe)
// ---------------------------------------------------------------------------
phase('Triage')

const rawFindings = huntRaw
  .filter(Boolean)
  .flat()
  .filter(Boolean)
  .flatMap((r) => (r && r.findings) || [])

// Cheap exact dedupe in code before spending a model call on semantic dedupe.
const seen = new Set()
const deduped = []
for (const f of rawFindings) {
  const key = `${f.file}:${f.line || 0}:${f.title}`.toLowerCase()
  if (seen.has(key)) continue
  seen.add(key)
  deduped.push(f)
}
log(`${rawFindings.length} raw findings -> ${deduped.length} after exact dedupe`)

const RANK_SCHEMA = {
  type: 'object',
  properties: {
    ranked: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'number' },
          keep: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: ['index', 'keep', 'reason'],
      },
    },
  },
  required: ['ranked'],
}

const triage = await agent(
  `You are triaging bug findings from a parallel hunt across the Capsule codebase. Here they
are, zero-indexed:

${JSON.stringify(deduped.map((f, i) => ({ index: i, ...f })), null, 2)}

Known ground from prior audits:
${knownGround || '(unavailable)'}

For each finding decide keep=true or keep=false, and return them ORDERED most important first.
Drop (keep=false) when: it duplicates another entry in this list semantically (keep the
better-evidenced one), it is already marked FIXED in known ground and there is no evidence of
regression, it is a style or preference opinion rather than a defect, or the evidence is too
thin to act on.

Order what remains by severity multiplied by how convincing the evidence is. A critical claim
with hand-wavy evidence ranks below a medium one with an exact traced path.

Return an entry for EVERY index. Be terse in reason - one clause.`,
  { label: 'triage + rank', phase: 'Triage', model: 'fable', effort: 'medium', schema: RANK_SCHEMA },
)

const order = (triage && triage.ranked) || deduped.map((_, i) => ({ index: i, keep: true, reason: '' }))
const kept = order
  .filter((r) => r.keep && deduped[r.index])
  .map((r) => deduped[r.index])

log(`Triage kept ${kept.length} of ${deduped.length}`)

const toVerify = kept.slice(0, MAX_VERIFY)
if (kept.length > MAX_VERIFY) {
  log(`CAP: verifying top ${MAX_VERIFY}; ${kept.length - MAX_VERIFY} lower-ranked findings go to the report unverified`)
}

// ---------------------------------------------------------------------------
// Phase: Verify - perspective-diverse, refutation-biased, with tiebreak
// ---------------------------------------------------------------------------
phase('Verify')

const verified = await parallel(toVerify.map((f, i) => async () => {
  const votes = await parallel(VERIFY_LENSES.map((lens) => () => agent(
    `${REPO_RULES}

Adversarially verify this claimed bug. Your job is to REFUTE it. Findings from parallel hunts
are wrong more often than they are right, and an unnecessary "fix" is a new bug.
Default to real=false when uncertain.

CLAIM:
${JSON.stringify(f, null, 2)}

YOUR LENS - ${lens.key}:
${lens.ask}

Read the actual code before deciding. Do not edit anything. Do not trust the claim's own
evidence string - re-derive it.`,
    { label: `verify:${lens.key}:${i + 1}`, phase: 'Verify', model: 'opus', effort: 'high', schema: VERDICT_SCHEMA },
  )))

  const valid = votes.filter(Boolean)
  if (valid.length < 2) return { finding: f, verdict: null, real: false }

  // Disagreement -> spend one more Opus call to break the tie.
  if (valid[0].real !== valid[1].real) {
    const tie = await agent(
      `${REPO_RULES}

Adversarially verify this claimed bug. Default to real=false when uncertain.

CLAIM:
${JSON.stringify(f, null, 2)}

Reviewer A (${VERIFY_LENSES[0].key}) said real=${valid[0].real}: ${valid[0].explanation}
Reviewer B (${VERIFY_LENSES[1].key}) said real=${valid[1].real}: ${valid[1].explanation}

YOUR LENS - ${TIEBREAK_LENS.key}:
${TIEBREAK_LENS.ask}`,
      { label: `verify:tiebreak:${i + 1}`, phase: 'Verify', model: 'opus', effort: 'high', schema: VERDICT_SCHEMA },
    )
    return { finding: f, verdict: tie, real: !!(tie && tie.real) }
  }

  return { finding: f, verdict: valid[0], real: valid[0].real }
}))

const confirmed = verified.filter(Boolean).filter((v) => v.real)
log(`Verification confirmed ${confirmed.length} of ${toVerify.length}`)

// ---------------------------------------------------------------------------
// Phase: Fix - SERIAL. Every agent shares one working directory, so parallel
// edits would corrupt each other's diffs. One commit per fix, so a rejected
// fix is a single clean revert.
// ---------------------------------------------------------------------------
phase('Fix')

const fixQueue = confirmed.slice(0, MAX_FIX)
if (confirmed.length > MAX_FIX) {
  log(`CAP: fixing top ${MAX_FIX}; ${confirmed.length - MAX_FIX} confirmed findings go to the report with a proposed diff only`)
}

const fixResults = []
for (let i = 0; i < fixQueue.length; i++) {
  const { finding, verdict } = fixQueue[i]

  const fix = await agent(
    `${REPO_RULES}

Fix ONE confirmed bug. You are working serially on branch ${BRANCH} - no other agent is editing
files right now, but stay inside this bug's blast radius.

CONFIRMED BUG:
${JSON.stringify(finding, null, 2)}

VERIFIER'S ASSESSMENT:
${JSON.stringify(verdict, null, 2)}

Tests: npm test runs the node:assert scripts in src/lib, then the Jest + @testing-library/react-native
component tests.

Required order - do not skip step 1:
1. Write a regression test that FAILS against the current code. Run it and confirm it fails for
   the right reason. Choose the tier the way CLAUDE.md's Tests section says: prefer extracting the
   decision into a src/lib module with a node:assert test, and use a component test only for a real
   rendering or interaction bug.
2. Make the smallest fix that makes it pass. Follow the surrounding code's style.
3. Run \`npm test\` and \`npx tsc --noEmit\`. BOTH must be clean.
4. Commit ONLY the files for this one fix, with a message describing the bug and the fix.

If you cannot write a failing test first (genuinely iOS-native-only, or purely visual), say so
in notes, set testFailedBeforeFix=false, and still make the fix with tsc clean - but be
conservative.

If the fix turns out to be riskier than the bug, or the bug does not actually reproduce when you
read the code closely, make NO change: set applied=false and explain. That is a valid, valuable
outcome. Do not force a fix.`,
    { label: `fix:${i + 1}/${fixQueue.length}`, phase: 'Fix', model: 'sonnet', effort: 'high', schema: FIX_SCHEMA },
  )

  if (!fix || !fix.committed) {
    fixResults.push({ finding, fix, review: null, reverted: false })
    continue
  }

  const review = await agent(
    `${REPO_RULES}

Review the most recent commit on branch ${BRANCH}. Run \`git show HEAD\` and read the full diff.

It was intended to fix:
${JSON.stringify(finding, null, 2)}

The implementer reported:
${JSON.stringify(fix, null, 2)}

Accept ONLY if all of these hold: the diff actually addresses the stated bug; it introduces no
new bug; it does not widen scope beyond this fix; the regression test genuinely tests the bug
rather than tautologically asserting the new implementation; and the style matches the
surrounding code.

A plausible-looking but wrong fix is expensive.
Reject when in doubt. Do not edit anything - you are reviewing only.`,
    { label: `review:${i + 1}/${fixQueue.length}`, phase: 'Fix', model: 'opus', effort: 'high', schema: REVIEW_SCHEMA },
  )

  let reverted = false
  if (review && review.accept === false) {
    log(`Fix ${i + 1} rejected by review - reverting`)
    await agent(
      `On branch ${BRANCH} in the Capsule repo, run \`git revert --no-edit HEAD\` to revert the
most recent commit, which was rejected in review for this reason: ${review.explanation}

Then run \`npm test\` and \`npx tsc --noEmit\` to confirm the tree is clean again, and report the
output. Do nothing else - do not attempt to re-fix the bug.`,
      { label: `revert:${i + 1}`, phase: 'Fix', model: 'sonnet', effort: 'low', schema: BUILD_SCHEMA },
    )
    reverted = true
  }

  fixResults.push({ finding, fix, review, reverted })
}

// ---------------------------------------------------------------------------
// Phase: Report
// ---------------------------------------------------------------------------
phase('Report')

const landed = fixResults.filter((r) => r.fix && r.fix.committed && !r.reverted)
const unfixed = [
  ...fixResults.filter((r) => !r.fix || !r.fix.committed || r.reverted),
  ...confirmed.slice(MAX_FIX).map((c) => ({ finding: c.finding, fix: null, review: null, reverted: false })),
]
const unverified = kept.slice(MAX_VERIFY)
const refuted = verified.filter(Boolean).filter((v) => !v.real)

await agent(
  `Write the final report for this bug hunt to audits/BUG_HUNT_${RUN_DATE}.md in the Capsule repo.

Branch: ${BRANCH}

FIXES THAT LANDED (${landed.length}):
${JSON.stringify(landed, null, 2)}

CONFIRMED BUT NOT FIXED (${unfixed.length}) - include the proposed fix for each so the user can
act on it:
${JSON.stringify(unfixed, null, 2)}

REFUTED BY VERIFICATION (${refuted.length}) - list briefly with the refutation reason, so nobody
re-reports them later:
${JSON.stringify(refuted.map((r) => ({ title: r.finding.title, file: r.finding.file, why: r.verdict && r.verdict.explanation })), null, 2)}

FOUND BUT NEVER VERIFIED (${unverified.length}, dropped by the top-${MAX_VERIFY} cap) - list as
unvetted leads, clearly labelled as NOT confirmed:
${JSON.stringify(unverified.map((f) => ({ title: f.title, file: f.file, severity: f.severity })), null, 2)}

Structure: summary table first, then Landed fixes, then Confirmed-not-fixed, then Unvetted leads,
then Refuted.

The reader is the app's developer, who has not seen the hunt or the JSON above. Write in plain, full
sentences. For each landed or confirmed bug, say what a user would experience, what in the code
causes it (with file:line), and what the fix does or would do. Explain any term that came from the
hunt itself, such as a lens or dimension name, or leave it out. Keep table cells to short facts and
put the explanation in the text below the table.

Write the file and commit it. Return a short plain-text summary for the user, in full sentences and
with no markdown headers: what landed, what needs their decision, and anything that broke.`,
  { label: 'final report', phase: 'Report', model: 'fable', effort: 'medium' },
)

return {
  branch: BRANCH,
  rawFindings: rawFindings.length,
  afterDedupe: deduped.length,
  triaged: kept.length,
  verified: toVerify.length,
  confirmed: confirmed.length,
  fixesLanded: landed.length,
  fixesReverted: fixResults.filter((r) => r.reverted).length,
  confirmedNotFixed: unfixed.length,
  unvettedLeads: unverified.length,
  reportPath: `audits/BUG_HUNT_${RUN_DATE}.md`,
}
