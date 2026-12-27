// A navigation to a tracking link lands here, the link in the fragment
// (DESIGN.md section 23). This page reads the destination out of it and goes
// on through go.html: a page without the extension's rights, so the request
// is no request by the extension (which would carry the site's
// SameSite=Strict cookies, see VERIFIED.md, "Link skipping").

import { idbGet } from '../../shared/idb.ts';
import { webHost } from '../../shared/urlPattern.ts';
import { skipTarget, URLSKIP_UNIT, type UrlSkipRules } from '../../shared/urlskip.ts';
import { t } from '../i18n.ts';

const link = location.hash.slice(1);

async function open(): Promise<void> {
  const rules = await idbGet<UrlSkipRules>('listUnits', URLSKIP_UNIT).catch(() => undefined);
  const target = rules && skipTarget(rules.sets.flatMap((s) => s.rules), link);
  if (!target) {
    // Not readable: the link itself, once the worker has made the browser let it through.
    const r = (await chrome.runtime.sendMessage({ type: 'urlskip.pass', url: link }).catch(() => undefined)) as { ok: boolean } | undefined;
    if (!r?.ok) {
      document.querySelector('[data-i18n]')!.textContent = t('skipFailed');
      document.getElementById('url')!.textContent = link;
      document.getElementById('failed')!.hidden = false;
      return;
    }
  }
  location.replace(`${chrome.runtime.getURL('ui/skip/go.html')}#${target ?? link}`);
}

// Not in a frame, and not for anything but a web address.
if (window.top === window && webHost(link)) void open();
