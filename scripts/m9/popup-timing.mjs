// How fast a listed popup is closed, and whether its request still gets out
// (DESIGN.md section 22; results in docs/VERIFIED.md, "Popup filters").
//
// Loads a build with its real lists, opens a listed address from a page again
// and again, with the worker awake and with it stopped before each click. The
// "ad server" is on this machine, without DNS, TLS or distance: the worst case.
// First a control with popup filters off, which shows that a request that gets
// out is counted. The address is a neutral one, named by a filter of the user's
// on top of the full lists: the listed ad hosts are mostly blocked as sites
// too, so they never send anything and would measure nothing.
//
//   node scripts/m9/popup-timing.mjs [dist-test]

import { chromium } from '@playwright/test';
import http from 'node:http';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = process.argv[2] ?? 'dist-test';
const core = JSON.parse(await readFile(path.join(dir, 'rulesets', 'popup', 'core.json'), 'utf8'));
const host = 'timing-ad.test';

let hits = [];
const server = http.createServer((req, res) => {
  const h = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (h === host) hits.push(Date.now());
  res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
  res.end(`<!doctype html><button id=b onclick="window.t = Date.now(); window.open('http://${host}:${server.address().port}/x')">open</button>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const tmp = await mkdtemp(path.join(os.tmpdir(), 'hz-popup-timing-'));
const ext = path.join(tmp, 'ext');
await cp(dir, ext, { recursive: true, filter: (s) => !s.includes('_metadata') });
const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, `--host-resolver-rules=MAP * 127.0.0.1`],
});
const pct = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN;
try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(sw.url()).host;
  // An extension page reads the storage, so that nothing here wakes or holds the worker.
  const reader = await context.newPage();
  await reader.goto(`chrome-extension://${id}/ui/dashboard/index.html`);
  const read = (key) => reader.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
  for (let n = 0; !(await read('reconciler'))?.ok && n < 200; n++) await new Promise((r) => setTimeout(r, 100));
  const cdp = await context.newCDPSession(reader);
  await cdp.send('ServiceWorker.enable');
  const page = await context.newPage();
  await page.goto(`http://opener.test:${server.address().port}/`);

  const run = async (asleep) => {
    const times = [];
    let sent = 0;
    for (let n = 0; n < (asleep ? 12 : 30); n++) {
      if (asleep) {
        await cdp.send('ServiceWorker.stopAllWorkers');
        await new Promise((r) => setTimeout(r, 400));
      }
      hits = [];
      const before = (await read('tmp.popups'))?.at(-1)?.at ?? 0;
      await page.click('#b');
      const t = await page.evaluate(() => window.t);
      let at = 0;
      for (let k = 0; k < 200 && !(at > before); k++) {
        await new Promise((r) => setTimeout(r, 25));
        at = (await read('tmp.popups'))?.at(-1)?.at ?? 0;
      }
      if (!(at > before)) throw new Error('not closed');
      times.push(at - t);
      await new Promise((r) => setTimeout(r, 80));
      if (hits.length) sent++;
    }
    console.log(`${asleep ? 'worker asleep' : 'worker awake '}: ${times.length} popups, click to closed ${pct(times, 0.5)} ms (median), ${pct(times, 0.9)} ms (p90), ${Math.max(...times)} ms (max); request sent in ${sent}`);
  };
  console.log(`${dir}: ${core.length} popup rules in core; opening ${host}`);
  await reader.evaluate((text) => chrome.storage.local.set({ userFilters: { text, updatedAt: Date.now() } }), `||${host}^$popup`);
  const setPopups = async (on) => {
    await reader.evaluate(async (popups) => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, popups } });
    }, on);
    await new Promise((r) => setTimeout(r, 1_500));
  };
  await setPopups(false);
  hits = [];
  await page.click('#b');
  await new Promise((r) => setTimeout(r, 1_500));
  console.log(`control, popup filters off: ${hits.length} request(s) counted`);
  if (!hits.length) throw new Error('the control sent no request: this script would measure nothing');
  for (const p of context.pages()) if (p.url().includes(host)) await p.close();
  await setPopups(true);
  await run(false);
  await run(true);
} finally {
  await context.close();
  server.close();
  await rm(tmp, { recursive: true, force: true, maxRetries: 5 });
}
