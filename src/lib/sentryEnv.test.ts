import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isLocalReleaseBuild, sentryEnvironment } from './sentryEnv';

const release = { isDev: false, platform: 'ios' };
const eas = { ...release, nativeBuildVersion: '33' };
const local = { ...release, nativeBuildVersion: '1' };

// TestFlight / App Store build with an EAS-assigned number.
assert.equal(isLocalReleaseBuild(eas), false);
assert.equal(sentryEnvironment(eas), 'production');
// Release build put on a cabled iPhone from the Mac.
assert.equal(isLocalReleaseBuild(local), true);
assert.equal(sentryEnvironment(local), 'local');
// Build number the native side could not supply: doubt means production.
for (const nativeBuildVersion of [null, undefined]) {
  assert.equal(isLocalReleaseBuild({ ...release, nativeBuildVersion }), false);
  assert.equal(sentryEnvironment({ ...release, nativeBuildVersion }), 'production');
}
// Later EAS numbers that merely start with a 1.
assert.equal(sentryEnvironment({ ...release, nativeBuildVersion: '10' }), 'production');
assert.equal(sentryEnvironment({ ...release, nativeBuildVersion: '11' }), 'production');
// A first Android EAS build can legitimately be versionCode 1.
assert.equal(isLocalReleaseBuild({ ...local, platform: 'android' }), false);
assert.equal(sentryEnvironment({ ...local, platform: 'android' }), 'production');
// Metro dev build on a local binary.
assert.equal(isLocalReleaseBuild({ ...local, isDev: true }), false);
assert.equal(sentryEnvironment({ ...local, isDev: true }), 'development');
// A build that injects EXPO_PUBLIC_SENTRY_ENV.
assert.equal(sentryEnvironment({ ...local, override: 'preview' }), 'preview');
// EXPO_PUBLIC_SENTRY_ENV= left blank in .env.
assert.equal(sentryEnvironment({ ...eas, override: '' }), 'production');

// Detection relies on these config values: local builds are 1, EAS numbers its own.
const readJson = (path: string) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8'));
// Bumping this would make cabled builds report as production.
assert.equal(readJson('../../app.json').expo.ios.buildNumber, '1');
const easJson = readJson('../../eas.json');
// With a local version source, EAS builds would ship app.json's "1".
assert.equal(easJson.cli.appVersionSource, 'remote');
assert.equal(easJson.build.production.ios.autoIncrement, true);

console.log('sentryEnv: all assertions passed');
