// M4c: reveal (DESIGN.md section 19.9).

import { expect, tabIdOf, test, waitForReconcile, waitForRulesets, type Page } from '../support/fixtures.ts';
import { applyUserFilters, display, userFiltersApplied } from '../m4/support.ts';
import { clickControl, extensionPage, inspect, isolated, startTool, userFiltersText, waitForTool } from '../m4b/support.ts';

const PAGE = `<!DOCTYPE html><html><body>
  <div class="hz-ad" id="ad">from a list</div>
  <div class="hz-sponsor" id="sponsor">Sponsored post</div>
  <div class="hz-mine" id="mine">my own rule</div>
  <div id="control">control</div>
</body></html>`;

interface RevealState {
  mode: string;
  rows: { selector: string; sources: string[]; count: number; filter?: string; list?: string; line?: number; done?: string }[];
}

const state = async (sw: Parameters<typeof inspect>[0], tabId: number) => (await inspect(sw, tabId)).state as unknown as RevealState;
const all = (page: Page) => Promise.all(['ad', 'sponsor', 'mine', 'control'].map((id) => display(page, id)));

test('reveal shows what is hidden and by which filter; "Keep showing" saves an exception; Done hides the rest again', async ({ context, sw, server, extensionId }) => {
  await waitForRulesets(sw);
  await waitForReconcile(sw);
  await applyUserFilters(sw, 'site-a.test##.hz-mine\n');
  const page = await context.newPage();
  const url = server.html('site-a.test', '/reveal', PAGE);
  await page.goto(url);
  await expect.poll(() => all(page)).toEqual(['hidden', 'hidden', 'hidden', 'visible']);
  const tabId = await tabIdOf(sw, url);
  const ext = await extensionPage(context, extensionId);
  await startTool(ext, tabId, 'reveal');
  await waitForTool(sw, tabId, 'reveal');
  await expect.poll(() => all(page)).toEqual(['visible', 'visible', 'visible', 'visible']);
  await expect.poll(async () => (await state(sw, tabId)).rows.find((r) => r.selector === '.hz-ad')?.list).toBe('Test: content');
  const rows = (await state(sw, tabId)).rows;
  const ad = rows.find((r) => r.selector === '.hz-ad')!;
  expect(ad).toMatchObject({ sources: ['test-content'], count: 1, filter: 'site-a.test##.hz-ad' });
  expect(ad.line).toBeGreaterThan(0);
  expect(rows.find((r) => r.selector.startsWith('.hz-sponsor'))).toMatchObject({ sources: ['test-content'], count: 1 });
  expect(rows.find((r) => r.selector === '.hz-mine')).toMatchObject({ sources: ['user'], count: 1 });

  const i = rows.findIndex((r) => r.selector === '.hz-ad');
  await clickControl(page, sw, tabId, `keep-${i}`);
  await expect.poll(async () => (await state(sw, tabId)).rows[i]!.done).toBe('kept');
  expect(await userFiltersText(sw)).toContain('site-a.test#@#.hz-ad');
  await clickControl(page, sw, tabId, 'done');
  await expect.poll(async () => (await inspect(sw, tabId)).tool).toBeUndefined();
  await expect.poll(() => all(page)).toEqual(['visible', 'hidden', 'hidden', 'visible']);
  // The page cannot see the hiding: it is back in a user-origin sheet.
  await expect.poll(() => page.evaluate(() => document.adoptedStyleSheets.length)).toBe(0);

  await userFiltersApplied(sw);
  await page.reload();
  await expect.poll(() => all(page)).toEqual(['visible', 'hidden', 'hidden', 'visible']);
});

