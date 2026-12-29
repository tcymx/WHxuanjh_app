import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MOBILE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.resolve(MOBILE_DIR, '..', 'public');
const TARGET_DIR = path.join(MOBILE_DIR, 'www');

await fs.rm(TARGET_DIR, { recursive: true, force: true });
await fs.cp(SOURCE_DIR, TARGET_DIR, { recursive: true });
const gradle = await fs.readFile(path.join(MOBILE_DIR, 'android', 'app', 'build.gradle'), 'utf8');
const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1]);
const versionName = gradle.match(/versionName\s+"([^"]+)"/)?.[1];
if (!Number.isInteger(versionCode) || !versionName) {
  throw new Error('无法从 android/app/build.gradle 读取版本号');
}
await fs.writeFile(path.join(TARGET_DIR, 'version.json'), `${JSON.stringify({ versionCode, versionName }, null, 2)}\n`, 'utf8');
console.log(`Prepared ${path.relative(MOBILE_DIR, TARGET_DIR)} from ../public`);
