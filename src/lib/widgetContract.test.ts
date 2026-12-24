// Run with: npx tsx src/lib/widgetContract.test.ts
// The widgets read a JSON file that TypeScript writes and Swift decodes, then
// decide what to show in Swift. This compiles the real Swift decoder
// (CapsuleWidgetData.swift) and logic (WidgetLogic.swift) and feeds them a
// snapshot from the real TS builder, so a renamed key or a wrong rule fails here
// instead of showing up as an empty widget on someone's home screen.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildWidgetSnapshot, type WidgetRow } from './widgetSnapshot';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.parse('2027-01-10T12:00:00.000Z');
const at = (offset: number) => new Date(NOW + offset).toISOString();

function row(id: string, over: Partial<WidgetRow>): WidgetRow {
  return {
    id, title: `Title ${id}`, owner_id: 'owner', status: 'active', unlock_at: at(DAY),
    unlock_mode: 'time', contribution_start_at: null, contribution_lock_at: null,
    created_at: at(-10 * DAY), unlocked_at: null, cover_key: null, archived_at: null,
    role: 'contributor', ...over,
  };
}

const WED_OPENS = 2 * DAY + 4 * HOUR + 30 * MIN;
const rows: WidgetRow[] = [
  // The usual countdown: cover, count, adding closes in 20 h.
  row('wed', { title: 'Sam & Jo’s "Wedding"', unlock_at: at(WED_OPENS), contribution_lock_at: at(20 * HOUR), role: 'owner' }),
  // A viewer's capsule, nothing in it yet.
  row('nye', { unlock_at: at(12 * DAY + HOUR), role: 'viewer' }),
  // Date and together, adding starts in an hour.
  row('both', { unlock_mode: 'both', unlock_at: at(3 * HOUR), contribution_start_at: at(HOUR) }),
  // Proximity: the placeholder date must not reach the widget.
  row('tog', { unlock_mode: 'proximity', unlock_at: '2099-01-01T00:00:00.000Z' }),
  // Its date passed but the unlock cron has not flipped it yet.
  row('past', { unlock_at: at(-30 * MIN) }),
  // Opened two hours ago.
  row('op', { status: 'unlocked', unlock_at: at(-2 * HOUR), unlocked_at: at(-2 * HOUR) }),
  // A together capsule opened with no record of when.
  row('op2', { status: 'unlocked', unlock_mode: 'proximity', unlock_at: '2099-01-01T00:00:00.000Z' }),
];
// Counts: a number, zero, one, and unknown (tog).
const snapshot = buildWidgetSnapshot(
  rows,
  { counts: { wed: 86, nye: 0, both: 1, past: 5, op: 1, op2: 0 }, coverFiles: { wed: 'wed-1a2b3c4d.jpg' } },
  NOW,
);

type CapsuleResult = {
  display: string; canAdd: boolean; badge: string; badgeSmall: string; openedLine: string;
  subtitle: string; units: string | null; ring: string | null; progress: number; spoken: string;
};
type Moment = {
  ordered: string[]; heroSmall: string; hero: string; rows: string[]; addTarget: string | null;
  capsules: Record<string, CapsuleResult>;
};
type Output = { decoded: unknown[]; moments: Moment[]; entries: number[] };

