import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Windows PowerShell installer sources stay ASCII-safe', () => {
  const installerRoot = path.join(projectRoot, 'installer');
  const scripts = readdirSync(installerRoot).filter((name) => name.endsWith('.ps1'));

  for (const name of scripts) {
    const source = readFileSync(path.join(installerRoot, name), 'utf8');
    assert.doesNotMatch(source, /[^\x00-\x7f]/, `${name} has characters Windows PowerShell may decode incorrectly`);
  }
});

test('release packaging writes UTF-8 BOMs and preserves setup diagnostics', () => {
  const packager = readFileSync(path.join(projectRoot, 'scripts', 'package-release.ps1'), 'utf8');
  const bootstrap = readFileSync(path.join(projectRoot, 'installer', 'SetupBootstrap.ps1'), 'utf8');
  const installer = readFileSync(path.join(projectRoot, 'installer', 'Install-PCAnywhere.ps1'), 'utf8');
  const hostBuilder = readFileSync(path.join(projectRoot, 'scripts', 'build-host.mjs'), 'utf8');
  const sunshineDownloader = readFileSync(path.join(projectRoot, 'scripts', 'download-sunshine.mjs'), 'utf8');

  assert.match(packager, /function Set-PowerShellUtf8Bom/);
  assert.match(packager, /param\(\[string\]\$OutputDirectory\)/);
  assert.match(packager, /\$payloadRoot -Filter '\*\.ps1'/);
  assert.match(packager, /Set-PowerShellUtf8Bom \(Join-Path \$iexpressRoot 'SetupBootstrap\.ps1'\)/);
  assert.match(bootstrap, /RedirectStandardOutput \$stdoutLog/);
  assert.match(bootstrap, /RedirectStandardError \$stderrLog/);
  assert.match(bootstrap, /Setup details: \$errorLog/);
  assert.match(installer, /\$shell\.Popup\(\$setupMessage,30,'PC Anywhere setup',64\)/);
  assert.match(hostBuilder, /hostSource\.replaceAll\('__PCAW_VERSION__', packageInfo\.version\)/);
  assert.match(sunshineDownloader, /const repository = 'OpenstreamCo\/Sunshine-Web-RTC'/);
  assert.match(sunshineDownloader, /api\.github\.com\/repos\/\$\{repository\}\/releases\?per_page=/);
  assert.match(sunshineDownloader, /asset\.digest/);
  assert.match(sunshineDownloader, /Sunshine-WebRTC-ARCHIVE\.txt/);
  assert.doesNotMatch(sunshineDownloader, /releases\/download\/v\d/);
});
