// Tracking links (`$urlskip`, DESIGN.md section 23), for the reconciler: the
// rules that hand a navigation to such a link to `ui/skip/index.html`, which
// takes the destination out of the address and goes there, and the session
// rules that let a link through when that page could not read it.

import { URLSKIP_LIMIT } from '../shared/budgets.ts';
import { idbGet, idbPut } from '../shared/idb.ts';
import { SESSION, SYSTEM_RULES } from '../shared/ids.ts';
import { URLSKIP } from '../shared/priorities.ts';
import { skipConditions, URLSKIP_UNIT, type UrlSkipRule, type UrlSkipRules } from '../shared/urlskip.ts';
import { hashOf } from './desired.ts';
import { rulesOf, sourcesKey, type Sources } from './ruleSources.ts';
import type { Proceed } from './strict.ts';

type Rule = chrome.declarativeNetRequest.Rule;

const FORMAT = 1;

/** Tabs in which links on a host go to the host itself: { tabId, host }. */
export const PASS_KEY = 'tmp.urlskip.pass';

/**
 * Stores the link rules in force for the extension's pages, and returns the
 * browser rules made of them. The pages keep theirs when the user switches
 * this off: the warning page still says where a link leads, and a navigation
 * already on its way to the skip page still arrives.
 */
export async function applyUrlSkipRules(on: boolean, sources: Sources): Promise<Pick<UrlSkipRules, 'hash' | 'dnr'>> {
  const hash = hashOf([FORMAT, await sourcesKey(sources)]);
  let stored = await idbGet<UrlSkipRules>('listUnits', URLSKIP_UNIT).catch(() => undefined);
  if (stored?.hash !== hash) {
    const sets = await rulesOf('urlskip', sources);
    stored = { hash, sets, ...(await browserRules(sets.flatMap((s) => s.rules))) };
    await idbPut('listUnits', URLSKIP_UNIT, stored);
  }
  // The browser does not open an extension's pages in a private window (in the
  // "spanning" mode this one uses), and a rule cannot tell such a window
  // apart. So where the user allowed the extension there, links stay as they are.
  const active = on && !(await chrome.extension.isAllowedIncognitoAccess());
  return { hash: active ? hash : 'off', dnr: active ? stored.dnr : [] };
}

async function browserRules(rules: UrlSkipRule[]): Promise<Pick<UrlSkipRules, 'dnr' | 'left'>> {
  const fits = async (regex: string, isCaseSensitive: boolean) => (await chrome.declarativeNetRequest.isRegexSupported({ regex, isCaseSensitive, requireCapturing: true })).isSupported;
  const { conditions, left } = await skipConditions(rules, fits, URLSKIP_LIMIT);
  const dnr = conditions.map((c, i) => ({
    id: SYSTEM_RULES.URLSKIP.min + i,
    priority: URLSKIP,
    action: { type: 'redirect' as chrome.declarativeNetRequest.RuleActionType, redirect: { regexSubstitution: `${chrome.runtime.getURL('ui/skip/index.html')}#\\0` } },
    condition: { ...c, resourceTypes: ['main_frame' as chrome.declarativeNetRequest.ResourceType], requestMethods: ['get' as chrome.declarativeNetRequest.RequestMethod] },
  }));
  return { dnr, left };
}

/** Session rules for links the skip page could not read: an `allow` of the same priority, so blocks above it still apply. */
export function passRules(entries: Proceed[]): Rule[] {
  const { min, max } = SESSION.URLSKIP_PASS;
  return entries.slice(-(max - min + 1)).map((e, i) => ({
    id: min + i,
    priority: URLSKIP,
    action: { type: 'allow' as chrome.declarativeNetRequest.RuleActionType },
    condition: { requestDomains: [e.host], resourceTypes: ['main_frame' as chrome.declarativeNetRequest.ResourceType], tabIds: [e.tabId] },
  }));
}
