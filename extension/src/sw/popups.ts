// Popup filters (`$popup`, DESIGN.md section 22). The browser has no
// declarative way to stop a tab, so the worker does it, once per tab that a
// page opens and never per request:
// 1. `webNavigation.onCreatedNavigationTarget` names the opener and the first
//    address, before the request is sent. A match closes the tab. Nothing
//    holds the request back meanwhile, so it usually still goes out.
// 2. A tab that passed is a candidate for 10 seconds, as in uBO: ad servers
//    often forward to the address a filter names. The first document of a new
//    tab says so (`hz:popup`, from cosmetic.js) and is checked the same way.
// The rules in force are one record in IndexedDB, written by the reconciler.

import { buildText } from '../shared/compiler.ts';
import { idbGet, idbPut } from '../shared/idb.ts';
import { getManaged, managedSites } from '../shared/managed.ts';
import { siteEntry } from '../shared/modes.ts';
import { CLOSED_KEY, CLOSED_MAX, popupVerdict, sameLink, webHost, type ClosedPopup, type PopupRule } from '../shared/popup.ts';
import { getSettings, getSites } from '../shared/storage.ts';
import { hashOf } from './desired.ts';
import type { BundledUnit } from './lists/compile.ts';
import type { SubscriptionUnit } from './lists/subscriptions.ts';
import { PAUSED_KEY } from './pause.ts';
import { PROCEED_KEY, type Proceed } from './strict.ts';
import type { UserUnit } from './userfilters.ts';

/** The rules in force, by source: ruleset ids, `user`, `sub-<slot>`. */
interface PopupRules {
  hash: string;
  sets: { id: string; rules: PopupRule[] }[];
}

const UNIT_KEY = 'popup';
const FORMAT = 1;

// Rebuildable cache of that record. The popup is on screen while the worker
// decides, so an awake worker must not read thousands of rules again.
let inForce: Promise<PopupRules | undefined> | undefined;

function rulesInForce(): Promise<PopupRules | undefined> {
  inForce ??= idbGet<PopupRules>('listUnits', UNIT_KEY).catch(() => (inForce = undefined));
  return inForce;
}

async function packagedRules(id: string): Promise<PopupRule[]> {
  const r = await fetch(chrome.runtime.getURL(`rulesets/popup/${id}.json`)).catch(() => undefined);
  return r?.ok ? ((await r.json()) as PopupRule[]) : [];
}

/**
 * For the reconciler: stores the popup rules of the enabled rulesets (an
 * applied update's when there is one), the user's and the subscriptions'.
 * Returns their hash.
 */
export async function applyPopupRules(on: boolean, enabled: string[], bundled: Map<string, BundledUnit>, user: UserUnit, subs: SubscriptionUnit[]): Promise<string> {
  const hash = hashOf([FORMAT, on, await buildText(), on ? [enabled.map((id) => [id, bundled.get(id)?.hash ?? null]), user.hash, subs.map((u) => u.hash)] : null]);
  if ((await rulesInForce())?.hash === hash) return hash;
  const sets: PopupRules['sets'] = [];
  if (on) {
    for (const id of enabled) sets.push({ id, rules: bundled.get(id)?.popup ?? (await packagedRules(id)) });
    sets.push({ id: 'user', rules: user.popup });
    for (const u of subs) sets.push({ id: `sub-${u.slot}`, rules: u.popup });
  }
  const next: PopupRules = { hash, sets: sets.filter((s) => s.rules.length) };
  await idbPut('listUnits', UNIT_KEY, next);
  inForce = Promise.resolve(next);
  return hash;
}

/** A tab that may still turn into a popup. Tab and frame ids only: no addresses are stored. */
interface Candidate {
  opener: number;
  frame: number;
  at: number;
}
const CANDIDATE_MS = 10_000;
const candidateKey = (tabId: number): string => `tmp.popup.${tabId}`;

// Rebuildable: only makes a new tab's first document wait for the event that announced the tab.
const opening = new Map<number, Promise<void>>();

export function onPopupOpened(d: Pick<chrome.webNavigation.WebNavigationSourceCallbackDetails, 'tabId' | 'sourceTabId' | 'sourceFrameId' | 'url'>): void {
  const work = (async () => {
    if (!(await rulesInForce())?.sets.length) return;
    const c: Candidate = { opener: d.sourceTabId, frame: d.sourceFrameId, at: Date.now() };
    if (await closeIfPopup(d.tabId, d.url, c)) return;
    await chrome.storage.local.set({ [candidateKey(d.tabId)]: c });
  })()
    .catch(() => undefined)
    .finally(() => opening.delete(d.tabId));
  opening.set(d.tabId, work);
}

/** The first document of a new tab, or the warning page of strict blocking in its place. */
export async function checkOpenedTab(tabId: number, url: string): Promise<void> {
  await opening.get(tabId);
  const key = candidateKey(tabId);
  const c = (await chrome.storage.local.get(key))[key] as Candidate | undefined;
  if (!c) return;
  if (Date.now() - c.at > CANDIDATE_MS || (await closeIfPopup(tabId, url, c))) await chrome.storage.local.remove(key);
  else await chrome.storage.local.set({ [key]: { ...c, at: Date.now() } });
}

