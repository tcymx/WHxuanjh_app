import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MOBILE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.resolve(MOBILE_DIR, '..', 'public');
const TARGET_DIR = path.join(MOBILE_DIR, 'www');

await fs.rm(TARGET_DIR, { recursive: true, force: true });
await fs.cp(SOURCE_DIR, TARGET_DIR, { recursive: true });
console.log(`Prepared ${path.relative(MOBILE_DIR, TARGET_DIR)} from ../public`);
