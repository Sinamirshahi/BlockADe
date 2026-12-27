// Popup filters (DESIGN.md section 22): tabs that stay open, and the controls.
import { expect, tabIdOf, test, waitForReconcile } from '../support/fixtures.ts';
import { popupFor } from '../m4/support.ts';
import { closedPopups, expectClosed, expectOpen, openerPage, tabsOn } from './support.ts';

const AD = '/hzt/hzpage';

test('a link the user clicks opens, also with the keyboard; a script using the click does not', async ({ context, sw, server }) => {
  const ad = server.url('pop-ad.test', AD);
  const page = await openerPage(context, server, 'site-a.test', [], `<a id="link" target="_blank" href="${ad}">link</a> <a id="hijack" target="_blank" href="${server.url('cdn.test', AD)}" onclick="window.open('${ad}?hijack')">other</a>`);
  const closeAd = async () => {
    for (const p of context.pages()) if (p !== page) await p.close();
    await expect.poll(() => tabsOn(sw, 'pop-ad.test')).toBe(0);
  };
  await page.click('#link');
  await expectOpen(sw, 'pop-ad.test');
  await closeAd();
  await page.click('#link', { modifiers: ['Control'] });
  await expectOpen(sw, 'pop-ad.test');
  await closeAd();
  await page.mouse.click(400, 400); // Something else pressed in between.
  await page.focus('#link');
  await page.keyboard.press('Enter');
  await expectOpen(sw, 'pop-ad.test');
  await closeAd();
  await page.click('#hijack');
  await expectClosed(sw, page, 'pop-ad.test', '||pop-ad.test^$popup');
});

test('tabs no page opened stay: typed addresses, and tabs of other programs', async ({ context, sw, server }) => {
  const typed = await context.newPage();
  await typed.goto(server.url('pop-ad.test', AD));
  await expectOpen(sw, 'pop-ad.test');
  await typed.close();
  await sw.evaluate((url) => void chrome.tabs.create({ url }), server.url('pop-ad.test', AD));
  await expectOpen(sw, 'pop-ad.test');
});

test('nothing is closed for a trusted site, a paused tab, or with the setting off', async ({ context, sw, server, extensionId }) => {
  const ad = server.url('pop-ad.test', AD);
  const page = await openerPage(context, server, 'site-a.test', [ad]);
  const closeAd = async () => {
    for (const p of context.pages()) if (p.url().includes('pop-ad.test')) await p.close();
    await expect.poll(() => tabsOn(sw, 'pop-ad.test')).toBe(0);
  };
  const opensWith = async (set: Record<string, unknown>, undo: Record<string, unknown>) => {
    const since = Date.now();
    await sw.evaluate((s) => chrome.storage.local.set(s), set);
    await waitForReconcile(sw, since);
    await page.click('#b0');
    await expectOpen(sw, 'pop-ad.test');
    await closeAd();
    const again = Date.now();
    await sw.evaluate((s) => chrome.storage.local.set(s), undo);
    await waitForReconcile(sw, again);
  };
  await opensWith({ sites: { 'site-a.test': { network: false } } }, { sites: {} });
  await opensWith({ sites: { 'pop-ad.test': { network: false } } }, { sites: {} });
  await opensWith({ 'tmp.tabs.paused': [await tabIdOf(sw, page.url())] }, { 'tmp.tabs.paused': [] });

  // The setting, from the dashboard.
  const dash = await context.newPage();
  await dash.goto(`chrome-extension://${extensionId}/ui/dashboard/index.html#sites`);
  const box = dash.getByTestId('popups');
  await expect(box).toBeChecked();
  let since = Date.now();
  await box.uncheck();
  await waitForReconcile(sw, since);
  await page.click('#b0');
  await expectOpen(sw, 'pop-ad.test');
  await closeAd();
  since = Date.now();
  await box.check();
  await waitForReconcile(sw, since);
  await page.click('#b0');
  await expectClosed(sw, page, 'pop-ad.test', '||pop-ad.test^$popup');
});

test('the popup lists what was closed, opens it on request, and allows it from now on', async ({ context, sw, server, extensionId }) => {
  const page = await openerPage(context, server, 'site-a.test', [server.url('pop-ad.test', AD)]);
  const tabId = await tabIdOf(sw, page.url());
  const before = await popupFor(context, extensionId, tabId);
  await expect(before.getByTestId('toggle')).toBeVisible();
  await expect(before.getByTestId('closed-popups')).toHaveCount(0);
  await before.close();

  await page.click('#b0');
  await expectClosed(sw, page, 'pop-ad.test', '||pop-ad.test^$popup');
  let popup = await popupFor(context, extensionId, tabId);
  const card = popup.getByTestId('closed-popups');
  await expect(card).toContainText('pop-ad.test');
  await expect(card).toContainText('||pop-ad.test^$popup');
  await expect(card).toContainText('Test: content');

  await popup.getByTestId('closed-popup-open').click();
  await expect.poll(() => tabsOn(sw, 'pop-ad.test')).toBe(1);
  await new Promise((r) => setTimeout(r, 700));
  expect(await tabsOn(sw, 'pop-ad.test')).toBe(1);
  for (const p of context.pages()) if (p.url().includes('pop-ad.test')) await p.close();

  popup = await popupFor(context, extensionId, tabId);
  const since = Date.now();
  await popup.getByTestId('closed-popup-allow').click();
  await waitForReconcile(sw, since);
  await expect.poll(() => sw.evaluate(async () => ((await chrome.storage.local.get('userFilters'))['userFilters'] as { text: string } | undefined)?.text ?? '')).toContain('@@||pop-ad.test^$popup,domain=site-a.test');
  await popup.close();
  const n = (await closedPopups(sw)).length;
  await page.click('#b0');
  await expect.poll(() => tabsOn(sw, 'pop-ad.test')).toBe(1);
  await new Promise((r) => setTimeout(r, 700));
  expect(await tabsOn(sw, 'pop-ad.test')).toBe(1);
  expect((await closedPopups(sw)).length).toBe(n);

  // The list goes with the tab.
  await page.close();
  await expect.poll(async () => (await closedPopups(sw)).length).toBe(0);
});
