// Helpers for the M4 specs (the user's own filters).

import { createHash } from 'node:crypto';
import { expect, waitForReconcile, type BrowserContext, type Page, type Worker } from '../support/fixtures.ts';

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * Stores the user's filters as the UI would and waits until the reconciler
 * has compiled and applied exactly this text. Returns the reconciler status.
 */
export async function applyUserFilters(sw: Worker, text: string): Promise<{ ok: boolean; error?: string }> {
  await sw.evaluate((t) => chrome.storage.local.set({ userFilters: { text: t, updatedAt: Date.now() } }), text);
  return userFiltersApplied(sw);
}

/**
 * Waits until the user's filters as they are stored now (saved by a page tool, say) are compiled and
 * applied. "A reconcile in the last seconds" is not enough: that one may be from before they were saved.
 */
export async function userFiltersApplied(sw: Worker): Promise<{ ok: boolean; error?: string }> {
  const { text, updatedAt } = await sw.evaluate(async () => (await chrome.storage.local.get('userFilters'))['userFilters'] as { text: string; updatedAt: number });
  const want = sha256(text);
  const status = () => sw.evaluate(async () => (await chrome.storage.local.get('userFilters.status'))['userFilters.status'] as { textHash?: string; at: number } | undefined);
  await expect.poll(async () => (await status())?.textHash, { timeout: 20_000 }).toBe(want);
  // The status is written while the reconciler works; its own mark follows when the rules are in place.
  return waitForReconcile(sw, Math.max(updatedAt, (await status())!.at) - 1, 20_000);
}

/** The user's dynamic rules (ids 100,000 to 199,999). */
export function userRules(sw: Worker): Promise<chrome.declarativeNetRequest.Rule[]> {
  return sw.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter((r) => r.id >= 100_000 && r.id <= 199_999));
}

export interface Status {
  ok: boolean;
  error?: string;
  counts: Record<string, number>;
  problems: { n: number; state: string; reason: string }[];
  scopes: Record<string, number[]>;
}

export function userStatus(sw: Worker): Promise<Status> {
  return sw.evaluate(async () => (await chrome.storage.local.get('userFilters.status'))['userFilters.status'] as Status);
}

/** Runs `fn` in the isolated world of the tab's top frame, as a content script. */
export async function inContentScript<T>(sw: Worker, tabId: number, fn: () => T | Promise<T>): Promise<T> {
  return sw.evaluate(
    async ({ tabId, src }) => {
      const func = new Function(`return (${src})`)() as () => unknown;
      const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func });
      return r!.result;
    },
    { tabId, src: fn.toString() },
  ) as Promise<T>;
}

export const display = (page: Page, id: string): Promise<string> =>
  page.evaluate((i) => {
    const e = document.getElementById(i);
    return !e ? 'removed' : getComputedStyle(e).display === 'none' ? 'hidden' : 'visible';
  }, id);

/** The popup page for a tab (the popup reads ?tabId=N, as the tests of M2 do). */
export async function popupFor(context: BrowserContext, extensionId: string, tabId: number): Promise<Page> {
  const p = await context.newPage();
  await p.goto(`chrome-extension://${extensionId}/ui/popup/index.html?tabId=${tabId}`);
  return p;
}