test('a rule for every site that hides something here: reveal names it, and "Keep showing" excepts this site only', async ({ context, sw, server, extensionId }) => {
  await waitForRulesets(sw);
  await waitForReconcile(sw);
  const body = '<!DOCTYPE html><html><body><div class="hz-generic" id="generic">wanted</div></body></html>';
  const page = await context.newPage();
  const url = server.html('site-a.test', '/reveal-generic', body);
  await page.goto(url);
  await expect.poll(() => display(page, 'generic')).toBe('hidden');
  const tabId = await tabIdOf(sw, url);
  const ext = await extensionPage(context, extensionId);
  await startTool(ext, tabId, 'reveal');
  await waitForTool(sw, tabId, 'reveal');
  await expect.poll(async () => (await state(sw, tabId)).rows.find((r) => r.selector === '.hz-generic')).toMatchObject({ sources: ['test-content'], count: 1, filter: '##.hz-generic', list: 'Test: content' });
  await clickControl(page, sw, tabId, `keep-${(await state(sw, tabId)).rows.findIndex((r) => r.selector === '.hz-generic')}`);
  await expect.poll(() => userFiltersText(sw)).toContain('site-a.test#@#.hz-generic');
  await clickControl(page, sw, tabId, 'done');
  await userFiltersApplied(sw);
  await page.reload();
  await expect.poll(() => display(page, 'generic')).toBe('visible');
  await page.goto(server.html('site-c.test', '/reveal-generic', body));
  await expect.poll(() => display(page, 'generic')).toBe('hidden');
});

test('for the user\'s own rule reveal offers "Delete this rule", which Undo takes back', async ({ context, sw, server, extensionId }) => {
  await waitForReconcile(sw);
  await applyUserFilters(sw, 'site-a.test##.hz-mine\n');
  const page = await context.newPage();
  const url = server.html('site-a.test', '/reveal-mine', PAGE);
  await page.goto(url);
  const tabId = await tabIdOf(sw, url);
  const ext = await extensionPage(context, extensionId);
  await startTool(ext, tabId, 'reveal');
  await waitForTool(sw, tabId, 'reveal');
  const i = (await state(sw, tabId)).rows.findIndex((r) => r.selector === '.hz-mine');
  await clickControl(page, sw, tabId, `delete-${i}`);
  await expect.poll(async () => (await state(sw, tabId)).rows[i]!.done).toBe('deleted');
  expect(await userFiltersText(sw)).toBe('');
  await clickControl(page, sw, tabId, `undo-${i}`);
  await expect.poll(() => userFiltersText(sw)).toBe('site-a.test##.hz-mine\n');
  // Quitting without a choice restores the hiding exactly.
  await page.keyboard.press('Escape');
  await expect.poll(() => all(page)).toEqual(['hidden', 'hidden', 'hidden', 'visible']);
});

test('a page with nothing hidden says so', async ({ context, sw, server, extensionId }) => {
  await waitForReconcile(sw);
  const page = await context.newPage();
  const url = server.html('site-c.test', '/reveal-nothing', '<!DOCTYPE html><p id="control">plain</p>');
  await page.goto(url);
  const tabId = await tabIdOf(sw, url);
  const ext = await extensionPage(context, extensionId);
  await startTool(ext, tabId, 'reveal');
  await waitForTool(sw, tabId, 'reveal');
  expect((await state(sw, tabId)).rows).toEqual([]);
  expect(await isolated(sw, tabId, () => !!(self as unknown as { hzTools?: { inspect(): { rect?(n: string): unknown } } }).hzTools?.inspect().rect?.('nothing'), null)).toBe(true);
});

test('a rule taken back at once is gone, however slow the worker inserts stylesheets', async ({ context, sw, server }) => {
  await waitForRulesets(sw);
  await waitForReconcile(sw);
  const page = await context.newPage();
  const url = server.html('site-a.test', '/slow-insert', PAGE);
  await page.goto(url);
  await expect.poll(() => all(page)).toEqual(['hidden', 'hidden', 'visible', 'visible']);
  await expect.poll(() => page.evaluate(() => document.adoptedStyleSheets.length)).toBe(0);
  // The worker handles messages side by side. Every insertion now takes a moment, as on a busy computer, so
  // the page's next message would arrive before the sheet it replaces is in place.
  await sw.evaluate(() => {
    const insert = chrome.scripting.insertCSS.bind(chrome.scripting);
    chrome.scripting.insertCSS = (async (i: chrome.scripting.CSSInjection) => {
      await new Promise((r) => setTimeout(r, 300));
      await insert(i);
    }) as typeof chrome.scripting.insertCSS;
  });
  await isolated(sw, await tabIdOf(sw, url), async () => {
    const tools = (globalThis as unknown as { hzCosmetic: { tools: { add(e: string): void; remove(e: string): void } } }).hzCosmetic.tools;
    tools.add('#control');
    await new Promise((r) => setTimeout(r, 50));
    tools.remove('#control');
  }, null);
  await page.waitForTimeout(1_200);
  expect(await all(page)).toEqual(['hidden', 'hidden', 'visible', 'visible']);
  expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(0);
});
