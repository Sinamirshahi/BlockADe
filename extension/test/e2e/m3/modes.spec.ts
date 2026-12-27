// M3, the rest (DESIGN.md section 8): generic hiding in the Complete mode, the
// per-site switches and the popup's mode slider, and strict blocking.

import { expect, tabIdOf, test, waitForReconcile, waitForRulesets, type Page, type Worker } from '../support/fixtures.ts';
import type { TestServer } from '../support/server.ts';
import { display } from '../m4/support.ts';

const PAGE = `<!DOCTYPE html><html><body>
  <div class="hz-ad" id="ad">specific</div>
  <div class="hz-generic" id="generic">generic</div>
  <div id="later-host"></div>
  <script>setTimeout(() => { const d = document.createElement('div'); d.className = 'hz-generic'; d.id = 'later'; d.textContent = 'later'; document.body.append(d); }, 200);</script>
</body></html>`;

async function setSites(sw: Worker, sites: Record<string, unknown>, settings?: Record<string, unknown>): Promise<void> {
  const since = Date.now();
  await sw.evaluate(({ sites, settings }) => chrome.storage.local.set({ sites, ...(settings ? { settings: { schemaVersion: 1, ...settings } } : {}) }), { sites, settings });
  await waitForReconcile(sw, since);
}

async function load(page: Page, server: TestServer, host: string, tag: string): Promise<Record<string, unknown>> {
  await page.goto(server.html(host, `/m3-${tag}`, PAGE.replace('</body>', `<img src="${server.url('ads.test', `/hzt/content-net?t=${tag}`)}"></body>`)));
  await page.waitForTimeout(500);
  return {
    specific: await display(page, 'ad'),
    generic: await display(page, 'generic'),
    later: await display(page, 'later'),
    scriptlet: await page.evaluate(() => (window as unknown as Record<string, unknown>)['hzAdsEnabled'] ?? 'not run'),
    network: server.hit('ads.test', `/hzt/content-net?t=${tag}`) ? 'loaded' : 'blocked',
  };
}

/** What the popup's slider stores for a site that differs from the default mode. */
const STANDARD = { cosmetic: true, generic: false, scriptlets: true };
const COMPLETE = { cosmetic: true, generic: true, scriptlets: true };

test('generic hiding applies in the Complete mode (the default) only, also to elements added later, and honours a site exception', async ({ context, sw, server }) => {
  await waitForRulesets(sw);
  await waitForReconcile(sw);
  const page = await context.newPage();
  // Nothing chosen: Complete.
  expect(await sw.evaluate(async () => ((await chrome.storage.local.get('settings'))['settings'] as { mode?: string } | undefined)?.mode)).toBeUndefined();
  expect(await load(page, server, 'site-a.test', 'default')).toMatchObject({ specific: 'hidden', generic: 'hidden', later: 'hidden' });
  expect(await load(page, server, 'site-b.test', 'exception')).toMatchObject({ generic: 'visible' });
  // One site on Standard.
  await setSites(sw, { 'site-a.test': STANDARD });
  expect(await load(page, server, 'site-a.test', 'site-standard')).toMatchObject({ specific: 'hidden', generic: 'visible', later: 'visible' });
  expect(await load(page, server, 'site-c.test', 'other-site')).toMatchObject({ generic: 'hidden' });
  // Standard chosen as the default, one site on Complete.
  await setSites(sw, { 'site-a.test': COMPLETE }, { mode: 'standard' });
  expect(await load(page, server, 'site-c.test', 'default-standard')).toMatchObject({ generic: 'visible', later: 'visible' });
  expect(await load(page, server, 'site-a.test', 'site-complete')).toMatchObject({ specific: 'hidden', generic: 'hidden', later: 'hidden' });
});

test('each per-site switch turns off exactly its layer', async ({ context, sw, server }) => {
  await waitForRulesets(sw);
  await setSites(sw, {}, { mode: 'complete' });
  const page = await context.newPage();
  const all = { specific: 'hidden', generic: 'hidden', scriptlet: false, network: 'blocked' };
  expect(await load(page, server, 'site-a.test', 'all-on')).toMatchObject(all);

  await setSites(sw, { 'site-a.test': { network: false } }, { mode: 'complete' });
  expect(await load(page, server, 'site-a.test', 'network-off')).toMatchObject({ specific: 'visible', generic: 'visible', scriptlet: 'not run', network: 'loaded' });

  await setSites(sw, { 'site-a.test': { cosmetic: false } }, { mode: 'complete' });
  expect(await load(page, server, 'site-a.test', 'cosmetic-off')).toMatchObject({ ...all, specific: 'visible' });

  await setSites(sw, { 'site-a.test': { generic: false } }, { mode: 'complete' });
  expect(await load(page, server, 'site-a.test', 'generic-off')).toMatchObject({ ...all, generic: 'visible' });

  await setSites(sw, { 'site-a.test': { scriptlets: false } }, { mode: 'complete' });
  expect(await load(page, server, 'site-a.test', 'scriptlets-off')).toMatchObject({ ...all, scriptlet: 'not run' });

  // Another site keeps everything.
  expect(await load(page, server, 'site-c.test', 'other')).toMatchObject({ generic: 'hidden', network: 'blocked' });
});

