// Platform probe for popup filters (DESIGN.md section 22).
//
// Loads a throwaway extension (written to a temp folder, not The BlockADe
// itself) into Playwright's Chromium, opens tabs in every way a page or a user
// can, and prints what the extension APIs say about each. Results are recorded
// in docs/VERIFIED.md, "Popup filters"; the e2e tests assert the facts the
// design relies on.
//
//   node scripts/m9/popup-probe.mjs            (HZ_HEADED=1 to watch)

import { chromium } from '@playwright/test';
import http from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const manifest = {
  manifest_version: 3,
  name: 'hz-popup-probe',
  version: '0.0.1',
  permissions: ['webNavigation', 'storage', 'scripting', 'management'],
  host_permissions: ['<all_urls>'],
  background: { service_worker: 'sw.js' },
  content_scripts: [{ matches: ['<all_urls>'], js: ['cs.js'], run_at: 'document_start', all_frames: true }],
};

const SW = `
self.log = [];
const add = (what, o) => self.log.push({ what, ...o });
chrome.webNavigation.onCreatedNavigationTarget.addListener(async (d) => {
  add('nav-target', { tabId: d.tabId, sourceTabId: d.sourceTabId, sourceFrameId: d.sourceFrameId, url: d.url });
  const f = await chrome.webNavigation.getFrame({ tabId: d.sourceTabId, frameId: d.sourceFrameId }).catch((e) => ({ url: String(e) }));
  const t = await chrome.tabs.get(d.tabId).catch((e) => ({ error: String(e) }));
  add('nav-target:source', { tabId: d.tabId, frameUrl: f && f.url, targetPending: t.pendingUrl, targetUrl: t.url, targetOpener: t.openerTabId });
  if (self.closeAll) { await chrome.tabs.remove(d.tabId).catch(() => undefined); add('closed', { tabId: d.tabId }); }
});
chrome.tabs.onCreated.addListener((t) => add('tab-created', { tabId: t.id, openerTabId: t.openerTabId, pendingUrl: t.pendingUrl, url: t.url }));
chrome.runtime.onMessage.addListener((m, s) => { if (s.frameId === 0) add('document-start', { tabId: s.tab.id, openerTabId: s.tab.openerTabId, url: s.url, historyLength: m.history, opener: m.opener, referrer: m.referrer }); });
`;
const CS = `chrome.runtime.sendMessage({ history: history.length, opener: !!window.opener, referrer: document.referrer });
addEventListener('mousedown', (e) => { self.hzLast = { trusted: e.isTrusted, href: e.composedPath().find((n) => n instanceof HTMLAnchorElement)?.href }; }, true);`;

let hits = [];
const server = http.createServer((req, res) => {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  hits.push(host + req.url);
  const to = (h, p) => `http://${h}:${server.address().port}${p}`;
  const html = (b) => { res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }); res.end('<!doctype html>' + b); };
  if (req.url === '/302') { res.writeHead(302, { location: to('land.test', '/final') }); return res.end(); }
  if (req.url === '/js-hop') return html(`<script>location.href = ${JSON.stringify(to('land.test', '/final'))}</script>`);
  if (req.url === '/late-hop') return html(`<script>onload = () => setTimeout(() => { location.href = ${JSON.stringify(to('land.test', '/final'))} }, 300)</script>`);
  if (req.url === '/frame') return html(`<button id=f onclick="window.open(${JSON.stringify(to('pop.test', '/from-frame')).replaceAll('"', '&quot;')})">f</button>`);
  if (req.url === '/open') {
    const u = (p) => to('pop.test', p);
    return html(`
      <a id=blank target=_blank href="${u('/a-blank')}">a</a><br>
      <a id=blankopener target=_blank rel=opener href="${u('/a-opener')}">a</a><br>
      <a id=plain href="${u('/ctrl')}">ctrl</a><br>
      <button id=open onclick="window.open('${u('/w-open')}')">o</button>
      <button id=noopener onclick="window.open('${u('/w-noopener')}','_blank','noopener')">o</button>
      <button id=window onclick="window.open('${u('/w-window')}','','width=300,height=200')">o</button>
      <button id=about onclick="const w = window.open('about:blank'); setTimeout(() => { w.location.href = '${u('/w-about')}' }, 200)">o</button>
      <button id=empty onclick="const w = window.open(''); w.location.replace('${u('/w-empty')}')">o</button>
      <button id=hop302 onclick="window.open('${u('/302')}')">o</button>
      <button id=hopjs onclick="window.open('${u('/js-hop')}')">o</button>
      <button id=hoplate onclick="window.open('${u('/late-hop')}')">o</button>
      <button id=under onclick="window.open(location.href); location.href = '${u('/under')}'">o</button>
      <iframe src="${to('frame.test', '/frame')}"></iframe>`);
  }
  html(`<title>${req.url}</title><p>${req.url}</p>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const ext = await mkdtemp(path.join(os.tmpdir(), 'hz-popup-ext-'));
const profile = await mkdtemp(path.join(os.tmpdir(), 'hz-popup-profile-'));
await writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
await writeFile(path.join(ext, 'sw.js'), SW);
await writeFile(path.join(ext, 'cs.js'), CS);
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: process.env.HZ_HEADED !== '1',
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP *.test 127.0.0.1'],
});
let sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const show = (e) => '    ' + JSON.stringify(e).replaceAll(`:${port}`, '');
console.log(`Browser: ${await sw.evaluate(() => navigator.userAgent)}`);

async function scenario(title, act, settle = 900) {
  for (const p of ctx.pages().slice(1)) await p.close();
  const page = await ctx.newPage();
  await page.goto(`http://site.test:${port}/open`);
  await wait(200);
  await sw.evaluate(() => { self.log.length = 0; });
  hits = [];
  await act(page);
  await wait(settle);
  console.log(`\n${title}`);
  for (const e of await sw.evaluate(() => self.log)) console.log(show(e));
  return page;
}

