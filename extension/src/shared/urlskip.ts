// Tracking links (`$urlskip`, DESIGN.md section 23): the rules the compiler
// makes of these filters (crates/blockade-filters/src/urlskip.rs), the steps
// that take the destination out of a link, and the conditions that tell the
// browser which navigations to hand over. Pure functions, unit-tested.

import { MAX_URL, under, urlFilterRegex, webHost } from './urlPattern.ts';

export interface UrlSkipRule {
  /** `@@||host^$urlskip`: links on these hosts (`to`) are left alone. */
  allow?: true;
  /** The link's address: on these hosts or their subdomains, and not on those. */
  to?: string[];
  notTo?: string[];
  /** In declarativeNetRequest's urlFilter syntax. */
  urlFilter?: string;
  /** In RE2 syntax. */
  regex?: string;
  matchCase?: true;
  /** uBlock Origin's steps, in order. */
  steps?: string[];
  /** The filter and its place ("list:line"). */
  text: string;
  src: string;
}

/** What the worker keeps in IndexedDB (`listUnits` → `urlskip`) and the extension's pages read. */
export interface UrlSkipRules {
  hash: string;
  /** By source: ruleset ids, `user`, `sub-<slot>`. */
  sets: { id: string; rules: UrlSkipRule[] }[];
  /** The browser rules made of them. */
  dnr: chrome.declarativeNetRequest.Rule[];
  /** Filters without a browser rule: the browser refuses their pattern, or there is no room for more. */
  left: number;
}

export const URLSKIP_UNIT = 'urlskip';

function matches(r: UrlSkipRule, url: string, host: string): boolean {
  if (r.to && !r.to.some((d) => under(host, d))) return false;
  if (r.notTo?.some((d) => under(host, d))) return false;
  try {
    if (r.urlFilter !== undefined) return urlFilterRegex(r.urlFilter, r.matchCase).test(url);
    if (r.regex !== undefined) return new RegExp(r.regex, r.matchCase ? '' : 'i').test(url);
  } catch {
    return false;
  }
  return r.to !== undefined;
}

/** Base64 as text: UTF-8 where it is valid, else one character per byte, as `atob` gives it. */
function fromBase64(s: string): string {
  const bytes = atob(s);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)));
  } catch {
    return bytes;
  }
}

