// New versions (DESIGN.md section 24): GitHub's answer, versions, and when the worker may reload.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { archiveUrl, isNewer, parseRelease, releasePage } from '../../src/shared/release.ts';
import { holdsReload } from '../../src/sw/appUpdate.ts';

const sha = 'a'.repeat(64);
const answer = (over: object = {}) => ({
  tag_name: 'v0.3.0',
  draft: false,
  prerelease: false,
  published_at: '2027-01-02T03:04:05Z',
  html_url: 'https://evil.example/',
  assets: [{ name: 'blockade-0.3.0.zip', state: 'uploaded', digest: `sha256:${sha}`, browser_download_url: 'https://evil.example/x.zip' }],
  ...over,
});

describe('releases', () => {
  it('reads the version, the date and the checksum, and no address', () => {
    expect(parseRelease(answer())).toEqual({ version: '0.3.0', published: '2027-01-02T03:04:05Z', sha256: sha });
    expect(releasePage('0.3.0')).toBe('https://github.com/Sinamirshahi/BlockADe/releases/tag/v0.3.0');
    expect(archiveUrl('0.3.0')).toBe('https://github.com/Sinamirshahi/BlockADe/releases/download/v0.3.0/blockade-0.3.0.zip');
  });

  it('ignores what is not a finished release', () => {
    for (const bad of [
      null,
      'x',
      [],
      {},
      answer({ draft: true }),
      answer({ prerelease: true }),
      answer({ tag_name: 'nightly' }),
      answer({ tag_name: 'v0.3.0/../../x' }),
      answer({ tag_name: 'v0.3' }),
      answer({ assets: [] }),
      answer({ assets: 'x' }),
      answer({ assets: [null, { name: 'blockade-0.2.0.zip' }] }),
      answer({ assets: [{ name: 'blockade-0.3.0.zip', state: 'starter' }] }),
    ]) {
      expect(parseRelease(bad), JSON.stringify(bad)).toBeUndefined();
    }
    expect(parseRelease(answer({ published_at: 'x', assets: [{ name: 'blockade-0.3.0.zip', digest: 'md5:1' }] }))).toEqual({ version: '0.3.0' });
  });

  it('has one version number, described in the changelog', () => {
    const root = path.resolve(import.meta.dirname, '..', '..', '..');
    const version = (file: string) => (JSON.parse(readFileSync(path.join(root, file), 'utf8')) as { version: string }).version;
    expect(version('extension/manifest.json')).toBe(version('package.json'));
    expect(version('package-lock.json')).toBe(version('package.json'));
    expect(readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')).toContain(`\n## ${version('package.json')} (`);
  });

  it('compares versions as numbers', () => {
    expect([isNewer('0.10.0', '0.9.9'), isNewer('1.0.0', '0.99.99'), isNewer('0.2.1', '0.2.0')]).toEqual([true, true, true]);
    expect([isNewer('0.2.0', '0.2.0'), isNewer('0.2.0', '0.10.0'), isNewer('0.2', '0.2.0')]).toEqual([false, false, false]);
  });

  it('waits with a reload while the user relies on state that would end', () => {
    expect(holdsReload({})).toBe(false);
    expect(holdsReload({ settings: {}, 'tmp.tabs.paused': [], 'tmp.popups': [{}], 'tmp.userFilters.undo': {}, 'tmp.popup.3': {} })).toBe(false);
    expect(holdsReload({ 'tmp.tabs.paused': [4] })).toBe(true);
    expect(holdsReload({ 'tmp.firewall': [] })).toBe(true);
    expect(holdsReload({ 'tmp.doctor:4': {} })).toBe(true);
    expect(holdsReload({ 'tmp.tool:4': {} })).toBe(true);
  });
});