const click = (id, opts) => (page) => page.click(`#${id}`, opts);
await scenario('1. <a target=_blank>', click('blank'));
await scenario('2. <a target=_blank rel=opener>', click('blankopener'));
await scenario('3. Ctrl-click on a plain link', click('plain', { modifiers: ['Control'] }));
await scenario('4. Middle-click on a plain link', click('plain', { button: 'middle' }));
await scenario('5. window.open(url)', click('open'));
await scenario('6. window.open(url, _blank, noopener)', click('noopener'));
await scenario('7. window.open(url) with a size (popup window)', click('window'));
await scenario("8. window.open('about:blank'), address set 200 ms later", click('about'));
await scenario("9. window.open(''), location.replace at once", click('empty'));
await scenario('10. window.open of a 302 redirect', click('hop302'));
await scenario('11. window.open of a page that redirects by script while loading', click('hopjs'));
await scenario('12. window.open of a page that redirects by script after load', click('hoplate'), 1500);
await scenario('13. window.open from a cross-site frame', (page) => page.frameLocator('iframe').locator('#f').click());
await scenario('14. Popunder: the page opens itself and goes to the ad', click('under'));
await scenario('15. A tab the user opens (new tab, address typed)', async () => { const p = await ctx.newPage(); await p.goto(`http://pop.test:${port}/typed`); });
await scenario('16. A tab an extension (or another program) opens', () => sw.evaluate((u) => chrome.tabs.create({ url: u }), `http://pop.test:${port}/external`));

// Does closing on the event keep the popup from being shown or loaded?
await sw.evaluate(() => { self.closeAll = true; });
const page = await scenario('17. window.open(url), tab removed in the event handler', click('open'));
console.log(`    request reached the server: ${hits.some((h) => h.startsWith('pop.test/w-open'))}; opener still open: ${!page.isClosed()}`);
await sw.evaluate(() => { self.closeAll = false; });

// The last clicked link, read from the opener's content script world.
const p2 = await scenario('18. Clicked link, read with executeScript', click('blank'));
const read = await sw.evaluate(async (url) => {
  const [t] = await chrome.tabs.query({ url: 'http://site.test/*' });
  const t0 = performance.now();
  const r = await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, injectImmediately: true, func: () => self.hzLast });
  return { ms: Math.round(performance.now() - t0), results: r.map((x) => ({ frameId: x.frameId, last: x.result })) };
}, p2.url());
console.log(show(read));

// Does the webNavigation permission add an install warning?
const warn = async (permissions) => sw.evaluate((m) => chrome.management.getPermissionWarningsByManifest(m), JSON.stringify({ ...manifest, permissions }));
console.log('\n19. Install warnings');
console.log(`    without webNavigation: ${JSON.stringify(await warn(['storage']))}`);
console.log(`    with webNavigation:    ${JSON.stringify(await warn(['storage', 'webNavigation']))}`);

await ctx.close();
server.closeAllConnections();
server.close();
await rm(ext, { recursive: true, force: true }).catch(() => undefined);
await rm(profile, { recursive: true, force: true }).catch(() => undefined);
