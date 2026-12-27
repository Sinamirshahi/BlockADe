#!/usr/bin/env node
// Prepares load-ready copies of the production build, one folder per browser.
//
//   npm run package                      -> release/chrome, release/edge, release/brave
//   npm run package -- --out D:\Ext      -> D:\Ext\chrome, ...
//   npm run package -- --browsers chrome,edge
//
// Why one folder per browser: Chrome-based browsers write their indexed copy of
// the rulesets into an unpacked extension's own folder (_metadata/). Browsers
// sharing one folder overwrite each other's files and can fail to load the
// extension (found in M2).
//
// Each folder keeps its path across runs, so the extension keeps its id and
// settings. A running BlockADe (0.2.0 or newer) loads the new files within
// half an hour; press "Reload" on the extension's card to have them at once.

import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { replaceFiles } from './updater.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: path.join(ROOT, 'release') },
    browsers: { type: 'string', default: 'chrome,edge,brave' },
  },
});

if (!existsSync(path.join(DIST, 'manifest.json'))) {
  console.error('package: dist/ is missing; run npm run build first');
  process.exit(1);
}
const manifest = JSON.parse(await readFile(path.join(DIST, 'manifest.json'), 'utf8'));
if (!manifest.declarative_net_request?.rule_resources?.length) {
  console.error('package: dist/ has no rulesets; run npm run fetch-lists && npm run build-rulesets && npm run build');
  process.exit(1);
}

const files = [];
for (const e of await readdir(DIST, { recursive: true, withFileTypes: true })) {
  if (!e.isFile()) continue;
  const full = path.join(e.parentPath, e.name);
  const rel = path.relative(DIST, full).split(path.sep).join('/');
  if (!rel.startsWith('_metadata/')) files.push([rel, await readFile(full)]);
}
const out = path.resolve(values.out);
for (const browser of values.browsers.split(',').map((b) => b.trim()).filter(Boolean)) {
  const dir = path.join(out, browser);
  // Replaces our files, manifest.json last; leaves the browser's _metadata/ (it re-indexes changed rulesets).
  await replaceFiles(dir, files, { exact: true });
  console.log(`package: ${manifest.name} ${manifest.version_name ?? manifest.version} -> ${dir}`);
}
