// Which Sentry environment a build reports as.
//
// Release builds put on a cabled iPhone from the Mac carry app.json's
// ios.buildNumber ("1"), while EAS assigns its own auto-incremented numbers, so
// the native build number identifies them with no flag to remember. iOS only: a
// first Android EAS build could legitimately be versionCode 1. Anything unknown
// resolves to production.

type Build = {
  isDev: boolean;
  platform: string;
  nativeBuildVersion: string | null | undefined;
};

export function isLocalReleaseBuild({ isDev, platform, nativeBuildVersion }: Build): boolean {
  return !isDev && platform === 'ios' && nativeBuildVersion === '1';
}

export function sentryEnvironment({ override, ...build }: Build & { override?: string }): string {
  if (override) return override;
  if (build.isDev) return 'development';
  return isLocalReleaseBuild(build) ? 'local' : 'production';
}