function step(s: string, x: string): string | undefined {
  switch (s) {
    case '#':
      return x.includes('#') ? x.slice(x.indexOf('#') + 1) : undefined;
    case '+https': {
      const rest = x.replace(/^https?:\/\//, '');
      return /^[\w-]+:\/\//.test(rest) ? undefined : `https://${rest}`;
    }
    case '-base64':
      return fromBase64(x);
    case '-safebase64':
      return fromBase64(x.replaceAll('-', '+').replaceAll('_', '/'));
    case '-uricomponent':
      return decodeURIComponent(x);
  }
  // `?name`: the value of a parameter; `&2`: the name of the second one.
  if (s.startsWith('?')) return new URL(x).searchParams.get(s.slice(1))?.replaceAll(' ', '%20');
  if (s.startsWith('&')) return [...new URL(x).searchParams.keys()][Number(s.slice(1)) - 1];
  // `/regex/`: its first group.
  if (s.startsWith('/')) return new RegExp(s.slice(1, -1)).exec(x)?.[1];
  return undefined;
}

/** Takes uBlock Origin's steps from a link to its destination. Undefined unless that is a web address. */
export function takeSteps(steps: readonly string[], url: string): string | undefined {
  try {
    let x: string | undefined = url;
    for (const s of steps) {
      x = step(s, x);
      if (!x) return undefined;
    }
    return webHost(x) && new URL(x).href !== new URL(url).href ? new URL(x).href : undefined;
  } catch {
    // Not an address, not base64, …
    return undefined;
  }
}

/** Where a link leads, by the first rule that can tell, or undefined. */
export function skipTarget(rules: readonly UrlSkipRule[], url: string): string | undefined {
  const host = webHost(url);
  if (!host || url.length > MAX_URL || rules.some((r) => r.allow && r.to?.some((d) => under(host, d)))) return undefined;
  for (const r of rules) {
    const target = !r.allow && r.steps && matches(r, url, host) ? takeSteps(r.steps, url) : undefined;
    if (target) return target;
  }
  return undefined;
}

export type SkipCondition = Pick<chrome.declarativeNetRequest.RuleCondition, 'regexFilter' | 'isUrlFilterCaseSensitive' | 'requestDomains' | 'excludedRequestDomains'>;

/** `||` for a web address as the browser writes it: shorter than urlFilterRegex's own, as a rule's regex has little room. */
const HOST_START = '^https?:\\/\\/(?:[^/]*\\.)?';

/** A urlFilter as part of such a regex, which goes on with `.*$`. */
function skipSource(urlFilter: string): string {
  return urlFilterRegex(urlFilter.replace(/\*+$/, ''))
    .source.replaceAll('(?:[^A-Za-z0-9_.%-]|$)', (s, at: number, all: string) => (at + s.length < all.length ? '[^\\w.%-]' : s));
}

/**
 * The rules as few declarativeNetRequest conditions: a redirect that passes
 * the address on needs a regex, and dynamic rules may have 1,000 of those in
 * all. So filters with the same hosts share one, as alternatives, as long as
 * `fits` (the browser's own check) accepts it, and there are at most `max`.
 * `left` counts the filters that no condition stands for.
 */
export async function skipConditions(rules: readonly UrlSkipRule[], fits: (regex: string, matchCase: boolean) => Promise<boolean>, max: number): Promise<{ conditions: SkipCondition[]; left: number }> {
  const never = [...new Set(rules.flatMap((r) => (r.allow ? (r.to ?? []) : [])))].sort();
  const hosts = new Set<string>();
  const groups = new Map<string, { rule: UrlSkipRule; anchored: boolean; bodies: Set<string> }>();
  for (const r of rules) {
    if (r.allow) continue;
    if (r.urlFilter === undefined && r.regex === undefined && !r.notTo) {
      // Whole hosts: one condition for all of them.
      for (const h of r.to ?? []) hosts.add(h);
      continue;
    }
    const anchored = r.urlFilter?.startsWith('||') === true;
    const body = r.regex ?? (r.urlFilter === undefined ? '' : skipSource(anchored ? r.urlFilter.slice(2) : r.urlFilter));
    const key = JSON.stringify([anchored, r.matchCase === true, r.to ?? [], r.notTo ?? []]);
    const g = groups.get(key) ?? { rule: r, anchored, bodies: new Set() };
    g.bodies.add(body);
    groups.set(key, g);
  }
  const conditions: SkipCondition[] = [];
  let left = 0;
  const add = (regexFilter: string, r: Partial<UrlSkipRule>, filters: number) => {
    if (conditions.length >= max) {
      left += filters;
      return;
    }
    const not = [...new Set([...(r.notTo ?? []), ...never])];
    conditions.push({ regexFilter, ...(r.matchCase ? { isUrlFilterCaseSensitive: true } : {}), ...(r.to ? { requestDomains: r.to } : {}), ...(not.length ? { excludedRequestDomains: not } : {}) });
  };
  if (hosts.size) add('^https?:\\/\\/.*$', { to: [...hosts].sort() }, hosts.size);
  for (const { rule, anchored, bodies } of groups.values()) {
    // The whole address must match: `\0` passes it on.
    const regex = (alternatives: string[]) => `${anchored ? HOST_START : '^.*'}(?:${alternatives.join('|')}).*$`;
    let open: string[] = [];
    for (const b of bodies) {
      if (await fits(regex([...open, b]), rule.matchCase === true)) {
        open.push(b);
        continue;
      }
      if (open.length) add(regex(open), rule, open.length);
      open = [];
      if (await fits(regex([b]), rule.matchCase === true)) open = [b];
      else left++;
    }
    if (open.length) add(regex(open), rule, open.length);
  }
  return { conditions, left };
}
