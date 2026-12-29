import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (relative) => readFile(path.join(ROOT, relative), 'utf8');
const exists = (relative) => access(path.join(ROOT, relative));

test('Capacitor shell enables native HTTP, safe-area handling and bundles local web assets', async () => {
  const config = JSON.parse(await read('mobile/capacitor.config.json'));
  assert.equal(config.appId, 'com.jiangcheng.xuanjianghui');
  assert.equal(config.appName, '江城宣讲汇');
  assert.equal(config.webDir, 'www');
  assert.equal(config.plugins.CapacitorHttp.enabled, true, 'school requests must use native HTTP instead of browser CORS fetch');
  assert.equal(config.plugins.SystemBars.insetsHandling, 'css');
  assert.equal(config.plugins.SystemBars.style, 'LIGHT');
  assert.equal(config.server?.url, undefined, 'the APP must not load a remote website; it runs its bundled UI locally');

  const pkg = JSON.parse(await read('mobile/package.json'));
  assert.equal(pkg.dependencies['@capacitor/core'], '9.2.1');
  assert.equal(pkg.dependencies['@capacitor/android'], '9.2.1');
  assert.ok(pkg.scripts['prepare:web']);
  assert.ok(pkg.scripts['sync:android']);
  assert.ok(pkg.scripts['build:android']);

  await exists('mobile/scripts/prepare-web.mjs');
  await exists('mobile/scripts/build-android.mjs');
});

test('front-end chooses phone-side scrapers inside Capacitor and server API only for web mode', async () => {
  const js = await read('public/app.js');
  assert.match(js, /function detectNativeApp\(\)/);
  assert.match(js, /isNativePlatform\(\)/);
  assert.match(js, /async function apiFetch\(path, options = \{\}\)/);
  assert.match(js, /nativeRuntime\.request\(path, options\)/);
  assert.match(js, /await import\('\.\/native\/runtime\.js'\)/);
  assert.doesNotMatch(js, /^import .*native\/runtime\.js/m, 'web mode must not eagerly load the phone-side engine');
  assert.match(js, /state\.isNativeApp = detectNativeApp\(\)/);
  assert.match(js, /document\.body\.classList\.add\('is-native-app'\)/);
  assert.match(js, /手机直连/);
});

test('phone scraper modules are pure browser ES modules with no Node-only imports', async () => {
  for (const relative of ['public/native/http.js', 'public/native/sources.js', 'public/native/event-time.js', 'public/native/core-aggregator.js', 'public/native/aggregator.js', 'public/native/runtime.js']) {
    const code = await read(relative);
    assert.doesNotMatch(code, /from ['"]node:/, `${relative} must be bundleable into the WebView`);
    assert.doesNotMatch(code, /require\(/, `${relative} must use browser ES modules`);
  }
  const sources = await read('public/native/sources.js');
  for (const host of ['scc.whut.edu.cn', 'job.hust.edu.cn', 'hzau.91wllm.cn', 'xsjy.whu.edu.cn']) {
    assert.ok(sources.includes(host), `missing direct upstream host ${host}`);
  }
  await exists('public/vendor/fflate.js');
  await exists('public/vendor/fflate.LICENSE');
});

test('generated Android shell declares Internet access, local-only origin and a modern API level', async () => {
  const manifest = await read('mobile/android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /android:name="\.MainActivity"/);
  const variables = await read('mobile/android/variables.gradle');
  const minSdk = Number(variables.match(/minSdkVersion\s*=\s*(\d+)/)?.[1]);
  assert.ok(minSdk >= 26, 'Android 8.0+ is the declared support baseline');
  const strings = await read('mobile/android/app/src/main/res/values/strings.xml');
  assert.ok(strings.includes('江城宣讲汇'));
  await exists('mobile/android/app/src/main/res/values/strings.xml');
  await exists('mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png');
  await exists('mobile/android/app/src/main/res/drawable-port-xxxhdpi/splash.png');
});

test('source registry covers every school listed in 大学与信息来源网址.txt', async () => {
  const { SOURCE_DEFS, SOURCE_URLS } = await import('../public/native/sources.js');
  const lines = (await read('大学与信息来源网址.txt')).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const names = new Set(SOURCE_DEFS.map((source) => source.name));
  assert.equal(SOURCE_DEFS.length, lines.length);
  assert.equal(Object.keys(SOURCE_URLS).length, lines.length);
  for (const line of lines) {
    const [name, url] = line.split(/\s+/);
    assert.ok(url, `missing URL for ${name}`);
    assert.ok(names.has(name), `missing scraper for ${name}`);
  }
});
