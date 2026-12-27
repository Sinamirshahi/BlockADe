// The updater script (scripts/updater.mjs, DESIGN.md section 24).
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error a plain script
import { checkBuild, replaceFiles, update } from '../../../scripts/updater.mjs';
// @ts-expect-error a plain script
import { unzip, zip } from '../../../scripts/zip.mjs';

type Files = [string, Buffer][];
const build = (version: string, more: Record<string, string> = {}): Files =>
  Object.entries({
    'manifest.json': JSON.stringify({ name: 'The BlockADe', version, background: { service_worker: 'sw.js' } }),
    'sw.js': `// ${version}`,
    'rulesets/index.json': JSON.stringify({ distributable: true }),
    [`ui/only-in-${version}.js`]: '',
    ...more,
  }).map(([n, s]) => [n, Buffer.from(s)]);

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), 'hz-updater-'))));
afterEach(() => rm(dir, { recursive: true, force: true }));
const tree = async () => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort();
const put = async (name: string, text: string) => {
  await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
  await writeFile(path.join(dir, name), text);
};

/** GitHub with one release; `change` tampers with an answer. */
function github(version: string, files: Files, change: Record<string, Buffer | number> = {}) {
  const archive = zip(files) as Buffer;
  const sum = createHash('sha256').update(archive).digest('hex');
  const name = `blockade-${version}.zip`;
  const base = `https://github.com/Sinamirshahi/BlockADe/releases/download/v${version}/${name}`;
  const answers: Record<string, Buffer | number> = {
    'https://api.github.com/repos/Sinamirshahi/BlockADe/releases/latest': Buffer.from(JSON.stringify({ tag_name: `v${version}`, assets: [{ name, state: 'uploaded', digest: `sha256:${sum}` }] })),
    [base]: archive,
    [`${base}.sha256`]: Buffer.from(`${sum}  ${name}\n`),
    ...Object.fromEntries(Object.entries(change).map(([k, v]) => [k === 'zip' ? base : `${base}.sha256`, v])),
  };
  const asked: string[] = [];
  const fetch = (url: string) => {
    asked.push(url);
    const a = answers[url] ?? 404;
    return Promise.resolve(typeof a === 'number' ? new Response('', { status: a }) : new Response(new Uint8Array(a)));
  };
  const lines: string[] = [];
  const run = (opts: object = {}) => update([dir], { fetch, log: (l: string) => lines.push(l.replaceAll(dir, 'DIR')), ...opts }) as Promise<boolean>;
  return { run, asked, lines };
}

describe('updating a folder', () => {
  it('replaces the files, removes old ones, and leaves what is not ours', async () => {
    await replaceFiles(dir, build('0.1.0'));
    await put('_metadata/x', 'browser');
    await put('notes.txt', 'the user');
    const g = github('0.2.0', build('0.2.0'));
    expect(await g.run()).toBe(true);
    expect(await tree()).toEqual(['_metadata/x', 'manifest.json', 'notes.txt', 'rulesets/index.json', 'sw.js', 'ui/only-in-0.2.0.js']);
    expect(await readFile(path.join(dir, 'sw.js'), 'utf8')).toBe('// 0.2.0');
    // Again: nothing to do, and nothing downloaded.
    g.asked.length = 0;
    expect(await g.run()).toBe(true);
    expect(g.asked).toHaveLength(1);
    expect(g.lines.at(-1)).toBe('DIR: has 0.2.0, nothing to do');
  });

  it('knows a folder from before the new name, but takes no archive under the old one', async () => {
    const old = build('0.2.0').map(([n, b]) => [n, Buffer.from(b.toString().replace('The BlockADe', 'Earlier Name'))] as [string, Buffer]);
    await replaceFiles(dir, old);
    expect(await github('0.3.0', build('0.3.0')).run()).toBe(true);
    expect(JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'))).toMatchObject({ name: 'The BlockADe', version: '0.3.0' });
    expect(() => checkBuild(old, '0.2.0')).toThrow('not The BlockADe');
  });

  it('fills an empty folder; --check changes nothing', async () => {
    const g = github('0.2.0', build('0.2.0'));
    expect(await g.run({ check: true })).toBe(true);
    expect(await tree()).toEqual([]);
    expect(await g.run()).toBe(true);
    expect(await tree()).toContain('manifest.json');
  });

  it('refuses other folders, and a build from the source unless forced', async () => {
    await put('thesis.tex', 'x');
    const g = github('0.2.0', build('0.2.0'));
    expect(await g.run()).toBe(false);
    expect(await tree()).toEqual(['thesis.tex']);
    await put('manifest.json', JSON.stringify({ name: 'Another', version: '0.0.1' }));
    expect(await g.run({ force: true })).toBe(false);
    await rm(path.join(dir, 'thesis.tex'));
    await replaceFiles(dir, build('0.1.0', { 'rulesets/index.json': '{"distributable":false}' }));
    expect(await g.run()).toBe(false);
    expect(g.lines.at(-1)).toContain('npm run update');
    expect(await readFile(path.join(dir, 'sw.js'), 'utf8')).toBe('// 0.1.0');
    expect(await g.run({ force: true })).toBe(true);
    expect(await readFile(path.join(dir, 'sw.js'), 'utf8')).toBe('// 0.2.0');
  });

  it('changes nothing when the download is not what it should be', async () => {
    await replaceFiles(dir, build('0.1.0'));
    const before = await tree();
    for (const [why, files, change] of [
      ['checksum', build('0.2.0'), { zip: zip(build('0.2.0', { 'sw.js': 'evil' })) as Buffer }],
      ['checksum', build('0.2.0'), { sha: Buffer.from('0'.repeat(64)) }],
      ['HTTP 404', build('0.2.0'), { sha: 404 }],
      ['holds version 0.1.9', build('0.1.9'), {}],
      ['unexpected name', build('0.2.0', { '../evil.js': 'x' }), {}],
    ] as [string, Files, Record<string, Buffer | number>][]) {
      const g = github('0.2.0', files, change);
      expect(await g.run(), why).toBe(false);
      expect(g.lines.at(-1)).toContain(why);
      expect(await tree()).toEqual(before);
    }
    expect(await readFile(path.join(dir, 'sw.js'), 'utf8')).toBe('// 0.1.0');
  });
});

describe('the archive', () => {
  it('accepts plain names inside the folder only', () => {
    expect(() => checkBuild(build('0.2.0', { '_locales/en/messages.json': '{}', 'war/1x1.gif': '' }), '0.2.0')).not.toThrow();
    for (const n of ['../x', '/x', 'a/../../x', 'a//x', './x', 'C:/x', 'a\\..\\x', 'a:b', 'a/x.', 'nul\0', '_metadata/x', 'SW.js']) {
      expect(() => checkBuild(build('0.2.0', { [n]: 'x' }), '0.2.0'), n).toThrow();
    }
    expect(() => checkBuild(build('0.2.0').filter(([n]) => n !== 'sw.js'), '0.2.0')).toThrow();
    expect(() => checkBuild([], '0.2.0')).toThrow();
  });

  it('has manifest.json last, and is not unpacked past its limit', () => {
    const files = build('0.2.0', { 'war/z.js': 'x'.repeat(5000) });
    const archive = zip(files) as Buffer;
    expect((unzip(archive) as Files).map(([n]) => n).at(-1)).toBe('manifest.json');
    expect(() => unzip(archive, 1000)).toThrow('too large');
  });
});
