// Tracking links (DESIGN.md section 23): straight to the destination.
import { expect, test, WorkerMonitor, type BrowserContext, type Page } from '../support/fixtures.ts';
import type { TestServer } from '../support/server.ts';
import { applyUserFilters } from '../m4/support.ts';
import { closedPopups, tabsOn } from '../popups/support.ts';

const page = '/hzt/hzpage';
const out = (server: TestServer, dest: string, host = 'go.test'): string => server.url(host, `/out?url=${encodeURIComponent(dest)}`);

/** A page on site-a.test with these links (ids l0, l1, …). */
async function links(context: BrowserContext, server: TestServer, urls: string[], attrs = ''): Promise<Page> {
  const p = await context.newPage();
  await p.goto(server.html('site-a.test', '/links', `<!DOCTYPE html>${urls.map((u, i) => `<a id="l${i}" href="${u}" ${attrs}>${i}</a><br>`).join('')}`));
  return p;
}

test('a link goes straight to its destination, as an ordinary request from another site', async ({ context, server }) => {
  const dest = server.url('site-b.test', `${page}?a=1`);
  server.route('site-b.test', '/login', { body: 'in', headers: { 'set-cookie': 's=1; SameSite=Strict' } });
  const safe = Buffer.from(dest).toString('base64').replaceAll('+', '-').replaceAll('/', '_');
  const p = await links(context, server, [out(server, dest), server.url('go.test', `/b64/${safe}`), server.url('whole-go.test', `/any?to=${encodeURIComponent(dest)}`)]);
  await p.goto(server.url('site-b.test', '/login'));
  await p.goto(server.url('site-a.test', '/links'));
  for (const id of ['#l0', '#l1', '#l2']) {
    server.hits.length = 0;
    await p.click(id);
    await expect(p).toHaveURL(dest);
    expect(server.hits.map((h) => h.host), id).not.toContain('go.test');
    expect(server.hits.map((h) => h.host), id).not.toContain('whole-go.test');
    // Not a request by the extension: that would carry the SameSite=Strict cookie.
    expect(server.hitsFor('site-b.test', page).map((h) => [h.headers.cookie, h.headers.referer])).toEqual([[undefined, undefined]]);
    await p.goBack();
    await expect(p).toHaveURL(server.url('site-a.test', '/links'));
  }
  // Typed, or opened from another program.
  await p.goto(out(server, dest)).catch(() => undefined);
  await expect(p).toHaveURL(dest);
});

test('a link in a new tab, with the worker asleep; the popup filters see its destination', async ({ context, sw, server, extensionId }) => {
  const p = await links(context, server, [out(server, server.url('site-b.test', page))], 'target="_blank"');
  const monitor = await WorkerMonitor.attach(context, extensionId);
  await monitor.stop();
  const [tab] = await Promise.all([context.waitForEvent('page'), p.click('#l0')]);
  await expect(tab).toHaveURL(server.url('site-b.test', page));
  await monitor.detach();
  const opener = await context.newPage();
  await opener.goto(server.html('site-a.test', '/opens', `<!DOCTYPE html><button onclick="window.open('${out(server, server.url('pop-ad.test', page))}')">x</button>`));
  await opener.click('button');
  await expect.poll(async () => (await closedPopups(sw)).map((c) => c.text)).toEqual(['||pop-ad.test^$popup']);
  expect(await tabsOn(sw, 'pop-ad.test')).toBe(0);
  expect(server.hitsFor('go.test')).toEqual([]);
});

test('a link that cannot be read opens as it is, in that tab only', async ({ context, sw, server }) => {
  server.html('go.test', '/late', '<!DOCTYPE html><title>the service itself</title>');
  const dest = server.url('site-b.test', page);
  const p = await links(context, server, [server.url('go.test', '/late?x=1'), out(server, dest)]);
  await p.click('#l0');
  await expect(p).toHaveTitle('the service itself');
  expect(server.hitsFor('go.test', '/late').length).toBe(1);
  const pass = () => sw.evaluate(async () => ((await chrome.storage.local.get('tmp.urlskip.pass'))['tmp.urlskip.pass'] as { host: string }[]).map((x) => x.host));
  expect(await pass()).toEqual(['go.test']);
  const other = await links(context, server, [out(server, dest)]);
  await other.click('#l0');
  await expect(other).toHaveURL(dest);
  expect(server.hitsFor('go.test', '/out')).toEqual([]);
  // It ends with the tab.
  await p.close();
  await expect.poll(pass).toEqual([]);
  await expect.poll(() => sw.evaluate(async () => (await chrome.declarativeNetRequest.getSessionRules()).length)).toBe(0);
});

