// Updates of the extension itself (DESIGN.md section 24), for the worker and
// the extension's pages: what is known of new versions, and whether the
// extension's folder holds another build than the one that is running.

import type { Release } from './release.ts';
import { withConfigLock } from './storage.ts';

/** `app.update` in storage.local. */
export interface AppUpdate {
  /** Time of the last answer, or of the last attempt. */
  checkedAt?: number;
  /** Not asked again before this time, except by "Check now". */
  nextAt?: number;
  etag?: string;
  latest?: Release;
  error?: string;
  /** The popup does not mention this version any more ("Not now"). */
  hidden?: string;
  /** The build the worker last reloaded for, so a reload that changes nothing is not repeated. */
  reloadedFor?: string;
}

export const APP_UPDATE_KEY = 'app.update';

export async function getAppUpdate(): Promise<AppUpdate> {
  return ((await chrome.storage.local.get(APP_UPDATE_KEY))[APP_UPDATE_KEY] as AppUpdate | undefined) ?? {};
}

export function changeAppUpdate(change: (cur: AppUpdate) => AppUpdate): Promise<AppUpdate> {
  return withConfigLock(async () => {
    const next = change(await getAppUpdate());
    await chrome.storage.local.set({ [APP_UPDATE_KEY]: next });
    return next;
  });
}

/**
 * Loaded from a folder ("Load unpacked"). Nothing else updates such an
 * extension; one from a store or installed by policy is updated by the browser.
 */
export async function isUnpacked(): Promise<boolean> {
  return (await chrome.management.getSelf()).installType === 'development';
}

/** The build as the manifest names it: "0.2.0 (lists 2026-12-27, build 1a2b3c4d)". */
export const buildName = (): string => {
  const m = chrome.runtime.getManifest();
  return m.version_name ?? m.version;
};

/**
 * The build in the extension's folder when it is another one than `running`,
 * the id the worker carries: someone replaced the files. (The manifest cannot
 * tell: after a browser start with replaced files it is the new one, while the
 * worker and the static rules are still the old ones; VERIFIED.md, "Updates".)
 * Undefined while a copy is not complete: manifest.json is written last and
 * names the id that build.json must have too.
 */
export async function buildOnDisk(running: string | undefined): Promise<{ build: string; version: string } | undefined> {
  const read = async (file: string) => (await fetch(chrome.runtime.getURL(file), { cache: 'no-store' })).json() as Promise<Record<string, unknown>>;
  try {
    const m = await read('manifest.json');
    if (typeof m['version'] !== 'string' || typeof m['version_name'] !== 'string' || m['name'] !== chrome.runtime.getManifest().name) return undefined;
    const { build } = await read('build.json');
    if (typeof build !== 'string' || !build || build === running || !m['version_name'].includes(`build ${build}`)) return undefined;
    return { build, version: m['version'] };
  } catch {
    // Missing or half-written.
    return undefined;
  }
}
