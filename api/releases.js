const assetTypes = /(?:\.(exe|dmg|deb|zip)|^SHA256SUMS\.txt)$/i;

function configuredRepository() {
  const explicit = process.env.GITHUB_REPOSITORY || process.env.PC_ANYWHERE_GITHUB_REPOSITORY;
  if (explicit) return explicit;
  const owner = process.env.VERCEL_GIT_REPO_OWNER;
  const name = process.env.VERCEL_GIT_REPO_SLUG;
  return owner && name ? `${owner}/${name}` : '';
}

export default async function handler(_request, response) {
  response.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=900');
  const repository = configuredRepository();
  if (!repository || !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    response.status(200).json({ published: false, reason: 'repository_not_configured', assets: [] });
    return;
  }
  try {
    const result = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PC-Anywhere-release-index', 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (result.status === 404) { response.status(200).json({ published: false, assets: [] }); return; }
    if (!result.ok) throw new Error(`GitHub returned ${result.status}`);
    const release = await result.json();
    response.status(200).json({
      published: !release.draft && !release.prerelease,
      version: release.tag_name,
      name: release.name,
      url: release.html_url,
      assets: (release.assets || []).filter((asset) => assetTypes.test(asset.name)).map((asset) => ({ name: asset.name, size: asset.size, url: asset.browser_download_url })),
    });
  } catch {
    response.status(502).json({ published: false, error: 'Could not load the latest published release.', assets: [] });
  }
}
