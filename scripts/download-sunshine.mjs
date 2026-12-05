import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetDir = path.join(root, 'work');
const fileName = 'Sunshine-Windows-AMD64-lite.zip';
const target = path.join(targetDir, fileName);
const metadataFile = path.join(targetDir, 'Sunshine-WebRTC-ARCHIVE.txt');
const repository = 'OpenstreamCo/Sunshine-Web-RTC';
const releasesUrl = `https://api.github.com/repos/${repository}/releases?per_page=10`;
const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'PC-Anywhere-release-builder',
  'X-GitHub-Api-Version': '2022-11-28',
};

async function sha256(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex');
}

const releasesResponse = await fetch(releasesUrl, { headers });
if (!releasesResponse.ok) throw new Error(`Sunshine release lookup failed with HTTP ${releasesResponse.status}.`);
const releases = await releasesResponse.json();
if (!Array.isArray(releases)) throw new Error('The Sunshine release API returned an invalid response.');

const release = releases
  .filter((item) => !item.draft)
  .sort((a, b) => Date.parse(b.published_at || b.created_at) - Date.parse(a.published_at || a.created_at))
  .find((item) => item.assets?.some((asset) => asset.name === fileName && asset.browser_download_url && asset.digest));
if (!release) throw new Error(`No published Sunshine WebRTC release contains ${fileName} with a SHA-256 digest.`);

const asset = release.assets.find((item) => item.name === fileName);
const expectedHash = String(asset.digest || '').replace(/^sha256:/i, '').toLowerCase();
if (!/^[0-9a-f]{64}$/.test(expectedHash)) throw new Error(`Sunshine release ${release.tag_name} has no valid SHA-256 digest for ${fileName}.`);
const metadata = [
  `Repository: https://github.com/${repository}`,
  `Release: ${release.tag_name}`,
  `Asset: ${asset.name}`,
  `URL: ${asset.browser_download_url}`,
  `SHA-256: ${expectedHash}`,
  '',
].join('\n');

await mkdir(targetDir, { recursive: true });
try {
  const existing = await stat(target);
  if (existing.size > 20_000_000) {
    const hash = await sha256(target);
    if (hash === expectedHash) {
      await writeFile(metadataFile, metadata, 'utf8');
      console.log(`Verified Sunshine WebRTC ${release.tag_name} archive: ${target}`);
      process.exit(0);
    }
    console.warn(`Replacing cached Sunshine WebRTC archive with ${release.tag_name}.`);
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

await rm(target, { force: true });
const response = await fetch(asset.browser_download_url, { headers: { 'User-Agent': headers['User-Agent'] }, redirect: 'follow' });
if (!response.ok || !response.body) throw new Error(`Sunshine ${release.tag_name} download failed with HTTP ${response.status}.`);
await pipeline(response.body, createWriteStream(target));
const resultHash = await sha256(target);
if (resultHash !== expectedHash) {
  await rm(target, { force: true });
  throw new Error(`Sunshine archive hash mismatch for ${release.tag_name}. Expected ${expectedHash}, received ${resultHash}.`);
}
await writeFile(metadataFile, metadata, 'utf8');
console.log(`Downloaded and verified Sunshine WebRTC ${release.tag_name} archive: ${target}`);
