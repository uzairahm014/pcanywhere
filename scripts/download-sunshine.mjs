import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetDir = path.join(root, 'work');
const fileName = 'Sunshine-Windows-AMD64-lite.zip';
const target = path.join(targetDir, fileName);
const expectedHash = '30ba66032b8d29593967079137943a9155ecce291e839bbce790d0cdfeb9c917';
const url = 'https://github.com/OpenstreamCo/Sunshine-Web-RTC/releases/download/v2026.1124.224937/Sunshine-Windows-AMD64-lite.zip';

async function sha256(file) { return createHash('sha256').update(await readFile(file)).digest('hex'); }

await mkdir(targetDir, { recursive: true });
try {
  const existing = await stat(target);
  if (existing.size > 20_000_000) {
    const hash = await sha256(target);
    if (hash === expectedHash) { console.log(`Verified existing Sunshine WebRTC archive: ${target}`); process.exit(0); }
    throw new Error(`The existing Sunshine archive does not match the pinned SHA-256: ${target}`);
  }
} catch (error) { if (error.code !== 'ENOENT') throw error; }

const response = await fetch(url, { redirect: 'follow' });
if (!response.ok || !response.body) throw new Error(`Sunshine download failed with HTTP ${response.status}.`);
await pipeline(response.body, createWriteStream(target));
const resultHash = await sha256(target);
if (resultHash !== expectedHash) throw new Error(`Sunshine archive hash mismatch. Expected ${expectedHash}, received ${resultHash}.`);
console.log(`Downloaded and verified Sunshine WebRTC archive: ${target}`);
