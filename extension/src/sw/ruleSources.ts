// The rules of one kind that the worker or an extension page applies itself
// (popup filters, DESIGN.md section 22; tracking links, section 23), of every
// source in force: the enabled rulesets (an applied update's when there is
// one), the user's filters and the subscriptions.

import { buildText } from '../shared/compiler.ts';
import type { PopupRule } from '../shared/popup.ts';
import type { UrlSkipRule } from '../shared/urlskip.ts';
import type { BundledUnit } from './lists/compile.ts';
import type { SubscriptionUnit } from './lists/subscriptions.ts';
import type { UserUnit } from './userfilters.ts';

interface Kinds {
  popup: PopupRule;
  urlskip: UrlSkipRule;
}

export interface Sources {
  /** The enabled rulesets. */
  enabled: string[];
  bundled: Map<string, BundledUnit>;
  user: UserUnit;
  subs: SubscriptionUnit[];
}

/** What the rules depend on, for a hash: the build, and every source's own hash. */
export async function sourcesKey(s: Sources): Promise<unknown> {
  return [await buildText(), s.enabled.map((id) => [id, s.bundled.get(id)?.hash ?? null]), s.user.hash, s.subs.map((u) => u.hash)];
}

async function packaged<K extends keyof Kinds>(kind: K, id: string): Promise<Kinds[K][]> {
  // The build writes no file for a ruleset without such rules.
  const r = await fetch(chrome.runtime.getURL(`rulesets/${kind}/${id}.json`)).catch(() => undefined);
  return r?.ok ? ((await r.json()) as Kinds[K][]) : [];
}

/** By source: ruleset ids, `user`, `sub-<slot>`; sources without such rules are left out. */
export async function rulesOf<K extends keyof Kinds>(kind: K, s: Sources): Promise<{ id: string; rules: Kinds[K][] }[]> {
  const sets: { id: string; rules: Kinds[K][] }[] = [];
  for (const id of s.enabled) sets.push({ id, rules: (s.bundled.get(id)?.[kind] as Kinds[K][] | undefined) ?? (await packaged(kind, id)) });
  sets.push({ id: 'user', rules: s.user[kind] as Kinds[K][] });
  for (const u of s.subs) sets.push({ id: `sub-${u.slot}`, rules: u[kind] as Kinds[K][] });
  return sets.filter((x) => x.rules.length);
}
