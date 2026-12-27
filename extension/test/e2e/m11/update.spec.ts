// Updates of the extension itself (DESIGN.md section 24).
import { chromium, type Page } from '@playwright/test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { copyExtension, DIST_TEST, expect, getServiceWorker, test, waitForReconcile, type Worker } from '../support/fixtures.ts';

/** Runs the alarm now; returns once it fired (it is then set for half an hour later). */
const fireAlarm = (sw: Worker) =>
  sw.evaluate(async () => {
    await chrome.alarms.create('hz-app-update', { when: Date.now(), periodInMinutes: 30 });
    for (let i = 0; i < 100 && ((await chrome.alarms.get('hz-app-update'))?.scheduledTime ?? 0) < Date.now() + 60_000; i++) await new Promise((r) => setTimeout(r, 50));
  });
const update = (sw: Worker) => sw.evaluate(async () => ((await chrome.storage.local.get('app.update'))['app.update'] ?? {}) as { latest?: { version: string }; error?: string; checkedAt?: number; nextAt?: number });
const release = (version: string) => JSON.stringify({ tag_name: `v${version}`, published_at: '2027-01-02T00:00:00Z', assets: [{ name: `blockade-${version}.zip`, state: 'uploaded' }] });

test('a newer release is announced, once a day at most, and only when asked for', async ({ context, sw, server, extensionId }) => {
  const api = '/releases/latest';
  let version = '99.1.0';
  let status = 200;
  server.route('gh.test', api, (_u, req) => (req.headers['if-none-match'] === `"${version}"` ? { status: 304 } : { status, type: 'application/json', body: status === 200 ? release(version) : '{}', headers: { etag: `"${version}"` } }));
  await sw.evaluate((u) => chrome.storage.local.set({ 'test.releaseApi': u, settings: { schemaVersion: 1, appUpdates: false } }), server.url('gh.test', api));
  await fireAlarm(sw);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/ui/popup/index.html`);
  await popup.waitForTimeout(1000);
  expect(server.hitsFor('gh.test')).toEqual([]);

  await sw.evaluate(() => chrome.storage.local.set({ settings: { schemaVersion: 1 } }));
  await fireAlarm(sw);
  await expect(popup.getByTestId('app-newer')).toContainText('99.1.0');
  await expect(popup.getByRole('link', { name: 'What is new' })).toHaveAttribute('href', 'https://github.com/Sinamirshahi/BlockADe/releases/tag/v99.1.0');
  expect(server.hitsFor('gh.test').map((h) => h.headers.cookie)).toEqual([undefined]);
  // Not again the same day.
  await fireAlarm(sw);
  await popup.waitForTimeout(500);
  expect(server.hitsFor('gh.test').length).toBe(1);

  // "Not now" is for this version; the About tab still says it.
  await popup.getByTestId('app-hide').click();
  await expect(popup.getByTestId('app-newer')).toHaveCount(0);
  const dash = await context.newPage();
  await dash.goto(`chrome-extension://${extensionId}/ui/dashboard/index.html#about`);
  await expect(dash.getByTestId('app-state')).toContainText('99.1.0');
  await dash.getByTestId('app-check').click();
  await expect.poll(() => server.hitsFor('gh.test').length).toBe(2);
  expect(server.hitsFor('gh.test')[1]!.headers['if-none-match']).toBe('"99.1.0"');
  await expect(dash.getByTestId('app-state')).toContainText('99.1.0');
  version = '99.2.0';
  await dash.getByTestId('app-check').click();
  await expect(dash.getByTestId('app-state')).toContainText('99.2.0');
  await expect(popup.getByTestId('app-newer')).toContainText('99.2.0');

  // A failed check is reported and keeps what was known; an old version is no news.
  status = 503;
  version = '99.3.0';
  await dash.getByTestId('app-check').click();
  await expect(dash.getByTestId('app-updates')).toContainText('http-503');
  await expect(dash.getByTestId('app-state')).toContainText('99.2.0');
  status = 200;
  version = '0.0.9';
  await dash.getByTestId('app-check').click();
  await expect(dash.getByTestId('app-state')).toHaveText('You have the newest version.');
  await expect(popup.getByTestId('app-newer')).toHaveCount(0);
  expect((await update(sw)).error).toBeUndefined();
});