/** A closed tab takes its candidate and its list of closed popups with it. */
export async function forgetPopups(tabId: number): Promise<void> {
  await opening.get(tabId);
  await chrome.storage.local.remove(candidateKey(tabId));
  await editClosed((list) => list.filter((p) => p.opener !== tabId));
}

async function closeIfPopup(tabId: number, url: string, c: Candidate): Promise<boolean> {
  // Independent reads run together: the tab is loading meanwhile.
  const [rules, opener] = await Promise.all([rulesInForce(), openerOf(c)]);
  if (!rules || !opener) return false;
  const { sets } = rules;
  // One verdict per source, then one among those: the same as over all rules at once.
  const rule = popupVerdict(sets.flatMap((s) => popupVerdict(s.rules, url, opener.from) ?? []), url, opener.from);
  if (!rule || rule.allow) return false;
  if ((await Promise.all([exempt(tabId, url, c, opener.top), userOpened(c.opener, url)])).includes(true)) return false;
  try {
    await chrome.tabs.remove(tabId);
  } catch {
    return true; // Already gone.
  }
  // Private windows leave no trace on disk.
  if (!opener.incognito) {
    const entry: ClosedPopup = { at: Date.now(), opener: c.opener, top: opener.top, from: opener.from, url: url.slice(0, 2_048), text: rule.text, source: sets.find((s) => s.rules.includes(rule))!.id };
    await editClosed((list) => [...list, entry].slice(-CLOSED_MAX));
  }
  return true;
}

/** The hosts of the document that opened the tab and of its page; undefined if that is no web page. */
async function openerOf(c: Candidate): Promise<{ from: string; top: string; incognito: boolean } | undefined> {
  const [tab, from] = await Promise.all([chrome.tabs.get(c.opener).catch(() => undefined), frameHost(c.opener, c.frame)]);
  const top = webHost(tab?.url);
  return tab && top ? { from: from || top, top, incognito: tab.incognito } : undefined;
}

/** A frame's host; an about:blank or srcdoc frame belongs to its parent. */
async function frameHost(tabId: number, frameId: number): Promise<string> {
  for (let id = frameId, n = 0; id >= 0 && n < 20; n++) {
    const f = await chrome.webNavigation.getFrame({ tabId, frameId: id }).catch(() => null);
    if (!f) return '';
    const host = webHost(f.url);
    if (host) return host;
    id = f.parentFrameId;
  }
  return '';
}

/** Where the user switched blocking off, or asked for this very site, no tab is closed. */
async function exempt(tabId: number, url: string, c: Candidate, top: string): Promise<boolean> {
  const [userSites, managed, settings, tmp] = await Promise.all([getSites(), getManaged(), getSettings(), chrome.storage.local.get([PAUSED_KEY, PROCEED_KEY])]);
  const sites = managedSites(userSites, managed);
  const host = webHost(url);
  const off = (h: string) => siteEntry(sites, h)?.value.network === false;
  if (off(top) || off(host)) return true;
  const paused = (tmp[PAUSED_KEY] as number[] | undefined) ?? [];
  if (paused.includes(c.opener) || paused.includes(tabId)) return true;
  // Strict blocking (section 8): "Open it this time" and "Don't warn me again".
  if (((tmp[PROCEED_KEY] as Proceed[] | undefined) ?? []).some((p) => p.tabId === tabId && p.host === host)) return true;
  return (settings.strictExempt ?? []).some((h) => host === h || host.endsWith(`.${h}`));
}

/**
 * True if the tab opens the link the user last pressed in the opener: a wanted
 * tab, whatever the lists say (as in uBO). cosmetic.js keeps that link in its
 * own world. An opener that does not answer in time gets the benefit of the doubt.
 */
async function userOpened(openerTab: number, url: string): Promise<boolean> {
  const links = chrome.scripting
    .executeScript({ target: { tabId: openerTab, allFrames: true }, injectImmediately: true, func: () => (globalThis as { hzCosmetic?: { link?: string } }).hzCosmetic?.link })
    .then((frames) => frames.some((f) => sameLink(url, f.result as string | undefined)))
    .catch(() => false);
  return Promise.race([links, new Promise<boolean>((r) => setTimeout(() => r(true), 1_000))]);
}

// Rebuildable: only orders the edits below within one worker lifetime.
let edits: Promise<void> = Promise.resolve();

function editClosed(edit: (list: ClosedPopup[]) => ClosedPopup[]): Promise<void> {
  edits = edits
    .then(async () => {
      const cur = ((await chrome.storage.local.get(CLOSED_KEY))[CLOSED_KEY] as ClosedPopup[] | undefined) ?? [];
      const next = edit(cur);
      if (next.length !== cur.length || next.at(-1) !== cur.at(-1)) await chrome.storage.local.set({ [CLOSED_KEY]: next });
    })
    .catch(() => undefined);
  return edits;
}
