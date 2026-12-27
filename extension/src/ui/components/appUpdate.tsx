// Updates of the extension itself (DESIGN.md section 24): the notice in the
// popup and on top of the dashboard, and the About tab's part. Only for an
// extension loaded from a folder; others are updated by the browser.

import { useEffect, useState } from 'preact/hooks';
import { APP_UPDATE_KEY, buildOnDisk, changeAppUpdate, getAppUpdate, isUnpacked, type AppUpdate } from '../../shared/appUpdate.ts';
import { archiveUrl, isNewer, releasePage } from '../../shared/release.ts';
import { loadRulesetIndex } from '../../shared/rulesets.ts';
import { t } from '../i18n.ts';
import { useSettings } from '../useSettings.ts';

interface UpdateState {
  update: AppUpdate;
  /** Another build is in the folder: what it is called. */
  replaced?: { version: string };
  /** A newer version is published. */
  newer?: string;
}

const running = () => chrome.runtime.getManifest().version;

function useAppUpdate(): UpdateState | undefined {
  const [state, setState] = useState<UpdateState | undefined>();
  useEffect(() => {
    const read = async () => {
      if (!(await isUnpacked())) return;
      // Pages come from the folder; the worker may still be the one from before (section 24).
      const worker = (await chrome.runtime.sendMessage({ type: 'app.build' }).catch(() => undefined)) as string | undefined;
      const [update, replaced] = await Promise.all([getAppUpdate(), buildOnDisk(worker)]);
      const latest = update.latest?.version;
      setState({ update, ...(replaced ? { replaced } : {}), ...(latest && isNewer(latest, running()) ? { newer: latest } : {}) });
    };
    const changed = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && APP_UPDATE_KEY in c) void read();
    };
    void read();
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);
  return state;
}

function Replaced({ version }: { version: string }) {
  return (
    <>
      <p>
        {version === running() ? t('appReplacedBuild') : t('appReplaced', version)} <span class="muted">{t('appLoadHelp')}</span>
      </p>
      <button type="button" class="primary" data-testid="app-load" onClick={() => chrome.runtime.reload()}>
        {t('appLoad')}
      </button>
    </>
  );
}

/** One line when there is something to do, else nothing. `cls` is the surface's box. */
export function AppUpdateNotice({ cls }: { cls: string }) {
  const s = useAppUpdate();
  if (s?.replaced) {
    return (
      <section class={`${cls} app-update`} role="status" data-testid="app-replaced">
        <Replaced version={s.replaced.version} />
      </section>
    );
  }
  if (!s?.newer || s.update.hidden === s.newer) return null;
  const version = s.newer;
  return (
    <section class={`${cls} app-update`} role="status" data-testid="app-newer">
      <p>{t('appNewer', version, running())}</p>
      <span class="actions">
        <a href={releasePage(version)} target="_blank" rel="noreferrer">
          {t('appNotes')}
        </a>
        <button type="button" data-testid="app-hide" onClick={() => void changeAppUpdate((c) => ({ ...c, hidden: version }))}>
          {t('appHide')}
        </button>
      </span>
    </section>
  );
}

/** The About tab: what is running, what is out, how to get it, and the switch. */
export function AppUpdates({ version }: { version: number }) {
  const s = useAppUpdate();
  const [settings, change] = useSettings(version);
  const [busy, setBusy] = useState(false);
  const [fromSource, setFromSource] = useState(false);
  useEffect(() => void loadRulesetIndex().then((i) => setFromSource(i.distributable !== true)), []);
  if (!s) return null;
  const { update, replaced, newer } = s;
  const check = async () => {
    setBusy(true);
    await chrome.runtime.sendMessage({ type: 'app.check' }).catch(() => undefined);
    setBusy(false);
  };
  const time = (ms: number) => new Date(ms).toLocaleString(chrome.i18n.getUILanguage(), { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <section data-testid="app-updates">
      <h2>{t('appTitle')}</h2>
      {replaced ? (
        <div class="banner">
          <Replaced version={replaced.version} />
        </div>
      ) : newer ? (
        <>
          <p data-testid="app-state">
            <strong>{t('appNewer', newer, running())}</strong>{' '}
            <a href={releasePage(newer)} target="_blank" rel="noreferrer">
              {t('appNotes')}
            </a>
            {!fromSource && (
              <>
                {' · '}
                <a href={archiveUrl(newer)}>{t('appDownload')}</a>
              </>
            )}
          </p>
          <p class="muted">{fromSource ? t('appHowSource') : t('appHowFolder')}</p>
        </>
      ) : (
        !update.error && <p data-testid="app-state">{update.checkedAt ? t('appNewest') : t('appUnknown')}</p>
      )}
      {update.error && <p class="error">{t('appCheckFailed', update.error)}</p>}
      <p>
        <button type="button" data-testid="app-check" disabled={busy} onClick={() => void check()}>
          {t('appCheck')}
        </button>{' '}
        <span class="muted">{update.checkedAt ? t('updatesLastChecked', time(update.checkedAt)) : ''}</span>
      </p>
      <label class="setting">
        <input type="checkbox" data-testid="app-updates-on" checked={settings.appUpdates !== false} onChange={(e) => change({ appUpdates: (e.target as HTMLInputElement).checked })} />
        <span>{t('appSetting')}</span>
      </label>
      <p class="muted">{t('appSettingHelp')}</p>
    </section>
  );
}
