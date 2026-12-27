// Popup filters (DESIGN.md section 22): which tabs are closed.
import { expect, test, WorkerMonitor } from '../support/fixtures.ts';
import { applyUserFilters } from '../m4/support.ts';
import { expectClosed, expectOpen, openerPage } from './support.ts';

test('a listed popup is closed; an exception and other addresses open', async ({ context, sw, server }) => {
  const page = await openerPage(context, server, 'site-a.test', [server.url('pop-ad.test', '/hzt/hzpage'), server.url('ok.pop-ad.test', '/hzt/hzpage'), server.url('cdn.test', '/hzt/hzpage')]);
  await page.click('#b0');
  const p = await expectClosed(sw, page, 'pop-ad.test', '||pop-ad.test^$popup');
  expect(p).toMatchObject({ top: 'site-a.test', from: 'site-a.test', source: 'test-content' });
  // The list's exception, and a host no filter names.
  await page.click('#b1');
  await expectOpen(sw, 'ok.pop-ad.test');
  await page.click('#b2');
  await expectOpen(sw, 'cdn.test');
});

test('domain= and 3p look at the document that opens the tab', async ({ context, sw, server }) => {
  const from = server.url('pop-from.test', '/hzt/hzpage');
  const b = await openerPage(context, server, 'site-b.test', [from]);
  await b.click('#b0');
  await expectOpen(sw, 'pop-from.test');
  for (const p of context.pages()) if (p.url().includes('pop-from.test')) await p.close();

  // From the site itself, and from its frame inside another site's page.
  const a = await openerPage(context, server, 'site-a.test', [from]);
  await a.click('#b0');
  await expectClosed(sw, a, 'pop-from.test', '||pop-from.test^$popup,domain=site-a.test');
  const outer = await openerPage(context, server, 'cdn.test', [], `<iframe src="${server.url('site-a.test', '/opener')}"></iframe>`);
  await outer.frameLocator('iframe').locator('#b0').click();
  await expect.poll(() => sw.evaluate(async () => ((await chrome.storage.local.get('tmp.popups'))['tmp.popups'] as { top: string; from: string }[]).map((p) => `${p.top} ${p.from}`))).toContain('cdn.test site-a.test');

  // 3p: not when the site opens its own address.
  const own = await openerPage(context, server, 'www.pop-3p.test', [server.url('pop-3p.test', '/hzt/hzpage')]);
  await own.click('#b0');
  await expectOpen(sw, 'pop-3p.test');
  for (const p of context.pages()) if (new URL(p.url()).hostname === 'pop-3p.test') await p.close();
  const other = await openerPage(context, server, 'site-b.test', [server.url('pop-3p.test', '/hzt/hzpage')]);
  await other.click('#b0');
  await expectClosed(sw, other, 'pop-3p.test', '||pop-3p.test^$popup,3p');
});

test('a tab that is forwarded to a listed address is closed there', async ({ context, sw, server }) => {
  const target = server.url('pop-ad.test', '/hzt/hzpage');
  server.route('cdn.test', '/302', { status: 302, headers: { location: target } });
  server.html('cdn.test', '/js', `<!DOCTYPE html><script>location.href = '${target}'</script>`);
  server.route('cdn.test', '/strict', { status: 302, headers: { location: server.url('pop-strict.test', '/hzt/hzpage') } });
  const about = `<button id="about" onclick="const w = window.open(''); setTimeout(() => { w.location.href = '${target}' }, 150)">a</button>`;
  const page = await openerPage(context, server, 'site-a.test', [server.url('cdn.test', '/302'), server.url('cdn.test', '/js'), server.url('cdn.test', '/strict')], about);
  let n = 0;
  for (const id of ['#b0', '#b1', '#about']) {
    await page.click(id);
    n++;
    await expect.poll(() => sw.evaluate(async () => (((await chrome.storage.local.get('tmp.popups'))['tmp.popups'] as unknown[] | undefined) ?? []).length), { message: id }).toBe(n);
  }
  await expectClosed(sw, page, 'pop-ad.test', '||pop-ad.test^$popup');
  // The strict-blocking page stands in for the address it stopped.
  await page.click('#b2');
  await expectClosed(sw, page, 'pop-strict.test', '||pop-strict.test^$popup');
  await expect.poll(() => context.pages().filter((p) => p.url().startsWith('chrome-extension://')).length).toBe(0);
});

test('with the worker asleep', async ({ context, sw, server, extensionId }) => {
  const page = await openerPage(context, server, 'site-a.test', [server.url('pop-ad.test', '/hzt/hzpage')]);
  const monitor = await WorkerMonitor.attach(context, extensionId);
  await monitor.stop();
  await page.click('#b0');
  await expectClosed(sw, page, 'pop-ad.test', '||pop-ad.test^$popup');
  await monitor.detach();
});

test("the user's own popup filters, and their exceptions to a list's", async ({ context, sw, server }) => {
  const s = await applyUserFilters(sw, '||mine.test^$popup\n@@||pop-ad.test^$popup,domain=site-a.test\n');
  expect(s.ok).toBe(true);
  const status = await sw.evaluate(async () => (await chrome.storage.local.get('userFilters.status'))['userFilters.status'] as { counts: { dropped: number }; problems: unknown[] });
  expect(status).toMatchObject({ counts: { dropped: 0 }, problems: [] });
  const page = await openerPage(context, server, 'site-a.test', [server.url('mine.test', '/hzt/hzpage'), server.url('pop-ad.test', '/hzt/hzpage')]);
  await page.click('#b0');
  expect(await expectClosed(sw, page, 'mine.test', '||mine.test^$popup')).toMatchObject({ source: 'user' });
  await page.click('#b1');
  await expectOpen(sw, 'pop-ad.test');
});
