#!/usr/bin/env node
// Writes package.json's version into the extension's manifest. Run by
// `npm version <x.y.z>`, which then commits both and makes the tag that
// .github/workflows/release.yml publishes.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
const file = path.join(ROOT, 'extension', 'manifest.json');
const text = await readFile(file, 'utf8');
await writeFile(file, text.replace(/^( {2}"version": ")[^"]*"/m, `$1${version}"`));
