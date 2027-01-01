/**
 * Sends the app as it is on master to every phone that has ParkFree, without the
 * stores: npm run publish:update. Refuses what would break the app on those phones.
 * npm run native:save notes what the next store versions contain (see SETUP.md).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getConfig } from '@expo/config';
import { createFingerprintAsync, SourceSkips } from '@expo/fingerprint';
import { badSettings, NativeParts, needsStoreVersion, updateTitle } from './lib/updates';

const ROOT = join(__dirname, '..');
const SAVED = join(ROOT, 'native-parts.json');
const PLATFORMS = ['android', 'ios'] as const;
type Platform = typeof PLATFORMS[number];

const { exp } = getConfig(ROOT, { skipSDKVersionRequirement: true });
const runtimeVersion = String(exp.runtimeVersion);
const run = (command: string, ...args: string[]) => execFileSync(command, args, { cwd: ROOT, encoding: 'utf8' }).trim();

function stop(reason: string): never {
  console.error(`Not sent. ${reason}`);
  process.exit(1);
}

async function fingerprint(platform: Platform): Promise<string> {
  const { hash } = await createFingerprintAsync(ROOT, {
    platforms: [platform],
    silent: true,
    ignorePaths: ['eas.json'],
    // An update brings its own settings, and none of these reach the phone's side of the app
    sourceSkips: SourceSkips.ExpoConfigVersions | SourceSkips.ExpoConfigRuntimeVersionIfString
      | SourceSkips.ExpoConfigExtraSection | SourceSkips.PackageJsonScriptsAll | SourceSkips.GitIgnore,
  });
  return hash;
}

async function nativeParts(): Promise<NativeParts> {
  const [android, ios] = await Promise.all(PLATFORMS.map(fingerprint));
  return { runtimeVersion, android, ios };
}

function saved(): NativeParts | null {
  return existsSync(SAVED) ? JSON.parse(readFileSync(SAVED, 'utf8')) : null;
}

/** Only what everybody can see on GitHub and what passed the checks there */
async function checkSource(): Promise<void> {
  if (run('git', 'status', '--porcelain')) stop('There are changes that are not committed.');
  run('git', 'fetch', '--quiet', 'origin', 'master');
  const commit = run('git', 'rev-parse', 'HEAD');
  if (commit !== run('git', 'rev-parse', 'origin/master')) stop('This is not the latest master.');
  const repo = run('git', 'remote', 'get-url', 'origin').replace(/^.*github\.com[:/]/, '').replace(/\.git$/, '');
  const answer = await fetch(`https://api.github.com/repos/${repo}/commits/${commit}/check-runs`);
  const { check_runs: checks = [] } = await answer.json() as { check_runs?: { name: string; conclusion: string | null }[] };
  if (!checks.some(check => check.name === 'check' && check.conclusion === 'success')) {
    stop('GitHub has not finished checking this version, or found a mistake.');
  }
}

interface Manifest {
  id: string;
  extra?: { expoClient?: { extra?: Record<string, unknown> } };
}

/** What a phone gets when it asks now */
async function offered(platform: Platform): Promise<Manifest> {
  const answer = await fetch(String(exp.updates?.url), {
    headers: {
      accept: 'application/expo+json',
      'expo-protocol-version': '1',
      'expo-platform': platform,
      'expo-runtime-version': runtimeVersion,
      'expo-channel-name': 'production',
    },
  });
  if (!answer.ok) throw new Error(`Expo answered ${answer.status} for ${platform}`);
  return await answer.json() as Manifest;
}

async function save(): Promise<void> {
  const before = saved();
  const now = await nativeParts();
  const changed = before && (before.android !== now.android || before.ios !== now.ios);
  if (changed && before.runtimeVersion === now.runtimeVersion) {
    stop('The native part changed: raise runtimeVersion in app.config.ts first.');
  }
  writeFileSync(SAVED, `${JSON.stringify(now, null, 2)}\n`);
  console.log(`native-parts.json now stands for runtimeVersion ${runtimeVersion}.`);
}

async function publish(): Promise<void> {
  const bad = badSettings(exp.extra);
  if (bad.length > 0) stop(`These settings are missing or belong to a test database: ${bad.join(', ')}.`);
  const before = saved();
  const reason = before ? needsStoreVersion(before, await nativeParts()) : 'native-parts.json is missing.';
  if (reason) stop(reason);
  if (process.argv.includes('--check')) return console.log('This version could go out as an update.');
  await checkSource();

  const title = updateTitle(run('git', 'log', '-1', '--pretty=%s'), run('git', 'log', '-1', '--pretty=%b'));
  const updates = JSON.parse(run(
    'npx', '--yes', 'eas-cli', 'update', '--channel', 'production', '--environment', 'production', '--message', title,
    '--non-interactive', '--json',
  )) as { id: string; group: string; platform: Platform }[];

  for (const platform of PLATFORMS) {
    const manifest = await offered(platform);
    const mine = updates.find(update => update.platform === platform);
    const broken = badSettings(manifest.extra?.expoClient?.extra);
    if (manifest.id !== mine?.id) throw new Error(`Expo still hands out another version for ${platform}.`);
    if (broken.length > 0) {
      throw new Error(`The update for ${platform} lacks ${broken.join(', ')}. Take it back: npx eas-cli update:rollback ${mine.group}`);
    }
  }
  console.log(`Sent to Android and iPhone: ${title}`);
}

void (process.argv.includes('--save') ? save() : publish()).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
