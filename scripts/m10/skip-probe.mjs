// Platform probe for link skipping (`$urlskip`, DESIGN.md section 23).
//
// Loads a throwaway extension (written to a temp folder, not The BlockADe
// itself) into Playwright's Chromium. It sends navigations to a "tracker" to a
// page of its own, which goes on to the address inside the link, directly or
// through a sandboxed page. Prints what the target server gets, what the
// history looks like, and what happens in a private window. Results are
// recorded in docs/VERIFIED.md, "Link skipping".
//
//   node scripts/m10/skip-probe.mjs            (HZ_HEADED=1 to watch)

import { chromium } from '@playwright/test';
import http from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const manifest = {
  manifest_version: 3,
  name: 'hz-skip-probe',
  version: '0.0.1',
  permissions: ['declarativeNetRequest', 'scripting'],
  host_permissions: ['<all_urls>'],
  background: { service_worker: 'sw.js' },
  sandbox: { pages: ['go.html'] },
  web_accessible_resources: [{ resources: ['skip.html', 'go.html'], matches: ['<all_urls>'] }],
};
// #<address>: "direct" goes on from the extension's own page, "sandbox" through go.html.
const SKIP = `
const raw = location.hash.slice(1);
const to = new URL(raw).searchParams.get('url');
const mode = new URL(raw).searchParams.get('mode');
if (mode === 'sandbox') location.replace(chrome.runtime.getURL('go.html') + '#' + to);
else if (mode === 'direct') location.replace(to);
else document.title = 'stopped';
`;
const GO = `
let api = 'none';
try { api = typeof chrome.runtime?.getURL; } catch (e) { api = String(e); }
location.replace(location.hash.slice(1) + '&api=' + api + '&origin=' + self.origin);
`;
const SW = `
self.rules = (tabId) => [{ id: 1, priority: 9, action: { type: 'redirect', redirect: { regexSubstitution: chrome.runtime.getURL('skip.html') + '#\\\\0' } },
  condition: { regexFilter: '^.*(?:^https?://(?:[^/?#]*\\\\.)?tracker\\\\.test).*$', resourceTypes: ['main_frame'], requestMethods: ['get'] } }];
`;