const MAIN = `
import Foundation

let args = CommandLine.arguments
let data = try Data(contentsOf: URL(fileURLWithPath: args[1]))
let snapshot = try JSONDecoder().decode(WidgetSnapshot.self, from: data)
let list = snapshot.capsules
let dates = args.dropFirst(2).map { Date(timeIntervalSince1970: Double($0)! / 1000) }

func orNull(_ value: Any?) -> Any { value ?? NSNull() }

// Optionals are omitted by the synthesized encoder, so nulls are restored here
// for a key-by-key comparison with what TS wrote.
let decoded: [[String: Any]] = try list.map { c in
  var object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(c)) as! [String: Any]
  for key in ["opensAtMs", "openedAtMs", "mediaCount", "addFromMs", "addUntilMs", "coverFile"]
  where object[key] == nil { object[key] = NSNull() }
  return object
}

let moments: [[String: Any]] = dates.map { now in
  var results: [String: Any] = [:]
  for c in list {
    let display = WidgetLogic.display(c, at: now)
    var name = "together"
    var units: String? = nil
    var ring: String? = nil
    if display == .opened { name = "opened" }
    if case .countdown(let opensAt) = display {
      name = "countdown"
      units = WidgetLogic.countdownUnits(until: opensAt, from: now)?
        .map { "\\($0.value) \\($0.unit)" }.joined(separator: " ")
      ring = WidgetLogic.ringUnit(until: opensAt, from: now).map { "\\($0.value) \\($0.unit)" }
      let range = WidgetLogic.timerRange(c, until: opensAt)
      precondition(range.lowerBound < now && range.upperBound == opensAt)
    }
    var subtitle = "timer"
    if case .text(let value) = WidgetLogic.subtitle(c, at: now) { subtitle = value }
    results[c.id] = [
      "display": name,
      "canAdd": WidgetLogic.canAdd(c, at: now),
      "badge": WidgetLogic.badge(c, compact: false, at: now).text,
      "badgeSmall": WidgetLogic.badge(c, compact: true, at: now).text,
      "openedLine": WidgetLogic.openedLine(c),
      "subtitle": subtitle,
      "units": orNull(units),
      "ring": orNull(ring),
      "progress": WidgetLogic.progress(c, at: now),
      "spoken": WidgetLogic.accessibilityText(c, at: now),
    ] as [String: Any]
  }
  return [
    "ordered": WidgetLogic.ordered(list, at: now).map { $0.id },
    "heroSmall": orNull(WidgetLogic.hero(list, small: true, at: now)?.id),
    "hero": orNull(WidgetLogic.hero(list, small: false, at: now)?.id),
    "rows": WidgetLogic.rows(list, at: now).map { $0.id },
    "addTarget": orNull(WidgetLogic.addTarget(list, at: now)?.id),
    "capsules": results,
  ]
}

let output: [String: Any] = [
  "decoded": decoded,
  "moments": moments,
  "entries": WidgetLogic.entryDates(list, from: dates[0]).map { ($0.timeIntervalSince1970 * 1000).rounded() },
]
print(String(data: try JSONSerialization.data(withJSONObject: output), encoding: .utf8)!)
`;

