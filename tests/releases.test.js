import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/releases.js';

function createResponse() {
  return {
    headers: {}, statusCode: 200, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

test('release endpoint stays empty until a GitHub repository is connected', async () => {
  const priorRepo = process.env.GITHUB_REPOSITORY;
  const priorConfigured = process.env.PC_ANYWHERE_GITHUB_REPOSITORY;
  const priorOwner = process.env.VERCEL_GIT_REPO_OWNER;
  const priorSlug = process.env.VERCEL_GIT_REPO_SLUG;
  delete process.env.GITHUB_REPOSITORY;
  delete process.env.PC_ANYWHERE_GITHUB_REPOSITORY;
  delete process.env.VERCEL_GIT_REPO_OWNER;
  delete process.env.VERCEL_GIT_REPO_SLUG;
  try {
    const response = createResponse();
    await handler({}, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.published, false);
    assert.equal(response.body.reason, 'repository_not_configured');
  } finally {
    for (const [key, value] of Object.entries({ GITHUB_REPOSITORY: priorRepo, PC_ANYWHERE_GITHUB_REPOSITORY: priorConfigured, VERCEL_GIT_REPO_OWNER: priorOwner, VERCEL_GIT_REPO_SLUG: priorSlug })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('release endpoint serves published platform assets and ignores other files', async () => {
  const priorRepo = process.env.GITHUB_REPOSITORY;
  const priorFetch = global.fetch;
  process.env.GITHUB_REPOSITORY = 'example/pc-anywhere';
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.github.com/repos/example/pc-anywhere/releases/latest');
    assert.equal(options.headers.Accept, 'application/vnd.github+json');
    return { ok: true, json: async () => ({
      tag_name: 'v1.1.0', name: 'PC Anywhere v1.1.0', html_url: 'https://github.com/example/pc-anywhere/releases/tag/v1.1.0', draft: false, prerelease: false,
      assets: [
        { name: 'PC-ANYWHERE-SETUP.exe', size: 500, browser_download_url: 'https://downloads.example/host.exe' },
        { name: 'PC-ANYWHERE-CLIENT-universal.dmg', size: 700, browser_download_url: 'https://downloads.example/client.dmg' },
        { name: 'PC-ANYWHERE-CLIENT-x64.deb', size: 800, browser_download_url: 'https://downloads.example/client.deb' },
        { name: 'SHA256SUMS.txt', size: 190, browser_download_url: 'https://downloads.example/checksums.txt' },
        { name: 'debug-symbols.7z', size: 900, browser_download_url: 'https://downloads.example/debug.7z' },
      ],
    }) };
  };
  try {
    const response = createResponse();
    await handler({}, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.version, 'v1.1.0');
    assert.equal(response.body.published, true);
    assert.deepEqual(response.body.assets.map((asset) => asset.name), ['PC-ANYWHERE-SETUP.exe', 'PC-ANYWHERE-CLIENT-universal.dmg', 'PC-ANYWHERE-CLIENT-x64.deb', 'SHA256SUMS.txt']);
  } finally {
    if (priorRepo === undefined) delete process.env.GITHUB_REPOSITORY; else process.env.GITHUB_REPOSITORY = priorRepo;
    global.fetch = priorFetch;
  }
});