test('a blocked service shows the warning page, which can go straight on', async ({ context, server }) => {
  const dest = server.url('site-b.test', page);
  const p = await links(context, server, [out(server, dest, 'strict-go.test')]);
  await p.click('#l0');
  await expect(p).toHaveURL(/ui\/strict\/index\.html/);
  await expect(p.getByTestId('strict-leads')).toContainText(dest);
  await p.getByTestId('strict-skip').click();
  await expect(p).toHaveURL(dest);
  expect(server.hitsFor('strict-go.test')).toEqual([]);
});

test('exceptions, trusted sites, own filters and the switch', async ({ context, sw, server, extensionId }) => {
  const dest = server.url('site-b.test', page);
  for (const [h, path] of [['ok.go.test', '/out'], ['go.test', '/out'], ['mine-go.test', '/r']] as const) server.html(h, path, `<!DOCTYPE html><title>${h}</title>`);
  const p = await links(context, server, [out(server, dest, 'ok.go.test'), out(server, dest), server.url('mine-go.test', `/r?t=${encodeURIComponent(dest)}`)]);
  const follow = async (id: string) => {
    await p.goto(server.url('site-a.test', '/links'));
    await p.click(id);
    await expect(p).not.toHaveURL(/\/links$|chrome-extension:/);
    return new URL(p.url()).hostname;
  };
  expect(await follow('#l0')).toBe('ok.go.test');
  expect(await follow('#l2')).toBe('mine-go.test');
  const s = await applyUserFilters(sw, '||mine-go.test^*/r?t=$urlskip=?t\n');
  expect(s.ok).toBe(true);
  expect(await follow('#l2')).toBe('site-b.test');
  // A trusted site is left alone, also when it is the service.
  await sw.evaluate(() => chrome.storage.local.set({ sites: { 'go.test': { network: false } } }));
  await expect.poll(() => follow('#l1')).toBe('go.test');
  await sw.evaluate(() => chrome.storage.local.set({ sites: {} }));
  await expect.poll(() => follow('#l1')).toBe('site-b.test');

  const ui = await context.newPage();
  await ui.goto(`chrome-extension://${extensionId}/ui/dashboard/index.html#privacy`);
  await expect(ui.getByTestId('urlskip')).toBeChecked();
  await expect(ui.getByTestId('urlskip-private')).toHaveCount(0);
  await ui.getByTestId('urlskip').uncheck();
  await expect.poll(() => follow('#l1')).toBe('go.test');
  await ui.getByTestId('urlskip').check();
  await expect.poll(() => follow('#l1')).toBe('site-b.test');
});

test('other sites cannot use the pages', async ({ context, sw, server, extensionId }) => {
  const skip = `chrome-extension://${extensionId}/ui/skip/index.html#`;
  const go = `chrome-extension://${extensionId}/ui/skip/go.html#`;
  const p = await context.newPage();
  await p.goto(server.html('site-a.test', '/evil', `<!DOCTYPE html><iframe src="${skip}${out(server, server.url('site-b.test', page))}"></iframe><a id="go" href="${go}${server.url('site-b.test', page)}">go</a><a id="js" href="${skip}javascript:alert(1)">js</a>`));
  await p.waitForTimeout(500);
  // In a frame nothing happens, and nothing is recorded.
  expect(server.hitsFor('site-b.test')).toEqual([]);
  expect(await sw.evaluate(async () => Object.keys(await chrome.storage.local.get('tmp.urlskip.pass')).length)).toBe(0);
  // The page that goes on is for the extension's own pages only.
  await p.click('#go');
  await p.waitForTimeout(500);
  expect(server.hitsFor('site-b.test')).toEqual([]);
  await p.goto(server.url('site-a.test', '/evil'));
  await p.click('#js');
  await p.waitForTimeout(300);
  await expect(p).toHaveURL(`${skip}javascript:alert(1)`);
});
