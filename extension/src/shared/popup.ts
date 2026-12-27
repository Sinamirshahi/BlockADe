// Popup filters (`$popup`, DESIGN.md section 22): the rules the compiler makes
// of them (crates/blockade-filters/src/popup.rs) and the check of one opened
// tab. Pure functions, unit-tested; the worker (sw/popups.ts) calls them when
// a page opens a tab.

import { getDomain } from 'tldts';

export interface PopupRule {
  /** The steps of section 6: 10 block, 20 exception, 30 important; user filters +100. */
  priority: number;
  allow?: true;
  /** The address the tab opens: on these hosts or their subdomains, and not on those. */
  to?: string[];
  notTo?: string[];
  /** In declarativeNetRequest's urlFilter syntax. */
  urlFilter?: string;
  /** A JavaScript regular expression, as in uBlock Origin. */
  regex?: string;
  matchCase?: true;
  /** `domain=`: the document that opened the tab. */
  from?: string[];
  notFrom?: string[];
  /** true: only when another site opens it (`3p`); false: only the same site. */
  thirdParty?: boolean;
  /** The filter and its place ("list:line"). */
  text: string;
  src: string;
}

/** Longest address a pattern is tried on. */
const MAX_URL = 8_192;

const under = (host: string, d: string): boolean => host === d || (host.length > d.length && host.endsWith(d) && host[host.length - d.length - 1] === '.');
const site = (host: string): string => getDomain(host, { allowPrivateDomains: true }) ?? host;

/** The hostname of an http(s) address, else ''. */
export function webHost(url: string | undefined): string {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : '';
  } catch {
    return '';
  }
}

/** A urlFilter (`||host/path^*`, `|https://…`) as a regular expression. */
export function urlFilterRegex(filter: string, matchCase = false): RegExp {
  let body = filter;
  let head = '';
  let tail = '';
  if (body.startsWith('||')) {
    head = '^[a-z][a-z0-9+.-]*://(?:[^/?#]*[.@])?';
    body = body.slice(2);
  } else if (body.startsWith('|')) {
    head = '^';
    body = body.slice(1);
  }
  if (body.endsWith('|')) {
    tail = '$';
    body = body.slice(0, -1);
  }
  const source = body
    .replace(/[.+?${}()|[\]\\/]/g, '\\$&')
    .replace(/\^/g, '(?:[^A-Za-z0-9_.%-]|$)')
    .replace(/\*+/g, '.*');
  return new RegExp(head + source + tail, matchCase ? '' : 'i');
}

export function popupMatches(r: PopupRule, url: string, from: string): boolean {
  const host = webHost(url);
  // Conditions on hostnames first: they decide almost every rule, cheaply.
  if (r.to && !r.to.some((d) => under(host, d))) return false;
  if (r.notTo?.some((d) => under(host, d))) return false;
  if (r.from && !r.from.some((d) => under(from, d))) return false;
  if (r.notFrom?.some((d) => under(from, d))) return false;
  if (r.thirdParty !== undefined) {
    // An address without a host (about:blank, data:) is neither: its next document is checked again.
    if (!host || !from || (site(host) !== site(from)) !== r.thirdParty) return false;
  }
  try {
    if (r.urlFilter !== undefined) return urlFilterRegex(r.urlFilter, r.matchCase).test(url.slice(0, MAX_URL));
    if (r.regex !== undefined) return new RegExp(r.regex, r.matchCase ? '' : 'i').test(url.slice(0, MAX_URL));
  } catch {
    return false;
  }
  return true;
}

/**
 * The rule that decides about a tab that a document on `from` opens at `url`:
 * the highest priority, and an exception before a block of the same priority,
 * as for network rules. Undefined if no rule matches.
 */
export function popupVerdict<T extends PopupRule>(rules: Iterable<T>, url: string, from: string): T | undefined {
  let best: T | undefined;
  for (const r of rules) {
    if (best && (r.priority < best.priority || (r.priority === best.priority && (best.allow || !r.allow)))) continue;
    if (popupMatches(r, url, from)) best = r;
  }
  return best;
}

/** True if the tab opens the link the user clicked: the same address, the scheme aside (as in uBO). */
export function sameLink(url: string, link: string | undefined): boolean {
  if (!link) return false;
  const rest = (u: string) => u.replace(/^[a-z][a-z0-9+.-]*:/i, '');
  return rest(url) === rest(link);
}

/** A tab that was closed, for the toolbar popup. Kept for the browser session under `tmp.popups`. */
export interface ClosedPopup {
  at: number;
  /** The tab that opened it, the site it shows, and the document in it that opened the tab. */
  opener: number;
  top: string;
  from: string;
  url: string;
  /** The filter, and where it is from: a ruleset id, `user` or `sub-<slot>`. */
  text: string;
  source: string;
}

export const CLOSED_KEY = 'tmp.popups';
export const CLOSED_MAX = 50;

/** The user filter that lets such a tab open: this address's host, from this opener only. */
export function popupException(p: Pick<ClosedPopup, 'url' | 'from'>): string | undefined {
  const host = webHost(p.url);
  return host && p.from ? `@@||${host}^$popup,domain=${p.from}` : undefined;
}
