// Tracking links (DESIGN.md section 23): the steps, and the browser conditions.
import { describe, expect, it } from 'vitest';
import { skipConditions, skipTarget, takeSteps, type UrlSkipRule } from '../../src/shared/urlskip.ts';

const rule = (r: Partial<UrlSkipRule>): UrlSkipRule => ({ text: '', src: 't:1', ...r });
const b64 = (s: string) => Buffer.from(s).toString('base64');

describe('takeSteps (uBlock Origin’s steps)', () => {
  const dest = 'https://dest.example/a?b=1';
  const enc = encodeURIComponent(dest);
  const cases: [string, string[], string, string | undefined][] = [
    ['a parameter', ['?url'], `https://go.example/?x=1&url=${enc}`, dest],
    ['a parameter, by its exact name', ['?URL'], `https://go.example/?url=${enc}`, undefined],
    ['the name of the first parameter', ['&1', '-base64'], `https://go.example/?${b64('https://dest.example/abc')}`, 'https://dest.example/abc'],
    ['base64', ['?u', '-base64'], `https://go.example/?u=${encodeURIComponent(b64(dest))}`, dest],
    ['base64 of a UTF-8 address', ['?u', '-base64'], `https://go.example/?u=${encodeURIComponent(b64('https://dest.example/ä'))}`, 'https://dest.example/%C3%A4'],
    ['URL-safe base64', ['/\\/r\\/([^/]+)/', '-safebase64'], `https://go.example/r/${b64('https://dest.example/?q=>>>').replaceAll('+', '-').replaceAll('/', '_')}`, 'https://dest.example/?q=%3E%3E%3E'],
    ['a regular expression and decoding', ['/\\/CL0\\/(http.*?)\\/\\d/', '-uricomponent'], `https://go.example/CL0/${enc}/1/abc`, dest],
    ['an address without its scheme', ['?u', '+https'], 'https://go.example/?u=dest.example/x', 'https://dest.example/x'],
    ['http becomes https', ['?u', '+https'], 'https://go.example/?u=http://dest.example/x', 'https://dest.example/x'],
    ['the fragment', ['#'], `https://go.example/#${dest}`, dest],
    ['a space in the address', ['?u'], 'https://go.example/?u=https://dest.example/a+b', 'https://dest.example/a%20b'],
    ['no such parameter', ['?url'], 'https://go.example/?x=1', undefined],
    ['not base64', ['?u', '-base64'], 'https://go.example/?u=%%%', undefined],
    ['a script instead of an address', ['?url'], 'https://go.example/?url=javascript:alert(1)', undefined],
    ['a file', ['?url'], 'https://go.example/?url=file:///etc/passwd', undefined],
    ['an extension page', ['?url'], 'https://go.example/?url=chrome-extension://abc/x.html', undefined],
    ['a relative address', ['?q'], 'https://go.example/url?q=/search', undefined],
    ['the link itself', ['?url'], 'https://go.example/?url=https%3A%2F%2Fgo.example%2F%3Furl%3D', 'https://go.example/?url='],
  ];
  for (const [name, steps, url, want] of cases) it(name, () => expect(takeSteps(steps, url)).toBe(want));
});

describe('skipTarget', () => {
  const rules = [
    rule({ urlFilter: '||go.example/out?', steps: ['?a'] }),
    rule({ urlFilter: '||go.example/out?', steps: ['?b'] }),
    rule({ to: ['whole.example'], notTo: ['not.whole.example'], steps: ['?to'] }),
    rule({ regex: '^https:\\/\\/re\\.example\\/[0-9]+', matchCase: true, steps: ['?u'] }),
    rule({ allow: true, to: ['ok.go.example'] }),
  ];
  it('uses the first filter that can read the link', () => {
    expect(skipTarget(rules, 'https://go.example/out?b=https://d.example/')).toBe('https://d.example/');
    expect(skipTarget(rules, 'https://x.whole.example/?to=https://d.example/')).toBe('https://d.example/');
    expect(skipTarget(rules, 'https://re.example/12?u=https://d.example/')).toBe('https://d.example/');
  });
  it('honours conditions and exceptions', () => {
    expect(skipTarget(rules, 'https://go.example/in?a=https://d.example/')).toBeUndefined();
    expect(skipTarget(rules, 'https://not.whole.example/?to=https://d.example/')).toBeUndefined();
    expect(skipTarget(rules, 'https://ok.go.example/out?a=https://d.example/')).toBeUndefined();
    expect(skipTarget(rules, 'ftp://go.example/out?a=https://d.example/')).toBeUndefined();
  });
});

describe('skipConditions', () => {
  const rules = [
    rule({ urlFilter: '||a.example/x?', steps: ['?u'] }),
    rule({ urlFilter: '||b.example/*^url=http', steps: ['?u'] }),
    rule({ urlFilter: '/redir?u=http', steps: ['?u'] }),
    rule({ urlFilter: '/t/*^url=', to: ['c.example', 'd.example'], steps: ['?u'] }),
    rule({ regex: '^https:\\/\\/e\\.example\\/', matchCase: true, steps: ['?u'] }),
    rule({ to: ['g.example'], steps: ['?u'] }),
    rule({ to: ['f.example'], steps: ['?u'] }),
    rule({ allow: true, to: ['ok.a.example'] }),
  ];
  const matching = (conditions: Awaited<ReturnType<typeof skipConditions>>['conditions'], url: string) =>
    conditions.some((c) => {
      const host = new URL(url).hostname;
      const m = new RegExp(c.regexFilter!, c.isUrlFilterCaseSensitive ? '' : 'i').exec(url);
      // The whole address is handed over.
      return m?.[0] === url && (c.requestDomains?.some((d) => host === d || host.endsWith(`.${d}`)) ?? true) && !c.excludedRequestDomains?.some((d) => host === d);
    });
  const urls: [string, boolean][] = [
    ['https://a.example/x?u=1#frag', true],
    ['https://www.a.example/x?u=1', true],
    ['https://nota.example/x?u=1', false],
    ['https://ok.a.example/x?u=1', false],
    ['https://b.example/any/where?a=1&url=http', true],
    ['https://any.example/redir?u=http://x', true],
    ['https://c.example/t/1?url=', true],
    ['https://e.example/t/1?url=', true],
    ['https://E2.example/t/1?url=', false],
    ['https://sub.f.example/', true],
    ['https://h.example/x?u=1', false],
  ];
  it('stand for exactly the filters’ addresses, joined where the browser accepts it', async () => {
    // Accepts everything; and refuses every regex that joins two filters.
    let last = '';
    const alone = async (re: string) => {
      if (last && re.startsWith(last)) return false;
      last = re.slice(0, -').*$'.length);
      return true;
    };
    for (const [fits, n] of [[async () => true, 5], [alone, 6]] as const) {
      const r = await skipConditions(rules, fits, 100);
      expect(r).toMatchObject({ left: 0, conditions: { length: n } });
      for (const [u, want] of urls) expect(matching(r.conditions, u), `${n} ${u}`).toBe(want);
    }
  });
  it('counts what the browser refuses and what does not fit', async () => {
    expect((await skipConditions(rules, async (re) => !re.includes('redir'), 100)).left).toBe(1);
    const few = await skipConditions(rules, async () => true, 2);
    expect(few.conditions.length).toBe(2);
    // Two whole hosts and two joined filters are in; three filters are not.
    expect(few.left).toBe(3);
  });
});
