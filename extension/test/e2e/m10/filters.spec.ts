// Filters that used to be dropped (DESIGN.md section 5): `redirect-rule`, and
// entities (`example.*`) in network filters.
import { expect, test } from '../support/fixtures.ts';

test('redirect-rule replaces what is blocked, and its exception blocks', async ({ context, server }) => {
  const body = `<!DOCTYPE html><script>window.got = []</script>
    <script src="${server.url('rr.test', '/hzt/hzasset.js')}" onload="got.push('loaded')" onerror="got.push('blocked')"></script>
    <img src="${server.url('rr.test', '/hzt/hzasset.gif')}" onload="got.push('image loaded')" onerror="got.push('image blocked')">`;
  for (const [host, script] of [['site-a.test', 'loaded'], ['site-b.test', 'blocked']] as const) {
    const p = await context.newPage();
    await p.goto(server.html(host, '/rr', body));
    await expect.poll(() => p.evaluate(() => [...(window as unknown as { got: string[] }).got].sort())).toEqual(['image blocked', script].sort());
    // Replaced or blocked: the script itself never ran.
    expect(await p.evaluate(() => '__ran_script' in window)).toBe(false);
  }
  expect(server.hitsFor('rr.test')).toEqual([]);
});

test('an entity stands for the name under every common suffix', async ({ sw }) => {
  const blocked = await sw.evaluate(async () => {
    const out: Record<string, boolean> = {};
    for (const initiator of ['https://ent-site.com', 'https://www.ent-site.co.uk', 'https://ent-site.de', 'https://not-ent-site.com', 'https://ent-site.example.com']) {
      const r = await chrome.declarativeNetRequest.testMatchOutcome({ url: 'https://ent-ad.test/x.gif', initiator, type: 'image' as chrome.declarativeNetRequest.ResourceType });
      out[new URL(initiator).hostname] = r.matchedRules.length > 0;
    }
    return out;
  });
  expect(blocked).toEqual({ 'ent-site.com': true, 'www.ent-site.co.uk': true, 'ent-site.de': true, 'not-ent-site.com': false, 'ent-site.example.com': false });
});
