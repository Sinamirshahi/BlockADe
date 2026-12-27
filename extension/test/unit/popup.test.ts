// The check of an opened tab against popup filters (DESIGN.md section 22).
import { describe, expect, it } from 'vitest';
import { popupException, popupMatches, popupVerdict, sameLink, type PopupRule } from '../../src/shared/popup.ts';
import { urlFilterRegex, webHost } from '../../src/shared/urlPattern.ts';

const rule = (r: Partial<PopupRule>): PopupRule => ({ priority: 10, text: '', src: 't:1', ...r });

describe('urlFilterRegex (declarativeNetRequest syntax)', () => {
  const cases: [string, string, boolean][] = [
    ['||ads.example/go/', 'https://ads.example/go/1', true],
    ['||ads.example/go/', 'https://x.ads.example/go/1', true],
    ['||ads.example/go/', 'https://badads.example/go/1', false],
    ['||ads.example/go/', 'https://site.example/?u=https://ads.example/go/1', false],
    ['||ads.example/go/', 'https://site.example/x.ads.example/go/', false],
    ['||ads.example^', 'http://ads.example:8080/', true],
    ['||ads.example^', 'https://ads.example.org/', false],
    ['|https://ads.', 'https://ads.example/', true],
    ['|https://ads.', 'https://x.example/https://ads.', false],
    ['/pop.php|', 'https://x.example/pop.php', true],
    ['/pop.php|', 'https://x.example/pop.php?a', false],
    ['/go^', 'https://x.example/go', true],
    ['/go^', 'https://x.example/go-on', false],
    ['.cfd/?aD*Z1c2', 'https://x.cfd/?aDxxxZ1c2', true],
    ['/POP/', 'https://x.example/pop/', true],
    // Characters that mean something in a regular expression are literal here.
    ['/a+b(c)[d]{e}$f', 'https://x.example/a+b(c)[d]{e}$f', true],
    ['/a.b', 'https://x.example/axb', false],
  ];
  for (const [filter, url, want] of cases) it(`${filter} ${want ? 'matches' : 'does not match'} ${url}`, () => expect(urlFilterRegex(filter).test(url)).toBe(want));
  it('honours match-case', () => expect(urlFilterRegex('/POP/', true).test('https://x.example/pop/')).toBe(false));
});

describe('popupMatches', () => {
  const at = (r: Partial<PopupRule>, url: string, from = 'site.example') => popupMatches(rule(r), url, from);
  it('checks the hosts of the target and of the opener', () => {
    expect(at({ to: ['ads.example'] }, 'https://x.ads.example/')).toBe(true);
    expect(at({ to: ['ads.example'] }, 'https://badads.example/')).toBe(false);
    expect(at({ to: ['ads.example'], notTo: ['ok.ads.example'] }, 'https://ok.ads.example/')).toBe(false);
    expect(at({ from: ['site.example'] }, 'https://any.example/', 'www.site.example')).toBe(true);
    expect(at({ from: ['site.example'], notFrom: ['www.site.example'] }, 'https://any.example/', 'www.site.example')).toBe(false);
    expect(at({ from: ['other.example'] }, 'https://any.example/')).toBe(false);
  });
  it('compares sites, not hosts, for 3p and 1p', () => {
    expect(at({ to: ['a.co.uk'], thirdParty: true }, 'https://x.a.co.uk/', 'y.a.co.uk')).toBe(false);
    expect(at({ to: ['a.co.uk'], thirdParty: true }, 'https://x.a.co.uk/', 'b.co.uk')).toBe(true);
    expect(at({ to: ['a.co.uk'], thirdParty: false }, 'https://x.a.co.uk/', 'y.a.co.uk')).toBe(true);
  });
  it('does not guess the party of an address without a host', () => {
    expect(at({ from: ['site.example'], thirdParty: true }, 'about:blank')).toBe(false);
    expect(at({ from: ['site.example'], thirdParty: false }, 'about:blank')).toBe(false);
    expect(at({ from: ['site.example'] }, 'about:blank')).toBe(true);
  });
  it('runs JavaScript regular expressions, and survives a broken one', () => {
    expect(at({ regex: '^https:\\/\\/[a-z]{4}\\.example\\/(?=x)' }, 'https://abcd.example/x1')).toBe(true);
    expect(at({ regex: 'POP', matchCase: true }, 'https://a.example/pop')).toBe(false);
    expect(at({ regex: '(' }, 'https://a.example/(')).toBe(false);
  });
});

describe('popupVerdict', () => {
  const block = rule({ to: ['ads.example'], text: 'block' });
  const allow = rule({ to: ['ads.example'], text: 'allow', priority: 20, allow: true });
  const important = rule({ to: ['ads.example'], text: 'important', priority: 30 });
  const mine = rule({ to: ['ads.example'], text: 'mine', priority: 120, allow: true });
  const verdict = (...rs: PopupRule[]) => popupVerdict(rs, 'https://ads.example/', 'site.example')?.text;
  it('takes the highest priority, whatever the order', () => {
    expect(verdict()).toBeUndefined();
    expect(verdict(block)).toBe('block');
    expect(verdict(block, allow)).toBe('allow');
    expect(verdict(allow, block)).toBe('allow');
    expect(verdict(allow, important, block)).toBe('important');
    expect(verdict(important, mine)).toBe('mine');
  });
  it('lets an exception win at equal priority', () => {
    const a = { ...allow, priority: 10 };
    expect(verdict(block, a)).toBe('allow');
    expect(verdict(a, block)).toBe('allow');
  });
});

describe('links and exceptions', () => {
  it('sameLink ignores only the scheme', () => {
    expect(sameLink('https://a.example/x', 'http://a.example/x')).toBe(true);
    expect(sameLink('https://a.example/x?1', 'https://a.example/x')).toBe(false);
    expect(sameLink('https://a.example/', undefined)).toBe(false);
  });
  it('popupException names the host and the opener', () => {
    expect(popupException({ url: 'https://ads.example/x?y', from: 'site.example' })).toBe('@@||ads.example^$popup,domain=site.example');
    expect(popupException({ url: 'about:blank', from: 'site.example' })).toBeUndefined();
  });
  it('webHost knows web pages only', () => {
    expect([webHost('https://a.example:8/x'), webHost('chrome://newtab/'), webHost('about:blank'), webHost(undefined)]).toEqual(['a.example', '', '', '']);
  });
});
