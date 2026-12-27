// Helpers for the popup specs (DESIGN.md section 22).
import { expect, type BrowserContext, type Page, type Worker } from '../support/fixtures.ts';
import type { TestServer } from '../support/server.ts';
import type { ClosedPopup } from '../../../src/shared/popup.ts';

/** A page whose buttons open `targets` with window.open (ids b0, b1, …). `extra` is added to the body. */
export async function openerPage(context: BrowserContext, server: TestServer, host: string, targets: string[], extra = ''): Promise<Page> {
  const buttons = targets.map((u, i) => `<button id="b${i}" onclick="window.open('${u}')">${i}</button>`).join('');
  const page = await context.newPage();
  await page.goto(server.html(host, '/opener', `<!DOCTYPE html>${buttons}${extra}`));
  return page;
}

export const closedPopups = (sw: Worker): Promise<ClosedPopup[]> => sw.evaluate(async () => ((await chrome.storage.local.get('tmp.popups'))['tmp.popups'] as ClosedPopup[] | undefined) ?? []);
/** Loaded or loading tabs on a host (match patterns ignore the port). */
export const tabsOn = (sw: Worker, host: string): Promise<number> => sw.evaluate(async (h) => (await chrome.tabs.query({ url: `*://${h}/*` })).length, host);

/** The tab was closed for this filter, and the page that opened it is still there. */
export async function expectClosed(sw: Worker, opener: Page, host: string, text: string): Promise<ClosedPopup> {
  await expect.poll(async () => (await closedPopups(sw)).map((p) => `${new URL(p.url).hostname} ${p.text}`)).toContain(`${host} ${text}`);
  await expect.poll(() => tabsOn(sw, host)).toBe(0);
  expect(opener.isClosed()).toBe(false);
  return (await closedPopups(sw)).find((p) => new URL(p.url).hostname === host)!;
}

/** The tab loads and is still there after the time a check takes. */
export async function expectOpen(sw: Worker, host: string): Promise<void> {
  await expect.poll(() => sw.evaluate(async (h) => (await chrome.tabs.query({ url: `*://${h}/*`, status: 'complete' })).length, host)).toBe(1);
  await new Promise((r) => setTimeout(r, 700));
  expect(await tabsOn(sw, host)).toBe(1);
  expect((await closedPopups(sw)).map((p) => new URL(p.url).hostname)).not.toContain(host);
}
