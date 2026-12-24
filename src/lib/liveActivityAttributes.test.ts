import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Swift shared by app and widget extension must be ONE source compiled into
// both targets. It's a symlink, but if any tooling replaces it with a copy, the
// two can drift: ActivityKit silently stops matching the activity type, or the
// widgets stop decoding what the app writes. Compare contents, which holds
// either way.
for (const file of ['CapsuleActivityAttributes.swift', 'CapsuleWidgetData.swift']) {
  const canonical = readFileSync(`modules/expo-live-activity/ios/${file}`, 'utf8');
  const target = readFileSync(`targets/liveactivity/${file}`, 'utf8');

  assert.equal(
    target,
    canonical,
    `targets/liveactivity/${file} has drifted from the canonical copy in modules/expo-live-activity/ios/ — re-create the symlink.`
  );
}

console.log('liveActivityAttributes drift guard passed');