test('the question for new versions gets through the user\'s own filters, for the extension only', async ({ context, sw, server }) => {
  server.route('gh.test', '/api', { type: 'application/json', body: release('99.1.0'), headers: { 'access-control-allow-origin': '*' } });
  await sw.evaluate((u) => chrome.storage.local.set({ 'test.releaseApi': u, userFilters: { text: '||gh.test^', updatedAt: Date.now() } }), server.url('gh.test', '/api'));
  await waitForReconcile(sw, Date.now());
  await fireAlarm(sw);
  await expect.poll(async () => (await update(sw)).latest?.version).toBe('99.1.0');
  const page = await context.newPage();
  await page.goto(server.html('site-a.test', '/ask', '<!DOCTYPE html>x'));
  expect(await page.evaluate((u) => fetch(u).then(() => 'open', () => 'blocked'), server.url('gh.test', '/api'))).toBe('blocked');
});

// An extension loaded with --load-extension does not come back after a reload,
// so this one is loaded over DevTools, as "Load unpacked" does it.
test('a new build in the folder is loaded, but not while the user is in the middle of something', async () => {
  const ext = await copyExtension(DIST_TEST);
  const profile = await mkdtemp(path.join(os.tmpdir(), 'hz-reload-'));
  const launch = () => chromium.launchPersistentContext(profile, { channel: 'chromium', headless: process.env['HZ_HEADED'] !== '1', ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  let context = await launch();
  try {
    const browserPage: Page = await context.newPage();
    await browserPage.goto('chrome://extensions');
    await browserPage.evaluate(() => (chrome as unknown as { developerPrivate: { updateProfileConfiguration(c: object): Promise<void> } }).developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
    const cdp = await context.browser()!.newBrowserCDPSession();
    const { id } = (await cdp.send('Extensions.loadUnpacked' as never, { path: ext } as never)) as unknown as { id: string };
    const sw = await getServiceWorker(context);
    await waitForReconcile(sw);
    // Which worker is running: the build id is in its code, and pages can ask for it.
    const running = async () => {
      const p = await context.newPage();
      try {
        await p.goto(`chrome-extension://${id}/ui/skip/index.html`);
        return (await p.evaluate(() => chrome.runtime.sendMessage({ type: 'app.build' }))) as string;
      } catch {
        return 'reloading';
      } finally {
        await p.close();
      }
    };
    const first = await running();
    expect(first).toMatch(/^[0-9a-f]{8}$/);
    expect(await sw.evaluate(() => chrome.runtime.getManifest().version_name)).toContain(`build ${first})`);
    let current = first;

    /** Puts another build into the folder, as the updater does: manifest.json last. */
    const put = async (build: string, complete = true) => {
      const m = JSON.parse(await readFile(path.join(ext, 'manifest.json'), 'utf8')) as { version: string; version_name: string };
      m.version_name = `${m.version} (build ${build})`;
      if (complete) {
        const code = await readFile(path.join(ext, 'sw.js'), 'utf8');
        expect(code.split(current).length).toBe(2);
        await writeFile(path.join(ext, 'sw.js'), code.replace(current, build));
        current = build;
        const b = JSON.parse(await readFile(path.join(ext, 'build.json'), 'utf8')) as object;
        await writeFile(path.join(ext, 'build.json'), JSON.stringify({ ...b, build }));
      }
      await writeFile(path.join(ext, 'manifest.json'), JSON.stringify(m));
    };
    const stays = async (what: string) => {
      await fireAlarm(sw);
      await browserPage.waitForTimeout(1000);
      expect(await running(), what).toBe(first);
    };
    await put('feed0001', false);
    await stays('a copy that is not complete');
    await put('feed0001');
    await sw.evaluate(() => chrome.storage.local.set({ 'tmp.tabs.paused': [12345] }));
    await stays('a paused tab');
    await sw.evaluate(() => chrome.storage.local.set({ 'tmp.tabs.paused': [], userFilters: { text: 'example.com##.x', updatedAt: 1 } }));
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/ui/popup/index.html`);
    await expect(popup.getByTestId('app-replaced')).toContainText('ready to load');
    await stays('an open page of the extension');
    await popup.close();

    const before = Date.now();
    // The reload may end the worker before the answer.
    await fireAlarm(sw).catch(() => undefined);
    const state = async () => {
      const p = await context.newPage();
      try {
        await p.goto(`chrome-extension://${id}/ui/strict/index.html`);
        return await p.evaluate(async () => {
          const g = (await chrome.storage.local.get(['reconciler', 'userFilters'])) as { reconciler: { at: number; ok: boolean }; userFilters: { text: string } };
          return { build: await chrome.runtime.sendMessage({ type: 'app.build' }), at: g.reconciler.at, ok: g.reconciler.ok, filters: g.userFilters.text, scripts: (await chrome.scripting.getRegisteredContentScripts()).length, alarm: !!(await chrome.alarms.get('hz-app-update')) };
        });
      } catch {
        return undefined;
      } finally {
        await p.close();
      }
    };
    // Running the new build, everything back in force, the user's data kept.
    await expect.poll(async () => { const s = await state(); return s && s.at > before ? { ...s, at: 0, scripts: s.scripts > 0 } : undefined; }, { timeout: 20_000 }).toEqual({ build: 'feed0001', at: 0, ok: true, filters: 'example.com##.x', scripts: true, alarm: true });

    // Replaced while the browser is closed: it starts with the old worker, which loads the new build.
    await context.close();
    await put('feed0002');
    context = await launch();
    await expect.poll(running, { timeout: 20_000 }).toBe('feed0002');
  } finally {
    await context.close();
    await rm(ext, { recursive: true, force: true });
    await rm(profile, { recursive: true, force: true });
  }
});

test("what an earlier version stored under another database name is taken over", async ({ context, sw, extensionId }) => {
  await waitForReconcile(sw);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/ui/dashboard/index.html`);
  // As after an update from 0.3.0 or older: the data is in a database of another name, and ours is not there yet.
  await page.evaluate(async () => {
    const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
    const req = indexedDB.open('earlier-name', 2);
    req.onupgradeneeded = () => ['listUnits', 'listText', 'analyzerCache', 'journal'].forEach((s) => req.result.createObjectStore(s));
    const db = await done(req);
    const tx = db.transaction(['listText', 'journal'], 'readwrite');
    tx.objectStore('listText').put('||kept.test^', 'https://lists.example/kept.txt');
    tx.objectStore('journal').put([1, 2, 3], 'block-1');
    await new Promise((ok) => (tx.oncomplete = ok));
    db.close();
    await done(indexedDB.deleteDatabase('blockade'));
  });
  // The next use makes the database.
  await sw.evaluate(() => chrome.storage.local.set({ userFilters: { text: '||mine.test^\n', updatedAt: Date.now() } }));
  const names = () => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  await expect.poll(names).toEqual(['blockade']);
  const read = () =>
    page.evaluate(async () => {
      const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
      const db = await done(indexedDB.open('blockade'));
      const tx = db.transaction(['listText', 'journal', 'listUnits']);
      const out = { text: await done(tx.objectStore('listText').get('https://lists.example/kept.txt')), journal: await done(tx.objectStore('journal').get('block-1')), units: (await done(tx.objectStore('listUnits').getAllKeys())).length };
      db.close();
      return out;
    });
  await expect.poll(async () => (await read()).units).toBeGreaterThan(0);
  expect(await read()).toMatchObject({ text: '||kept.test^', journal: [1, 2, 3] });
});