test('the popup slider sets the site to a preset, and Complete (the default) clears it', async ({ context, sw, server, extensionId }) => {
  await waitForReconcile(sw);
  const page = await context.newPage();
  const url = server.html('www.site-a.test', '/m3-slider', '<!DOCTYPE html><p>slider</p>');
  await page.goto(url);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/ui/popup/index.html?tabId=${await tabIdOf(sw, url)}`);
  const slider = popup.getByTestId('mode');
  const stored = () => sw.evaluate(async () => (await chrome.storage.local.get('sites'))['sites'] ?? {});
  await expect(popup.locator('label[for=mode]')).toHaveText('Filtering on this site: Complete');
  for (const [value, expected] of [
    ['1', { 'site-a.test': { cosmetic: false, generic: false, scriptlets: false } }],
    ['2', { 'site-a.test': STANDARD }],
    ['0', { 'site-a.test': { network: false } }],
    ['3', {}],
  ] as const) {
    await slider.fill(value);
    await expect.poll(stored).toEqual(expected);
  }
  await expect(popup.getByTestId('reload')).toBeVisible();
});

test('strict blocking: a warning page, Open it this time for that tab, no warning again, exceptions and the switch', async ({ context, sw, server, extensionId }) => {
  await waitForRulesets(sw);
  await waitForReconcile(sw);
  const target = server.html('strict-site.test', '/m3-strict', '<!DOCTYPE html><title>target</title><p id="target">target</p>');
  const page = await context.newPage();
  await page.goto(target);
  await expect(page).toHaveURL(new RegExp(`^chrome-extension://${extensionId}/ui/strict/index.html\\?r=test-content#http://strict-site\\.test`));
  await expect(page.getByTestId('strict-url')).toHaveText(target);
  await expect(page.getByTestId('strict-reason')).toContainText('strict-site.test');
  expect(server.hit('strict-site.test', '/m3-strict')).toBe(false);

  await page.getByTestId('strict-proceed').click();
  await expect(page.locator('#target')).toHaveText('target');
  // Only for that tab.
  const other = await context.newPage();
  await other.goto(target);
  await expect(other).toHaveURL(/ui\/strict\/index\.html/);

  await other.getByTestId('strict-exempt').click();
  await expect(other.locator('#target')).toHaveText('target');
  expect(await sw.evaluate(async () => ((await chrome.storage.local.get('settings'))['settings'] as { strictExempt?: string[] }).strictExempt)).toEqual(['strict-site.test']);

  // A list's @@…$document exception lets the page load.
  const ok = server.html('strict-ok.test', '/m3-ok', '<!DOCTYPE html><p id="ok">ok</p>');
  await other.goto(ok);
  await expect(other.locator('#ok')).toHaveText('ok');

  // The user's own whole-host blocks warn too, naming My filters.
  const since = Date.now();
  await sw.evaluate(() => chrome.storage.local.set({ userFilters: { text: '||mine-strict.test^\n', updatedAt: Date.now() } }));
  await waitForReconcile(sw, since);
  await expect.poll(async () => (await sw.evaluate(() => chrome.declarativeNetRequest.getDynamicRules())).some((r) => r.id === 20)).toBe(true);
  await other.goto(server.html('mine-strict.test', '/m3-mine', '<!DOCTYPE html><p>mine</p>'));
  await expect(other).toHaveURL(/ui\/strict\/index\.html\?r=user#/);
  await expect(other.getByTestId('strict-reason')).toContainText('My filters');

  // Switched off: no warning page; a block filter without types does not stop navigation.
  const since2 = Date.now();
  await sw.evaluate(async () => {
    const s = (await chrome.storage.local.get('settings'))['settings'] as Record<string, unknown>;
    await chrome.storage.local.set({ settings: { ...s, strictBlocking: false, strictExempt: [] } });
  });
  await waitForReconcile(sw, since2);
  const third = await context.newPage();
  await third.goto(target);
  await expect(third.locator('#target')).toHaveText('target');
});
