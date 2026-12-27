// How fast a listed popup is closed (DESIGN.md section 22). Nothing holds the
// new tab's request back while the worker decides, so the time counts. In the
// `timing` project: with other browsers busy beside it, it measures them.
// `scripts/m9/popup-timing.mjs` measures more, with the worker asleep too.

import { expect, test, waitForReconcile, waitForRulesets } from '../support/fixtures.ts';
import { closedPopups, openerPage } from './support.ts';

test('a listed popup is closed within a quarter of a second', async ({ context, sw, server }) => {
  await waitForRulesets(sw);
  await waitForReconcile(sw);
  const page = await openerPage(context, server, 'site-a.test', [server.url('pop-ad.test', '/hzt/hzpage')]);
  await page.evaluate(() => addEventListener('click', () => ((window as unknown as { t: number }).t = Date.now()), true));
  const times: number[] = [];
  for (let n = 1; n <= 10; n++) {
    await page.click('#b0');
    await expect.poll(async () => (await closedPopups(sw)).length).toBe(n);
    times.push((await closedPopups(sw)).at(-1)!.at - (await page.evaluate(() => (window as unknown as { t: number }).t)));
  }
  console.log(`[popups] click to closed, ms: ${times}; requests that got out: ${server.hitsFor('pop-ad.test').length} of ${times.length}`);
  expect(times.sort((a, b) => a - b)[5]).toBeLessThan(250);
});
