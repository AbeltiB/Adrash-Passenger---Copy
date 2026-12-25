// EAS Build hook (see "eas-build-pre-install" in package.json).
//
// Readable crash reports need the source maps uploaded to Sentry, which needs a
// SENTRY_AUTH_TOKEN secret in EAS. Without the token the upload would fail the
// whole build, so switch it off then, and say so in the build log.

const { execFileSync } = require('child_process');

if (process.env.SENTRY_DISABLE_AUTO_UPLOAD === 'true') {
    console.log('Sentry upload is off for this build profile.');
} else if (process.env.SENTRY_AUTH_TOKEN) {
    console.log('SENTRY_AUTH_TOKEN found: source maps will be uploaded to Sentry.');
} else {
    console.warn('WARNING: no SENTRY_AUTH_TOKEN secret in EAS. Crash reports of this build will be hard to read.');
    // `set-env` exists on EAS workers and applies to all later build steps.
    execFileSync('set-env', ['SENTRY_DISABLE_AUTO_UPLOAD', 'true'], { stdio: 'inherit' });
}
