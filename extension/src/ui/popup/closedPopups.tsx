// Popup: the pop-up tabs that were closed in the current tab (DESIGN.md
// section 22), each with the filter that did it, a way to open it after all,
// and an exception for next time. Shown only when there are any.

import { useEffect, useState } from 'preact/hooks';
import { CLOSED_KEY, popupException, type ClosedPopup } from '../../shared/popup.ts';
import { webHost } from '../../shared/urlPattern.ts';
import { loadRulesetIndex, type RulesetIndex } from '../../shared/rulesets.ts';
import { appendLines, editUserFilters, toolComment } from '../../shared/userFilters.ts';
import { HelpDot } from '../components/tip.tsx';
import { num, t } from '../i18n.ts';

export function ClosedPopups({ tabId, site, apply, busy }: { tabId: number; site: string; apply: (write: () => Promise<void>) => Promise<void>; busy: boolean }) {
  const [list, setList] = useState<ClosedPopup[]>([]);
  const [index, setIndex] = useState<RulesetIndex>({ rulesets: [] });

  useEffect(() => {
    const refresh = async () => setList((((await chrome.storage.local.get(CLOSED_KEY))[CLOSED_KEY] as ClosedPopup[] | undefined) ?? []).filter((p) => p.opener === tabId).reverse());
    void refresh();
    void loadRulesetIndex().then(setIndex);
    const l = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (CLOSED_KEY in changes) void refresh();
    };
    chrome.storage.onChanged.addListener(l);
    return () => chrome.storage.onChanged.removeListener(l);
  }, [tabId]);

  const allow = (p: ClosedPopup) =>
    apply(async () => {
      const line = popupException(p);
      if (line) await editUserFilters((text) => appendLines(text, [line], toolComment(new Date(), `https://${site}`)), { what: 'popup' });
    });
  const sourceName = (id: string) => (id === 'user' ? t('popupClosedByYou') : (index.rulesets.find((r) => r.id === id)?.title ?? t('popupClosedBySubscription')));

  if (list.length === 0) return null;
  return (
    <section class="card closed-popups" data-testid="closed-popups">
      <div class="section-head">
        <h2>{t('popupClosedTitle', num(list.length))}</h2>
        <HelpDot text={t('tipClosedPopups')} label={t('tipWhatIsThis')} />
      </div>
      <ul>
        {list.map((p) => (
          <li key={`${p.at} ${p.url}`}>
            <strong title={p.url}>{webHost(p.url) || p.url}</strong>
            <span class="muted small">
              <code title={p.text}>{p.text}</code> {sourceName(p.source)}
            </span>
            <span class="row-actions">
              <button type="button" class="link" data-testid="closed-popup-open" onClick={() => void chrome.tabs.create({ url: p.url }).then(() => window.close())}>
                {t('popupClosedOpen')}
              </button>
              {popupException(p) && (
                <button type="button" class="link" data-testid="closed-popup-allow" disabled={busy} onClick={() => void allow(p)}>
                  {t('popupClosedAllow')}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
