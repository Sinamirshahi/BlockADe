// Filter patterns checked in JavaScript, for the filters that the worker and
// the extension's own pages apply: popups (DESIGN.md section 22) and tracking
// links (section 23).

/** Longest address a pattern is tried on. */
export const MAX_URL = 8_192;

/** `host` is `d` or one of its subdomains. */
export const under = (host: string, d: string): boolean => host === d || (host.length > d.length && host.endsWith(d) && host[host.length - d.length - 1] === '.');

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
