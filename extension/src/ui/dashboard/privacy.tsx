// Privacy tab (DESIGN.md section 11): the privacy switches.

import { useEffect, useState } from 'preact/hooks';
import { idbGet } from '../../shared/idb.ts';
import { getManaged, type Managed } from '../../shared/managed.ts';
import type { Privacy } from '../../shared/storage.ts';
import { URLSKIP_UNIT, type UrlSkipRules } from '../../shared/urlskip.ts';
import { t } from '../i18n.ts';
import { useSettings } from '../useSettings.ts';

const SWITCHES: (keyof Privacy)[] = ['stripParams', 'gpc', 'blockPings'];

export function PrivacyTab({ version }: { version: number }) {
  const [settings, change] = useSettings(version);
  const privacy = settings.privacy ?? {};
  const [managed, setManaged] = useState<Managed>({});
  const [skipLeft, setSkipLeft] = useState(0);
  const [privateWindows, setPrivateWindows] = useState(false);
  useEffect(() => {
    void idbGet<UrlSkipRules>('listUnits', URLSKIP_UNIT).then((r) => setSkipLeft(r?.left ?? 0), () => undefined);
    void chrome.extension.isAllowedIncognitoAccess().then(setPrivateWindows);
    void getManaged().then(setManaged);
  }, [version]);

  return (
    <section class="card" data-testid="privacy-tab">
      <h2>{t('privacyTitle')}</h2>
      <p class="muted">{t('privacyIntro')}</p>
      {SWITCHES.map((k) => {
        const locked = typeof managed.privacy?.[k] === 'boolean';
        const on = locked ? managed.privacy![k]! : privacy[k] === true;
        return (
          <label key={k} class="switch-row">
            <input type="checkbox" data-testid={`privacy-${k}`} checked={on} disabled={locked} onChange={(e) => change({ privacy: { ...privacy, [k]: (e.target as HTMLInputElement).checked } })} />
            <span>
              <strong>{t(`privacy_${k}`)}</strong>
              <br />
              <span class="muted">{t(`privacyHelp_${k}`)}</span>
              {locked && <span class="muted"> {t('managedLocked')}</span>}
            </span>
          </label>
        );
      })}
      <label class="switch-row">
        <input
          type="checkbox"
          data-testid="urlskip"
          checked={settings.urlskip !== false}
          onChange={(e) => change({ urlskip: (e.target as HTMLInputElement).checked })}
        />
        <span>
          <strong>{t('privacy_urlskip')}</strong>
          <br />
          <span class="muted">
            {t('privacyHelp_urlskip')}
            {skipLeft > 0 && ` ${t('urlskipLeft', skipLeft)}`}
          </span>
          {privateWindows && (
            <strong data-testid="urlskip-private">
              <br />
              {t('urlskipPrivate')}
            </strong>
          )}
        </span>
      </label>
    </section>
  );
}
