import { spawnSync } from 'node:child_process';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hostDir = path.join(root, 'host');
const distDir = path.join(hostDir, 'dist');
const output = path.join(distDir, 'pc-anywhere-host.exe');
const configFile = path.join(distDir, 'sea-config.json');

await mkdir(distDir, { recursive: true });
await mkdir(path.join(distDir, 'web'), { recursive: true });
await cp(path.join(root, 'dist'), path.join(distDir, 'web'), { recursive: true, force: true });
const config = {
  main: path.join(hostDir, 'agent.cjs'),
  output,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
};
await writeFile(configFile, JSON.stringify(config, null, 2));
const result = spawnSync(process.execPath, ['--build-sea', configFile], { cwd: root, stdio: 'inherit' });
await rm(configFile, { force: true });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
console.log(`Built Windows user-session host: ${output}`);
