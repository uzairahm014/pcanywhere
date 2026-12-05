import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hostDir = path.join(root, 'host');
const distDir = path.join(hostDir, 'dist');
const output = path.join(distDir, 'pc-anywhere-host.exe');
const configFile = path.join(distDir, 'sea-config.json');
const versionedEntry = path.join(distDir, 'agent.versioned.cjs');
const packageInfo = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const hostSource = await readFile(path.join(hostDir, 'agent.cjs'), 'utf8');
if (!hostSource.includes('__PCAW_VERSION__')) throw new Error('The host version placeholder is missing.');
await mkdir(distDir, { recursive: true });
await writeFile(versionedEntry, hostSource.replaceAll('__PCAW_VERSION__', packageInfo.version));

await mkdir(path.join(distDir, 'web'), { recursive: true });
await cp(path.join(root, 'dist'), path.join(distDir, 'web'), { recursive: true, force: true });
const config = {
  main: versionedEntry,
  output,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
};
await writeFile(configFile, JSON.stringify(config, null, 2));
const result = spawnSync(process.execPath, ['--build-sea', configFile], { cwd: root, stdio: 'inherit' });
await rm(configFile, { force: true });
await rm(versionedEntry, { force: true });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Node SEA host build exited with status ${result.status}.`);
console.log(`Built Windows user-session host: ${output}`);
