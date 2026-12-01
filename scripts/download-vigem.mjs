import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = path.join(root, 'work', 'dependencies');
const assets = [
  {
    fileName: 'ViGEmBus_1.22.0_x64_x86_arm64.exe',
    url: 'https://github.com/nefarius/ViGEmBus/releases/download/v1.22.0/ViGEmBus_1.22.0_x64_x86_arm64.exe',
    expected: '89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a',
  },
  {
    fileName: 'ViGEmBus-LICENSE.txt',
    url: 'https://raw.githubusercontent.com/nefarius/ViGEmBus/v1.22.0/LICENSE',
    expected: '3959f6ca50466675190590dfd024585744b6456ae7d39a3222e6550d62882586',
  },
];

function sha256(buffer) { return createHash('sha256').update(buffer).digest('hex'); }

await mkdir(work, { recursive: true });
for (const asset of assets) {
  const target = path.join(work, asset.fileName);
  const temp = `${target}.${process.pid}.download`;
  try {
    const existing = await readFile(target);
    if (sha256(existing) === asset.expected) {
      console.log(`Verified cached ViGEmBus release file: ${target}`);
      continue;
    }
    throw new Error(`Cached ViGEmBus release file SHA-256 did not match: ${target}`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const response = await fetch(asset.url, { headers: { 'User-Agent': 'PC-Anywhere-release-builder' } });
  if (!response.ok) throw new Error(`ViGEmBus download failed for ${asset.fileName}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  const actual = sha256(data);
  if (actual !== asset.expected) throw new Error(`ViGEmBus SHA-256 mismatch for ${asset.fileName}: ${actual}`);
  try {
    await writeFile(temp, data, { flag: 'wx' });
    await rename(temp, target);
    console.log(`Downloaded and verified ViGEmBus release file: ${target}`);
  } finally {
    await rm(temp, { force: true });
  }
}