function hasSwift(): boolean {
  // Darwin only: the store uses App Group APIs that Linux Foundation lacks.
  if (process.platform !== 'darwin') return false;
  try {
    execFileSync('swiftc', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function run(): void {
  const root = join(__dirname, '..', '..');
  const dir = mkdtempSync(join(tmpdir(), 'widget-contract-'));
  try {
    const json = join(dir, 'snapshot.json');
    const main = join(dir, 'main.swift');
    const bin = join(dir, 'contract');
    writeFileSync(json, JSON.stringify(snapshot));
    writeFileSync(main, MAIN);
    execFileSync('swiftc', [
      join(root, 'modules/expo-live-activity/ios/CapsuleWidgetData.swift'),
      join(root, 'targets/liveactivity/WidgetLogic.swift'),
      main, '-o', bin, '-module-cache-path', join(dir, 'modules'),
    ], { stdio: ['ignore', 'ignore', 'inherit'] });

    // now, adding open for `both`, 30 min before it, just after it, tomorrow, past wed.
    const offsets = [0, HOUR + MIN, 2 * HOUR + 30 * MIN, 3 * HOUR + 5000, DAY + 5000, 3 * DAY];
    const out: Output = JSON.parse(
      execFileSync(bin, [json, ...offsets.map(o => String(NOW + o))], { encoding: 'utf8' }),
    );
    const [now, adding, soon, bothPassed, tomorrow, later] = out.moments;

    // Every key and value TS wrote survives the Swift decoder.
    assert.deepEqual(out.decoded, snapshot.capsules);

    // Dated by date, then together, then opened newest first (unknown time last).
    assert.deepEqual(now.ordered, ['both', 'wed', 'nye', 'tog', 'past', 'op', 'op2']);
    // The small widget leads with what just opened; the others with what is next.
    assert.equal(now.heroSmall, 'past');
    assert.equal(now.hero, 'both');
    assert.deepEqual(now.rows, ['wed', 'nye']);
    // A day later neither is news any more.
    assert.equal(tomorrow.heroSmall, 'wed');

    // A passed `time` date reads as opened before the server says so.
    assert.equal(now.capsules.past.display, 'opened');
    assert.equal(now.capsules.past.openedLine, '5 memories to see');
    assert.equal(now.capsules.op.openedLine, '1 memory to see');
    assert.equal(now.capsules.op2.openedLine, 'Open now');
    // A passed `both` date never means open.
    assert.equal(bothPassed.capsules.both.display, 'together');
    assert.equal(bothPassed.capsules.both.subtitle, 'Opens when you’re together');
    assert.equal(now.capsules.tog.display, 'together');

    // Unknown and zero counts are never printed as numbers.
    assert.equal(now.capsules.wed.badge, '86 inside');
    assert.equal(now.capsules.wed.badgeSmall, '86');
    assert.equal(now.capsules.both.badge, '1 inside');
    assert.equal(now.capsules.nye.badge, 'Locked');
    assert.equal(now.capsules.tog.badge, 'Locked');
    assert.equal(now.capsules.op.badge, 'Open');

    // Camera: not before adding starts, not after it closes, never for viewers.
    assert.equal(now.capsules.both.canAdd, false);
    assert.equal(now.addTarget, 'wed');
    assert.equal(adding.capsules.both.canAdd, true);
    assert.equal(adding.addTarget, 'both');
    assert.equal(tomorrow.capsules.wed.canAdd, false);
    assert.equal(now.capsules.nye.canAdd, false);
    assert.equal(now.capsules.past.canAdd, false);

    // Whole units round down.
    assert.equal(now.capsules.wed.units, '2 days 4 hrs');
    assert.equal(now.capsules.wed.ring, '2 days');
    assert.equal(now.capsules.wed.subtitle, 'Opens in 2 days');
    assert.equal(now.capsules.nye.subtitle, 'Opens in 12 days');
    // Zero hours is dropped, and one day is singular.
    assert.equal(tomorrow.capsules.wed.units, '1 day 4 hrs');
    assert.equal(tomorrow.capsules.nye.units, '11 days');
    // Under 24 h a timer replaces the numbers; the ring still counts hours.
    assert.equal(now.capsules.both.units, null);
    assert.equal(now.capsules.both.ring, '3 hrs');
    // Under an hour even the ring and the subtitle tick.
    assert.equal(soon.capsules.both.ring, null);
    assert.equal(soon.capsules.both.subtitle, 'timer');
    assert.equal(later.capsules.wed.display, 'opened');

    assert.equal(now.capsules.wed.spoken, 'Sam & Jo’s "Wedding", opens in 2 days, 86 inside');
    assert.equal(now.capsules.wed.progress, (10 * DAY) / (10 * DAY + WED_OPENS));
    assert.equal(now.capsules.op.progress, 1);

    // Timeline: now first, sorted, unique, capped, within the next day.
    assert.equal(out.entries[0], NOW);
    assert.ok(out.entries.length > 10 && out.entries.length <= 30);
    assert.deepEqual(out.entries, [...new Set(out.entries)].sort((a, b) => a - b));
    assert.ok(out.entries.every(e => e <= NOW + DAY));
    // Entries land just after `both` opens, adding starts, and wed's adding closes.
    for (const offset of [3 * HOUR, HOUR, 20 * HOUR]) assert.ok(out.entries.includes(NOW + offset + 1000));
    // Ticks follow each capsule's own minutes (wed opens at :30), not the clock.
    assert.ok(out.entries.includes(NOW + 30 * MIN + 1000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log('widgetContract: all assertions passed');
}

if (hasSwift()) run();
else console.log('widgetContract: skipped (needs swiftc on macOS)');
