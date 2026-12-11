#!/usr/bin/env node
// Renders extension/src/icons/logo.svg into the PNG sizes the manifest uses,
// with Playwright's Chromium. At 32 pixels the letters are a little heavier; at
// 16 the barrier is level, plain red between two white lines, and lies on whole
// pixels, so AD and the barrier stay legible in the toolbar.
//
//   node scripts/render-icons.mjs

import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DIR = path.resolve(import.meta.dirname, '..', 'extension', 'src', 'icons');
const SIZES = [16, 32, 48, 128];

const svg = await readFile(path.join(DIR, 'logo.svg'), 'utf8');
const browser = await chromium.launch({ channel: 'chromium', headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const size of SIZES) {
    const small = {
      16: '.barrier{transform:none}.stripes{display:none}.plank{clip-path:none}.plank rect{x:0;y:64px;width:128px;height:16px}.plank-edge{x:0;y:56px;width:128px;height:32px;rx:0;fill:#fff}.letters{stroke-width:15px}',
      32: '.letters{stroke-width:14px}',
    };
    const adjust = small[size] ?? '';
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<!DOCTYPE html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}${adjust}</style>${svg}`);
    const png = await page.locator('svg').screenshot({ omitBackground: true });
    await writeFile(path.join(DIR, `icon-${size}.png`), png);
    console.log(`render-icons: icon-${size}.png`);
  }
  // A large rendering for the README.
  await page.setViewportSize({ width: 256, height: 256 });
  await page.setContent(`<!DOCTYPE html><style>html,body{margin:0;background:transparent}svg{display:block;width:256px;height:256px}</style>${svg}`);
  await page.locator('svg').screenshot({ path: path.resolve(DIR, '..', '..', '..', 'docs', 'logo.png'), omitBackground: true });
} finally {
  await browser.close();
}
