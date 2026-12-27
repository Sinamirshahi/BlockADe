// Checks link skipping (DESIGN.md section 23) with real addresses that the
// bundled lists name: which page the browser ends up on, whether the service
// in between was asked, and how long the detour through the extension takes.
//
//   node scripts/m10/check-links.mjs [dist-test]

import { chromium } from '@playwright/test';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const src = path.resolve(ROOT, process.argv[2] ?? 'dist-test');
const DEST = 'https://example.com/?from=link';
const u = encodeURIComponent(DEST);
const b64 = Buffer.from(DEST).toString('base64');
const LINKS = {
  YouTube: `https://www.youtube.com/redirect?event=video_description&q=${u}`,
  Google: `https://www.google.com/url?q=${u}&sa=D`,
  DuckDuckGo: `https://duckduckgo.com/l/?uddg=${u}`,
  'Bing (base64)': `https://www.bing.com/ck/a?!&&p=1&u=a1${b64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}&ntb=1`,
  'Outlook Safe Links': `https://eur01.safelinks.protection.outlook.com/?url=${u}&data=1`,
  'a mail service (path)': `https://email.stripe.com/CL0/${u}/1/0100019-abc/xyz=1`,
  'a blocked service': `https://go.skimresources.com/?id=1&url=${u}`,
  'YouTube itself (no skip)': 'https://www.youtube.com/robots.txt',
};

const dir = await mkdtemp(path.join(os.tmpdir(), 'hz-links-'));
await cp(src, path.join(dir, 'ext'), { recursive: true, filter: (f) => !f.includes('_metadata') });
const ext = path.join(dir, 'ext');
const ctx = await chromium.launchPersistentContext(path.join(dir, 'profile'), { channel: 'chromium', args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
try {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  for (let i = 0; i < 100 && !(await sw.evaluate(async () => (await chrome.storage.local.get('reconciler')).reconciler)); i++) await new Promise((r) => setTimeout(r, 100));
  const rules = await sw.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter((r) => r.id >= 700 && r.id <= 999).length);
  console.log(`${rules} rules for tracking links`);
  const page = await ctx.newPage();
  await page.goto(DEST);
  for (const [name, link] of Object.entries(LINKS)) {
    const asked = [];
    // The browser's own redirect to the extension counts as a response too, but has no server address.
    const answers = [];
    const onResponse = (r) => answers.push(r.serverAddr().then((a) => a && asked.push(new URL(r.url()).hostname), () => undefined));
    page.on('response', onResponse);
    const t = Date.now();
    await page.goto(link, { waitUntil: 'commit' }).catch(() => undefined);
    await page.waitForURL((x) => !x.href.includes('/ui/skip/'), { timeout: 10_000 }).catch(() => undefined);
    const ms = Date.now() - t;
    page.off('response', onResponse);
    await Promise.all(answers);
    const host = new URL(link).hostname;
    console.log(`${name}: ${page.url().replace(/chrome-extension:\/\/[a-z]+/, '<extension>').slice(0, 90)} after ${ms} ms, ${host} ${asked.includes(host) ? 'WAS asked' : 'was not asked'}`);
  }
} finally {
  await ctx.close();
  await rm(dir, { recursive: true, force: true });
}
