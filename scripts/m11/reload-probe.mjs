// Platform probe for self-updating (DESIGN.md section 24): what happens to an
// unpacked extension when its files are replaced on disk and it reloads itself,
// when the user allows it in private windows (which reloads it too), and when
// the files are replaced while the browser is closed.
//
// Loads a throwaway extension into Playwright's Chromium with DevTools
// `Extensions.loadUnpacked`: an extension loaded by `--load-extension` does not
// come back after a reload. Results are recorded in docs/VERIFIED.md, "Updates".
//
//   node scripts/m11/reload-probe.mjs            (HZ_HEADED=1 to watch)

import { chromium } from '@playwright/test';
import http from 'node:http';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const manifest = (n) => ({
  manifest_version: 3,
  name: 'hz-reload-probe',
  version: `0.0.${n}`,
  version_name: `0.0.${n} (build ${n})`,
  permissions: ['declarativeNetRequest', 'storage', 'alarms', 'scripting'],
  host_permissions: ['<all_urls>'],
  background: { service_worker: 'sw.js' },
  declarative_net_request: { rule_resources: [{ id: 'r', enabled: true, path: 'rules.json' }] },
});
const rules = (n) => [{ id: 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: `/blocked-by-${n}`, resourceTypes: ['xmlhttprequest'] } }];
const sw = (n) => `
const note = async (what) => { const { log = [] } = await chrome.storage.local.get('log'); await chrome.storage.local.set({ log: [...log, 'build ${n}: ' + what] }); };
const queue = (what) => { self.q = (self.q ?? Promise.resolve()).then(() => note(what)); };
queue('worker started');
chrome.runtime.onInstalled.addListener((d) => queue('onInstalled ' + JSON.stringify(d)));
chrome.runtime.onStartup.addListener(() => queue('onStartup'));
chrome.alarms.onAlarm.addListener((a) => queue('alarm ' + a.name));
self.addEventListener('install', () => queue('sw install'));
self.addEventListener('activate', () => queue('sw activate'));
`;
const page = (n) => `<!doctype html><title>page of build ${n}</title>`;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*' });
  res.end('<!doctype html><title>page</title>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const ext = await mkdtemp(path.join(os.tmpdir(), 'hz-reload-ext-'));
const profile = await mkdtemp(path.join(os.tmpdir(), 'hz-reload-profile-'));
const put = async (n) => {
  await writeFile(path.join(ext, 'rules.json'), JSON.stringify(rules(n)));
  await writeFile(path.join(ext, 'sw.js'), sw(n));
  await writeFile(path.join(ext, 'page.html'), page(n));
  await writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest(n)));
};
await put(1);
const launch = () =>
  chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: process.env.HZ_HEADED !== '1',
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging'],
  });
let ctx = await launch();
try {
  // As a user who loads an unpacked extension: with "Developer mode" on. With it off, a reload leaves the extension disabled.
  const settings = await ctx.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate((on) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: on }), process.env.HZ_DEVMODE !== '0');
  const cdp = await ctx.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: ext });
  await wait(1000);
  console.log(`loaded over DevTools; files now: ${(await readdir(ext)).join(', ')}`);
  // Everything is asked from an extension page: opened for each question, closed after it.
  const ask = async (fn, arg) => {
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${id}/page.html`);
      return await p.evaluate(fn, arg);
    } finally {
      await p.close();
    }
  };
  const state = () =>
    ask(async (u) => {
      const get = (p) => fetch(u + p).then(() => 'open', () => 'blocked');
      return {
        version: chrome.runtime.getManifest().version_name,
        installType: (await chrome.management.getSelf()).installType,
        onDisk: (await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json()).version_name,
        dynamicRules: (await chrome.declarativeNetRequest.getDynamicRules()).length,
        sessionRules: (await chrome.declarativeNetRequest.getSessionRules()).length,
        sessionStorage: (await chrome.storage.session.get('x')).x ?? null,
        alarms: (await chrome.alarms.getAll()).map((a) => a.name),
        contentScripts: (await chrome.scripting.getRegisteredContentScripts()).length,
        static: { 1: await get('/blocked-by-1'), 2: await get('/blocked-by-2'), 3: await get('/blocked-by-3') },
        page: document.title,
        log: (await chrome.storage.local.get('log')).log.slice(-4),
      };
    }, base);
  await ask(async () => {
    const rule = (id) => ({ id, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/never' } });
    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [rule(1)] });
    await chrome.declarativeNetRequest.updateSessionRules({ addRules: [rule(2)] });
    await chrome.storage.session.set({ x: 1 });
    await chrome.alarms.create('later', { delayInMinutes: 60 });
    await chrome.scripting.registerContentScripts([{ id: 'c', js: ['sw.js'], matches: ['https://none.example/*'] }]);
  });
  console.log('before', JSON.stringify(await state(), null, 1));

  await put(2);
  const tab = await ctx.newPage();
  await tab.goto(base);
  console.log('files replaced, not reloaded', JSON.stringify(await state(), null, 1));
  const t = Date.now();
  await ask(() => chrome.runtime.reload()).catch(() => undefined);
  await wait(1500);
  console.log('extension:', JSON.stringify(await settings.evaluate(async (x) => { const e = await chrome.developerPrivate.getExtensionInfo(x); return { state: e.state, version: e.version, disableReasons: e.disableReasons }; }, id)));
  console.log('after chrome.runtime.reload()', JSON.stringify(await state().catch((e) => String(e).split('\n')[0]), null, 1), `${Date.now() - t} ms`);
  console.log(`the open web page is still there: ${await tab.title()}`);

  await ask(() => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [2], addRules: [{ id: 2, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/never' } }] })).catch((e) => console.log(String(e).split('\n')[0]));
  await settings.evaluate((x) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: x, incognitoAccess: true }), id);
  await wait(1500);
  console.log('after "Allow in Incognito"', JSON.stringify(await state().catch((e) => String(e).split('\n')[0]), null, 1));

  await ctx.close();
  await put(3);
  ctx = await launch();
  for (const s of [1, 15]) {
    await wait(s * 1000);
    console.log(`files replaced while the browser was closed, ${s} s later`, JSON.stringify(await state().catch((e) => String(e).split('\n')[0]), null, 1));
  }
  await ask(() => chrome.runtime.reload()).catch(() => undefined);
  await wait(1500);
  console.log('after chrome.runtime.reload()', JSON.stringify(await state().catch((e) => String(e).split('\n')[0]), null, 1));
} finally {
  await ctx.close();
  server.close();
  await rm(ext, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
