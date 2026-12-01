import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

test('Vercel builds the Vite app into the directory it serves', () => {
  assert.equal(config.framework, 'vite');
  assert.equal(config.installCommand, 'npm ci');
  assert.equal(config.buildCommand, 'npm run build');
  assert.equal(config.outputDirectory, 'dist');
});

test('Vercel routes browser paths to the SPA entry with the documented fallback', () => {
  assert.equal(config.cleanUrls, undefined);
  assert.deepEqual(config.rewrites.at(-1), { source: '/(.*)', destination: '/index.html' });
});

test('Vercel routes app assets to the Vite output without catching API functions', () => {
  const rewrites = new Map(config.rewrites.map(({ source, destination }) => [source, destination]));
  assert.equal(rewrites.get('/app/assets/:path*'), '/assets/:path*');
  assert.equal(rewrites.has('/api/:path*'), false);
});
