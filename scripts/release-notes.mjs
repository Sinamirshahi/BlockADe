#!/usr/bin/env node
// Prints one version's part of CHANGELOG.md: the notes of its release.
//
//   node scripts/release-notes.mjs 0.2.0

import { readFile } from 'node:fs/promises';
import path from 'node:path';

const version = process.argv[2];
const text = await readFile(path.resolve(import.meta.dirname, '..', 'CHANGELOG.md'), 'utf8');
const part = text.split(/^## /m).slice(1).find((p) => p.split(/\s/, 1)[0] === version);
const body = part?.slice(part.indexOf('\n')).trim();
if (!body) {
  console.error(`release-notes: CHANGELOG.md has nothing about ${version}`);
  process.exit(1);
}
console.log(body);
