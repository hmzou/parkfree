/**
 * Opens every screen once, in a browser without internet, to see that the app starts:
 * npm run check:start (needs Google Chrome). Updates skip the stores and their reviewers,
 * and one that crashes at the start would leave every driver with an empty screen.
 */
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// The browser decides which of them the app speaks
const LANGUAGES = ['en', 'fr'].map(name => JSON.parse(readFileSync(join(ROOT, `src/i18n/${name}.json`), 'utf8')));
/** Words that no other screen shows */
const SCREENS = {
  '/': texts => texts.map.scanSign,
  '/history': texts => texts.history.empty,
  '/profile': texts => texts.profile.counting,
  '/account': texts => texts.account.startTitle,
  '/scan': texts => texts.scan.title,
};
const CHROME = process.env.CHROME
  ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(existsSync);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const work = mkdtempSync(join(tmpdir(), 'parkfree-start-'));
const site = join(work, 'site');
let failures = 0;

try {
  execFileSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', site], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    // Settings of no real project
    env: {
      ...process.env, CI: '1', EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', MAPBOX_ACCESS_TOKEN: 'pk.demo',
      FIREBASE_API_KEY: 'demo', FIREBASE_PROJECT_ID: 'demo-parkfree', FIREBASE_APP_ID: 'demo', FIREBASE_AUTH_DOMAIN: 'localhost',
    },
  });

  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = extname(path) && existsSync(join(site, path)) ? join(site, path) : join(site, 'index.html');
    response.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
    response.end(readFileSync(file));
  });
  await new Promise(ready => server.listen(0, '127.0.0.1', ready));
  const address = `http://127.0.0.1:${server.address().port}`;

  await Promise.all(Object.entries(SCREENS).map(async ([path, words], n) => {
    const { stdout: page, stderr: log } = await promisify(execFile)(CHROME, [
      '--headless=new', '--no-first-run', '--no-sandbox', `--user-data-dir=${join(work, `chrome-${n}`)}`,
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--enable-logging=stderr',
      '--virtual-time-budget=20000', '--dump-dom', `${address}${path}`,
    ], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
    const shows = words => LANGUAGES.some(texts => page.includes(words(texts)));
    const problem = shows(texts => texts.errors.crashTitle) ? 'shows the error screen'
      : /"Uncaught [^"]*/.exec(log)?.[0].slice(1) ?? (shows(words) ? null : 'stays empty');
    if (problem) failures++;
    console.log(problem ? `FAIL ${path} ${problem}` : `ok   ${path}`);
  }));
  server.close();
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(failures ? 1 : 0);
