// Updates of the extension itself (DESIGN.md section 24), for an extension
// loaded from a folder: asks GitHub once a day whether there is a newer
// release, and loads the folder's files when they were replaced. The
// extension cannot replace them itself, and it never runs downloaded code.

import { APP_ALARM_TIMES, APP_CHECK } from '../shared/budgets.ts';
import { buildOnDisk, changeAppUpdate, getAppUpdate, isUnpacked, type AppUpdate } from '../shared/appUpdate.ts';
import { DOCTOR_PREFIX } from '../shared/doctor.ts';
import { FW_TEMPORARY } from '../shared/firewallStore.ts';
import { parseRelease, RELEASE_API } from '../shared/release.ts';
import { getSettings } from '../shared/storage.ts';
import { PAUSED_KEY } from './pause.ts';

export const APP_ALARM = 'hz-app-update';

/** The id of the build this worker is from. */
export const workerBuild = (): string => __HZ_BUILD__;

/** Where to ask. The test build asks only where a test tells it to. */
async function releaseApi(): Promise<string | undefined> {
  if (__HZ_PROFILE__ !== 'test') return RELEASE_API;
  return (await chrome.storage.local.get('test.releaseApi'))['test.releaseApi'] as string | undefined;
}

/** The host asked for new versions: the extension's own filters must not block it (LIST_FETCH). */
export async function releaseHosts(): Promise<string[]> {
  const api = await releaseApi();
  return api ? [new URL(api).hostname] : [];
}

/** The alarm, for the reconciler. Only an extension loaded from a folder needs it. */
export async function applyAppAlarm(): Promise<void> {
  const cur = await chrome.alarms.get(APP_ALARM);
  if (!(await isUnpacked())) {
    if (cur) await chrome.alarms.clear(APP_ALARM);
    return;
  }
  if (cur?.periodInMinutes !== APP_ALARM_TIMES.periodInMinutes) await chrome.alarms.create(APP_ALARM, APP_ALARM_TIMES);
}

export async function runAppAlarm(): Promise<void> {
  if (await reloadIfReplaced()) return;
  if ((await getSettings()).appUpdates !== false) await checkRelease(false);
}

/** Asks GitHub for the newest release: once a day, or at once with `force`. */
export async function checkRelease(force: boolean, now = Date.now()): Promise<AppUpdate> {
  const cur = await getAppUpdate();
  const api = await releaseApi();
  if (!api || (!force && now < (cur.nextAt ?? 0))) return cur;
  try {
    const res = await fetch(api, {
      credentials: 'omit',
      cache: 'no-store',
      headers: { accept: 'application/vnd.github+json', ...(cur.etag ? { 'if-none-match': cur.etag } : {}) },
      signal: AbortSignal.timeout(30_000),
    });
    if (new URL(res.url).origin !== new URL(api).origin) throw new Error('unexpected-address');
    const answered = { checkedAt: now, nextAt: now + APP_CHECK.INTERVAL };
    if (res.status === 304) return await changeAppUpdate(({ error: _e, ...c }) => ({ ...c, ...answered }));
    // No release yet.
    if (res.status === 404) return await changeAppUpdate(({ error: _e, latest: _l, etag: _t, ...c }) => ({ ...c, ...answered }));
    if (!res.ok) throw new Error(`http-${res.status}`);
    const text = await res.text();
    if (text.length > APP_CHECK.MAX_ANSWER) throw new Error('too-large');
    const latest = parseRelease(JSON.parse(text));
    const etag = res.headers.get('etag');
    // Without a usable release in the answer, ask again in full next time.
    return await changeAppUpdate(({ error: _e, etag: _t, ...c }) => ({ ...c, ...answered, ...(latest ? { latest, ...(etag ? { etag } : {}) } : {}) }));
  } catch (err) {
    const error = String((err as Error)?.message ?? err);
    return changeAppUpdate((c) => ({ ...c, checkedAt: now, nextAt: now + APP_CHECK.RETRY, error }));
  }
}

/**
 * State that ends with a reload and that the user is relying on right now:
 * paused tabs, temporary firewall rules, a page tool or the Doctor at work.
 */
export function holdsReload(tmp: Record<string, unknown>): boolean {
  return Object.entries(tmp).some(([k, v]) => (k === PAUSED_KEY && Array.isArray(v) && v.length > 0) || (k === FW_TEMPORARY && v !== undefined) || k.startsWith(DOCTOR_PREFIX) || k.startsWith('tmp.tool:'));
}

/**
 * Loads the build that is in the folder now, unless that would close one of
 * the extension's pages or end something the user is in the middle of; then
 * the popup and the dashboard offer it, and the next alarm tries again.
 */
export async function reloadIfReplaced(): Promise<boolean> {
  if (!(await isUnpacked())) return false;
  const found = await buildOnDisk(workerBuild());
  if (!found || (await getAppUpdate()).reloadedFor === found.build) return false;
  const pages = await chrome.runtime.getContexts({});
  if (pages.some((c) => c.contextType !== 'BACKGROUND') || holdsReload(await chrome.storage.local.get())) return false;
  await changeAppUpdate((c) => ({ ...c, reloadedFor: found.build }));
  chrome.runtime.reload();
  return true;
}
