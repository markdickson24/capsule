import assert from 'node:assert/strict';

const { addSplashRootView } = require('../../plugins/withSplashRootView');

const template = `class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  // Extension point for config-plugins
}
`;

// A fresh prebuild gets the override, in the splash colour.
const once = addSplashRootView(template, '#FC6A5B');
assert.ok(once.includes('super.customize(rootView)'));
assert.ok(once.includes('UIColor(red: 252/255, green: 106/255, blue: 91/255, alpha: 1)'));

// Prebuild without --clean runs the plugin over its own output.
assert.equal(addSplashRootView(once, '#FC6A5B'), once);

// Changing the splash colour replaces the old one rather than adding a second override.
const recolored = addSplashRootView(once, '#000000');
assert.equal(recolored.match(/func customize/g)?.length, 1);
assert.ok(recolored.includes('red: 0/255'));

// An Expo upgrade that renames the class must fail the build, not bring the black flash back.
assert.throws(() => addSplashRootView('class AppDelegate {\n}\n', '#FC6A5B'), /not found/);

// Another override would not compile alongside this one.
assert.throws(
  () => addSplashRootView(template.replace('plugins\n', 'plugins\n  override func customize(_ v: UIView) {}\n'), '#FC6A5B'),
  /already overrides/,
);

// No colour in the config.
assert.throws(() => addSplashRootView(template, undefined), /#RRGGBB/);

console.log('splashRootViewPlugin: all assertions passed');
