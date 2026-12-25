// iOS paints React's root view systemBackgroundColor (black in dark mode) until
// the first frame, which shows between the launch screen and the opening
// animation. This gives the root view the splash colour instead.
const { withAppDelegate } = require('expo/config-plugins');

const BEGIN = '  // @generated begin splash-root-view';
const END = '  // @generated end splash-root-view';
const ANCHOR = /class\s+ReactNativeDelegate\s*:\s*ExpoReactNativeFactoryDelegate\s*\{[^\n]*\n/;

function swiftColor(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  if (!m) throw new Error(`withSplashRootView: splash.backgroundColor must be #RRGGBB, got ${hex}`);
  const [r, g, b] = m.slice(1).map(v => `${parseInt(v, 16)}/255`);
  return `UIColor(red: ${r}, green: ${g}, blue: ${b}, alpha: 1)`;
}

function addSplashRootView(source, hex) {
  const block = [
    BEGIN,
    '  override func customize(_ rootView: UIView) {',
    '    super.customize(rootView)',
    `    rootView.backgroundColor = ${swiftColor(hex)}`,
    '  }',
    END,
    '',
  ].join('\n');
  // Drop an earlier run's block, so a re-run replaces it.
  const clean = source.replace(new RegExp(`${BEGIN}\\n[\\s\\S]*?${END}\\n`), '');
  if (!ANCHOR.test(clean)) {
    throw new Error(
      'withSplashRootView: `class ReactNativeDelegate: ExpoReactNativeFactoryDelegate` not found in AppDelegate. ' +
        'The Expo template changed; update plugins/withSplashRootView.js.',
    );
  }
  if (/func\s+customize\s*\(/.test(clean)) {
    throw new Error('withSplashRootView: AppDelegate already overrides customize(_:); merge the two by hand.');
  }
  return clean.replace(ANCHOR, match => match + block);
}

module.exports = function withSplashRootView(config) {
  return withAppDelegate(config, cfg => {
    if (cfg.modResults.language !== 'swift') {
      throw new Error(`withSplashRootView: expected a Swift AppDelegate, got ${cfg.modResults.language}`);
    }
    const color = cfg.ios?.splash?.backgroundColor ?? cfg.splash?.backgroundColor;
    cfg.modResults.contents = addSplashRootView(cfg.modResults.contents, color);
    return cfg;
  });
};
module.exports.addSplashRootView = addSplashRootView;