let hits = [];
const server = http.createServer((req, res) => {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (req.url === '/favicon.ico') return res.end();
  hits.push({ url: `${host}${req.url}`, cookie: req.headers.cookie ?? '', referer: req.headers.referer ?? '', site: req.headers['sec-fetch-site'] ?? '', user: req.headers['sec-fetch-user'] ?? '' });
  res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store', ...(req.url === '/login' ? { 'set-cookie': ['strict=1; SameSite=Strict', 'lax=1; SameSite=Lax'] } : {}) });
  const link = (id, u, more = '') => `<a id="${id}" href="${u}" ${more}>${id}</a><br>`;
  const at = (h, p) => `http://${h}:${server.address().port}${p}`;
  const via = (mode) => at('tracker.test', `/out?mode=${mode}&url=${encodeURIComponent(at('target.test', '/page?x=1'))}`);
  res.end(`<!doctype html><title>${req.url}</title>${req.url === '/links' ? link('plain', at('target.test', '/page?x=1')) + link('direct', via('direct')) + link('sandbox', via('sandbox')) + link('blank', via('sandbox'), 'target=_blank') + link('stopped', via('none') + '#frag') : '<p>page</p>'}`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const at = (h, p) => `http://${h}:${port}${p}`;

const ext = await mkdtemp(path.join(os.tmpdir(), 'hz-skip-ext-'));
const profile = await mkdtemp(path.join(os.tmpdir(), 'hz-skip-profile-'));
await writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
await writeFile(path.join(ext, 'sw.js'), SW);
await writeFile(path.join(ext, 'skip.js'), SKIP);
await writeFile(path.join(ext, 'go.js'), GO);
await writeFile(path.join(ext, 'skip.html'), '<!doctype html><script src="skip.js"></script>');
await writeFile(path.join(ext, 'go.html'), '<!doctype html><script src="go.js"></script>');
const launch = () =>
  chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: process.env.HZ_HEADED !== '1',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP *.test 127.0.0.1'],
  });
let ctx = await launch();
try {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const id = new URL(sw.url()).hostname;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const strip = (x) => JSON.stringify(x).replaceAll(`:${port}`, '').replaceAll(id, '<id>');
  console.log(`Browser: ${await sw.evaluate(() => navigator.userAgent)}`);
  await sw.evaluate(() => chrome.declarativeNetRequest.updateDynamicRules({ addRules: self.rules() }));

  const page = await ctx.newPage();
  await page.goto(at('target.test', '/login'));
  for (const how of ['plain', 'direct', 'sandbox']) {
    await page.goto(at('start.test', '/links'));
    hits = [];
    const before = await page.evaluate(() => history.length);
    await page.click(`#${how}`);
    await page.waitForURL(/target\.test/);
    await wait(200);
    console.log(`\nLink, ${how}: history +${(await page.evaluate(() => history.length)) - before}, referrer ${strip(await page.evaluate(() => document.referrer))}\n  ${hits.map(strip).join('\n  ')}`);
    await page.goBack();
    console.log(`  back leads to ${strip(page.url())}`);
  }
  hits = [];
  await page.goto(at('tracker.test', `/out?mode=sandbox&url=${encodeURIComponent(at('target.test', '/typed?x=1'))}`)).catch(() => undefined);
  await page.waitForURL(/target\.test/);
  console.log(`\nTyped address, sandbox:\n  ${hits.map(strip).join('\n  ')}`);

  await page.goto(at('start.test', '/links'));
  hits = [];
  const [tab] = await Promise.all([ctx.waitForEvent('page'), page.click('#blank')]);
  await tab.waitForURL(/target\.test/);
  console.log(`\nNew tab, sandbox: ${strip(tab.url())}\n  ${hits.map(strip).join('\n  ')}`);
  await tab.close();

  await page.goto(at('start.test', '/links'));
  await page.click('#stopped');
  await page.waitForURL(/skip\.html/);
  console.log(`\nWith a fragment, the page gets: ${strip(await page.evaluate(() => location.hash))}`);

  // A session allow of the same priority, for this tab and host.
  await page.goto(at('start.test', '/links'));
  const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u || t.pendingUrl === u)?.id ?? (await chrome.tabs.query({ active: true }))[0].id, page.url());
  await sw.evaluate((t) => chrome.declarativeNetRequest.updateSessionRules({ addRules: [{ id: 1, priority: 9, action: { type: 'allow' }, condition: { requestDomains: ['tracker.test'], resourceTypes: ['main_frame'], tabIds: [t] } }] }), tabId);
  hits = [];
  await page.click('#sandbox');
  await wait(500);
  console.log(`\nWith a session allow for the tab: ${strip(page.url())}\n  ${hits.map(strip).join('\n  ')}`);

  // Does a rule see the part after `#`?
  const frag = await sw.evaluate(async (u) => {
    const block = (id, c) => ({ id, priority: 1, action: { type: 'block' }, condition: { ...c, resourceTypes: ['main_frame'] } });
    const out = {};
    for (const [name, c] of Object.entries({ urlFilter: { urlFilter: 'page#mark' }, regexFilter: { regexFilter: 'page#mark' } })) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [50], addRules: [block(50, c)] });
      const t = await chrome.tabs.create({ url: `${u}/page#mark`, active: false });
      await new Promise((r) => setTimeout(r, 500));
      const loaded = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => document.title }).then(([f]) => f.result === '/page#mark' || f.result === '/page', () => false);
      out[name] = loaded ? 'not matched' : 'matched';
      await chrome.tabs.remove(t.id);
    }
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [50], addRules: [{ id: 50, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'page#mark', resourceTypes: ['xmlhttprequest'] } }] });
    const t = await chrome.tabs.create({ url: `${u}/page`, active: false });
    await new Promise((r) => setTimeout(r, 500));
    const [f] = await chrome.scripting.executeScript({
      target: { tabId: t.id },
      func: async () => {
        const load = (src) => fetch(src).then(() => 'loaded', () => 'blocked');
        return { 'another fragment': await load('/page#x'), 'this fragment': await load('/page#mark') };
      },
    });
    out.fetch = f.result;
    await chrome.tabs.remove(t.id);
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [50] });
    return out;
  }, at('target.test', ''));
  console.log(`\nA pattern with "#" on an address with that fragment: ${strip(frag)}`);

  // Private windows: the extension allowed there, in the default "spanning" mode. The change takes a restart here: a reload loses an extension loaded by switch.
  const settings = await ctx.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate((x) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: x, incognitoAccess: true }), id);
  await wait(1000);
  await ctx.close();
  ctx = await launch();
  const own = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  await own.evaluate(() => chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1, 50], addRules: self.rules() }));
  for (const mode of ['sandbox', 'direct']) {
    hits = [];
    const r = await own
      .evaluate(async (u) => {
        const allowed = await chrome.extension.isAllowedIncognitoAccess();
        const w = await chrome.windows.create({ incognito: true, url: u });
        await new Promise((x) => setTimeout(x, 1500));
        const [tab] = await chrome.tabs.query({ windowId: w.id });
        return { allowed, incognito: tab?.incognito, url: tab?.url, pending: tab?.pendingUrl, title: tab?.title };
      }, at('tracker.test', `/out?mode=${mode}&url=${encodeURIComponent(at('target.test', '/private?x=1'))}`))
      .catch((e) => String(e));
    console.log(`\nPrivate window, ${mode}: ${strip(r)}\n  ${hits.map(strip).join('\n  ')}`);
  }
} finally {
  await ctx.close();
  server.close();
  await rm(ext, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
