// Puts a build of the extension into the folder a browser loads it from
// (DESIGN.md section 24): the newest release from GitHub (blockade-update.mjs),
// or a local build (package.mjs).
//
// The files are replaced one by one and manifest.json last. A running
// The BlockADe takes a new manifest.json as the sign that the build in its
// folder is complete, and loads it.

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { archiveUrl, isNewer, parseRelease, RELEASE_API, releasePage } from '../extension/src/shared/release.ts';
import { unzip } from './zip.mjs';

const NAME = 'The BlockADe';
const MANIFEST = 'manifest.json';
/** The browser's own files in the folder of an extension. */
const BROWSER_DIR = '_metadata';
const MAX_ARCHIVE = 100 * 1024 * 1024;
const MAX_CONTENTS = 500 * 1024 * 1024;

const isMissing = (err) => err?.code === 'ENOENT';

/** The build in a folder: undefined if the folder is missing or empty; throws if it holds something else. */
export async function buildIn(dir) {
  let entries;
  try {
    entries = await readdir(dir);
  } catch (err) {
    if (isMissing(err)) return undefined;
    throw err;
  }
  if (!entries.length) return undefined;
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path.join(dir, MANIFEST), 'utf8'));
  } catch {
    throw new Error(`${dir} is not empty and does not hold ${NAME}`);
  }
  const index = JSON.parse(await readFile(path.join(dir, 'rulesets', 'index.json'), 'utf8').catch(() => '{}'));
  // Versions up to 0.2.0 had another name; their ruleset index tells them from other extensions.
  if ((manifest?.name !== NAME && typeof index.distributable !== 'boolean') || typeof manifest?.version !== 'string') throw new Error(`${dir} holds another extension`);
  return { version: manifest.version, fromSource: index.distributable === false };
}

/** Throws unless the archive's files are a build of this version that can be written into a folder. */
export function checkBuild(files, version) {
  const seen = new Set();
  for (const [name] of files) {
    const parts = name.split('/');
    // Plain relative names only: nothing outside the folder, on any system, and nothing in the browser's part.
    if (!/^[\w@.+ /-]+$/.test(name) || parts.some((p) => p === '' || p === '.' || p === '..' || /[. ]$/.test(p)) || parts[0] === BROWSER_DIR) throw new Error(`the archive has a file with an unexpected name: ${JSON.stringify(name)}`);
    if (seen.has(name.toLowerCase())) throw new Error(`the archive has ${name} twice`);
    seen.add(name.toLowerCase());
  }
  const manifest = JSON.parse(files.find(([n]) => n === MANIFEST)?.[1].toString('utf8') ?? 'null');
  if (manifest?.name !== NAME) throw new Error(`the archive is not ${NAME}`);
  if (manifest.version !== version) throw new Error(`the archive holds version ${manifest.version}, not ${version}`);
  if (!files.some(([n]) => n === manifest.background?.service_worker)) throw new Error('the archive is not complete');
}

/**
 * Makes `dir` hold exactly these files ([name, contents][]), next to the
 * browser's own. Other things in its top level stay, unless `exact`.
 */
export async function replaceFiles(dir, files, { exact = false } = {}) {
  await mkdir(dir, { recursive: true });
  const put = async ([name, data]) => {
    const file = path.join(dir, ...name.split('/'));
    const old = await readFile(file).catch(() => undefined);
    if (old?.equals(data)) return;
    await mkdir(path.dirname(file), { recursive: true });
    // Written beside it and renamed, so no file is ever half there.
    const part = `${file}.hz-new`;
    await writeFile(part, data);
    await rename(part, file);
  };
  const manifest = files.find(([n]) => n === MANIFEST);
  for (const f of files) if (f !== manifest) await put(f);
  if (manifest) await put(manifest);
  // What the new build does not have any more.
  const wanted = new Set(files.map(([n]) => n));
  const ours = new Set(files.map(([n]) => n.split('/')[0]));
  for (const top of await readdir(dir, { withFileTypes: true })) {
    if (top.name === BROWSER_DIR || (!exact && !ours.has(top.name))) continue;
    if (!ours.has(top.name)) {
      await rm(path.join(dir, top.name), { recursive: true, force: true, maxRetries: 3 });
      continue;
    }
    if (!top.isDirectory()) continue;
    for (const e of await readdir(path.join(dir, top.name), { recursive: true, withFileTypes: true })) {
      if (e.isDirectory()) continue;
      const rel = path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/');
      if (!wanted.has(rel)) await rm(path.join(dir, rel), { force: true, maxRetries: 3 });
    }
  }
}

async function get(fetch, url, headers = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'blockade-update', ...headers }, redirect: 'follow', signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  if (res.url && !res.url.startsWith('https://')) throw new Error(`${url} led to an address without https`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > MAX_ARCHIVE) throw new Error(`${url} is too large`);
  return data;
}

/** Downloads a release's archive, checks it, and returns its files. */
async function download(fetch, release) {
  const url = archiveUrl(release.version);
  const [archive, sums] = await Promise.all([get(fetch, url), get(fetch, `${url}.sha256`)]);
  const sha = createHash('sha256').update(archive).digest('hex');
  if (sums.toString('utf8').trim().split(/\s+/)[0] !== sha || (release.sha256 && release.sha256 !== sha)) throw new Error('the download does not match its checksum');
  const files = unzip(archive, MAX_CONTENTS);
  checkBuild(files, release.version);
  return files;
}

/**
 * Brings folders to the newest release. Returns false if one of them failed.
 * `force` also replaces the same or a newer version and a build made from the source.
 */
export async function update(folders, { check = false, force = false, fetch = globalThis.fetch, log = console.log } = {}) {
  const release = parseRelease(JSON.parse((await get(fetch, RELEASE_API, { accept: 'application/vnd.github+json' })).toString('utf8')));
  if (!release) throw new Error('GitHub names no release that can be used');
  log(`The newest release is ${release.version}${release.published ? ` of ${release.published.slice(0, 10)}` : ''}: ${releasePage(release.version)}`);
  let ok = true;
  let files;
  for (const folder of folders) {
    const dir = path.resolve(folder);
    try {
      const cur = await buildIn(dir);
      if (cur && !force && !isNewer(release.version, cur.version)) {
        log(`${dir}: has ${cur.version}, nothing to do`);
      } else if (cur?.fromSource && !force) {
        ok = false;
        log(`${dir}: has ${cur.version}, built from the source with lists that a release leaves out. Update it in the project folder with "npm run update", or use --force to replace it with the release.`);
      } else if (check) {
        log(`${dir}: ${cur ? `has ${cur.version}, can be updated` : 'is empty'}`);
      } else {
        files ??= await download(fetch, release);
        await replaceFiles(dir, files);
        log(cur ? `${dir}: ${cur.version} -> ${release.version}. If the browser runs version 0.2.0 or newer from this folder, it loads the new one within half an hour; to have it at once, press Reload on the extension's card.` : `${dir}: ${release.version}. Load this folder with "Load unpacked" on the browser's extensions page.`);
      }
    } catch (err) {
      ok = false;
      log(`${dir}: ${err?.message ?? err}`);
    }
  }
  return ok;
}
