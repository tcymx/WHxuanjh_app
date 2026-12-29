import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const readPublic = (relative) => readFile(path.join(PUBLIC, relative), 'utf8');
const exists = (relative) => access(path.join(PUBLIC, relative));

test('PWA manifest declares a standalone, installable app with complete icon set', async () => {
  const manifest = JSON.parse(await readPublic('manifest.webmanifest'));
  assert.equal(manifest.short_name, '江城宣讲汇');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/?source=pwa');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.theme_color, '#0e6b4c');
  assert.ok(manifest.description.includes('宣讲会'));

  const icons = manifest.icons || [];
  assert.ok(icons.some((icon) => icon.sizes === '192x192' && icon.purpose === 'any'));
  assert.ok(icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'any'));
  assert.ok(icons.some((icon) => icon.sizes === '192x192' && icon.purpose === 'maskable'));
  assert.ok(icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable'));
  for (const icon of icons) {
    assert.match(icon.src, /^\/icons\/.+\.png$/);
    await exists(icon.src.slice(1));
  }

  assert.ok(Array.isArray(manifest.screenshots) && manifest.screenshots.length >= 2);
  for (const shot of manifest.screenshots) await exists(shot.src.slice(1));

  const shortcutUrls = new Set();
  for (const shortcut of manifest.shortcuts || []) {
    assert.ok(shortcut.name && shortcut.url.startsWith('/?'));
    assert.equal(shortcutUrls.has(shortcut.url), false, 'shortcut URLs must be unique');
    shortcutUrls.add(shortcut.url);
    for (const icon of shortcut.icons || []) await exists(icon.src.slice(1));
  }
  assert.ok(shortcutUrls.has('/?view=today'));
  assert.ok(shortcutUrls.has('/?view=online'));
  assert.ok(shortcutUrls.has('/?view=all'));
});

test('index.html wires iOS and Android install metadata without embedding event records', async () => {
  const html = await readPublic('index.html');
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/);
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon"[^>]+href="\/icons\/apple-touch-icon\.png"/);
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /name="mobile-web-app-capable" content="yes"/);
  assert.match(html, /id="install-banner"/);
  assert.match(html, /id="install-dialog"/);
  assert.match(html, /data-install-trigger/);
  assert.doesNotMatch(html, /ICON_PLACEHOLDER/);
  assert.equal(html.includes('event-card"'), false, 'the app shell carries no pre-rendered event rows');
  await exists('icons/apple-touch-icon.png');
});

test('service worker precaches every shell asset and bypasses /api for fresh data', async () => {
  const sw = await readPublic('sw.js');
  assert.match(sw, /const VERSION = '[^']+'/);
  assert.match(sw, /const SHELL_CACHE = `whu-talk-shell-\$\{VERSION\}`/);
  assert.match(sw, /cache\.addAll\(SHELL_ASSETS\)/);
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)\) return/);
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /cache\.match\(OFFLINE_DOCUMENT\)/);

  const assetsBlock = sw.match(/const SHELL_ASSETS = \[([\s\S]*?)\];/);
  assert.ok(assetsBlock, 'SHELL_ASSETS array must exist');
  const assets = [...assetsBlock[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.ok(assets.includes('/index.html'));
  assert.ok(assets.includes('/app.js'));
  assert.ok(assets.includes('/native/event-time.js'));
  assert.ok(assets.includes('/styles.css'));
  assert.ok(assets.includes('/manifest.webmanifest'));
  for (const asset of assets) {
    if (asset === '/') continue;
    assert.ok(asset.startsWith('/'), `shell asset should be root-relative: ${asset}`);
    await exists(asset.slice(1));
  }
});

test('settings drawer exposes theme and update controls and links to the About view', async () => {
  const html = await readPublic('index.html');
  assert.match(html, /id="settings-toggle"[^>]+aria-controls="settings-drawer"/);
  assert.match(html, /<dialog[^>]+id="settings-drawer"/);
  assert.match(html, /data-theme-choice="light"/);
  assert.match(html, /data-theme-choice="dark"/);
  assert.match(html, /id="connection-title">连接状态</);
  assert.match(html, /id="source-list"/);
  assert.equal(html.includes('href="#sources"'), false, 'the main page no longer has a sources link');
  assert.equal(html.includes('id="sources"'), false, 'the sources card moved into settings');
  assert.match(html, /id="check-update"/);
  assert.match(html, /id="update-download"/);
  assert.match(html, /id="open-about" href="#about-page"/);
  assert.match(html, /<main[^>]+id="about-page"[^>]+hidden/);
});

test('search box offers both online-only and offline-only quick filters', async () => {
  const html = await readPublic('index.html');
  const js = await readPublic('app.js');
  assert.match(html, /data-quick="online"[^>]*>[\s\S]*?只看线上/);
  assert.match(html, /data-quick="offline"[^>]*>[\s\S]*?只看线下/);
  assert.match(js, /action === 'offline'/);
  assert.match(js, /quick === 'offline'/);
});

test('update check compares versionCode and serves the APK through CapacitorHttp or /api/update', async () => {
  const js = await readPublic('app.js');
  assert.match(js, /UPDATE_MANIFEST_URL = 'https:\/\/raw\.githubusercontent\.com\//);
  assert.match(js, /fetch\('\.\/version\.json', \{ cache: 'no-store' \}\)/);
  assert.match(js, /fetch\('\/api\/update', \{ cache: 'no-store' \}\)/);
  assert.match(js, /createCapacitorHttpAdapter/);
  assert.match(js, /remote\.versionCode > local\.versionCode/);
  assert.match(js, /window\.open\(url, '_system'\)/);

  const sw = await readPublic('sw.js');
  assert.match(sw, /url\.pathname === '\/version\.json'\) return/);
});

test('front-end registers the service worker, supports install and share flows, and App shortcuts', async () => {
  const js = await readPublic('app.js');
  assert.match(js, /navigator\.serviceWorker\s*\.register\('\/sw\.js'/);
  assert.match(js, /addEventListener\('beforeinstallprompt'/);
  assert.match(js, /addEventListener\('appinstalled'/);
  assert.match(js, /promptEvent\.prompt\(\)/);
  assert.match(js, /data-install-trigger/);
  assert.match(js, /navigator\.share\(/);
  assert.match(js, /view === 'today'/);
  assert.match(js, /view === 'online'/);
  assert.match(js, /view === 'all'/);
  assert.match(js, /display-mode: standalone/);

  const css = await readPublic('styles.css');
  assert.match(css, /safe-area-inset-top/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /\.install-banner/);
  assert.match(css, /\.is-standalone \.install-chip/);
});
