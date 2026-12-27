#!/usr/bin/env node
// Updates The BlockADe in the folder a browser loads it from, to the newest
// release on GitHub. Needs Node 20 or newer and nothing else.

import { parseArgs } from 'node:util';
import { update } from './updater.mjs';

const HELP = `Updates The BlockADe to the newest release.

  node blockade-update.mjs [--check] [--force] <folder> [<folder> ...]

  <folder>   the folder the browser loads The BlockADe from, one per browser;
             a new or empty folder gets the newest release
  --check    only say what would be done
  --force    also replace the same version, a newer one, or a build made from the source

The download comes from https://github.com/Sinamirshahi/BlockADe/releases
and is checked against its SHA-256 before anything is replaced.`;

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { check: { type: 'boolean' }, force: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help || !positionals.length) {
    console.log(HELP);
    process.exitCode = values.help ? 0 : 2;
  } else if (!(await update(positionals, { check: values.check === true, force: values.force === true }))) {
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`blockade-update: ${err?.message ?? err}`);
  process.exitCode = 1;
}
