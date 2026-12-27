// New versions of The BlockADe (DESIGN.md section 24): where releases are
// published, what GitHub's answer says, and comparing versions. Pure; used by
// the worker, the extension's pages and the updater script (scripts/updater.mjs).

export const REPOSITORY = 'Sinamirshahi/BlockADe';
/** The newest release that is neither a draft nor a pre-release. */
export const RELEASE_API = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;

export interface Release {
  version: string;
  /** ISO date. */
  published?: string;
  /** SHA-256 of the archive, as GitHub reports it. */
  sha256?: string;
}

const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

export const archiveName = (version: string): string => `blockade-${version}.zip`;

// Addresses are made from the version number, never taken from an answer.
export const releasePage = (version: string): string => `https://github.com/${REPOSITORY}/releases/tag/v${version}`;
export const archiveUrl = (version: string): string => `https://github.com/${REPOSITORY}/releases/download/v${version}/${archiveName(version)}`;

/**
 * Reads the answer of RELEASE_API. Undefined unless it is a release whose tag
 * is a version and whose archive is there (it is uploaded after the release is made).
 */
export function parseRelease(body: unknown): Release | undefined {
  const r = body as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; published_at?: unknown; assets?: unknown } | null;
  if (typeof r !== 'object' || r === null || r.draft === true || r.prerelease === true || typeof r.tag_name !== 'string') return undefined;
  const version = r.tag_name.replace(/^v/, '');
  if (!VERSION.test(version) || !Array.isArray(r.assets)) return undefined;
  const asset = (r.assets as { name?: unknown; state?: unknown; digest?: unknown }[]).find((a) => a?.name === archiveName(version));
  if (!asset || (asset.state !== undefined && asset.state !== 'uploaded')) return undefined;
  const sha256 = typeof asset.digest === 'string' ? /^sha256:([0-9a-f]{64})$/.exec(asset.digest)?.[1] : undefined;
  const published = typeof r.published_at === 'string' && !Number.isNaN(Date.parse(r.published_at)) ? r.published_at : undefined;
  return { version, ...(published ? { published } : {}), ...(sha256 ? { sha256 } : {}) };
}

/** Is version `a` newer than version `b`? */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x!.length, y!.length); i++) {
    const d = (x![i] ?? 0) - (y![i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}
