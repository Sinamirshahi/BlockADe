// The strict-blocking warning page (DESIGN.md section 8, "Strict blocking").
// A navigation to a host that a list blocks as a whole lands here; the
// blocked URL is in the fragment, the list in ?r=.

import { idbGet } from '../../shared/idb.ts';
import { loadRulesetIndex } from '../../shared/rulesets.ts';
import { webHost } from '../../shared/urlPattern.ts';
import { skipTarget, URLSKIP_UNIT, type UrlSkipRules } from '../../shared/urlskip.ts';
import { t } from '../i18n.ts';

for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset['i18n']!);

const blocked = location.hash.slice(1);
const source = new URLSearchParams(location.search).get('r') ?? '';
const host = webHost(blocked);

// In a tab a page opened, this may be a popup: the worker then closes the tab (section 22).
if (window.top === window && host) void chrome.runtime.sendMessage({ type: 'popup.check', url: blocked }).catch(() => undefined);

document.getElementById('url')!.textContent = blocked;
void (async () => {
  const title =
    source === 'user' ? t('strictSourceUser') : source === 'subscriptions' ? t('strictSourceSubscriptions') : ((await loadRulesetIndex()).rulesets.find((r) => r.id === source)?.title ?? source);
  document.getElementById('reason')!.textContent = t('strictReason', host || blocked, title);
})();

// A tracking link that carries its destination (section 23): the page can go straight there.
void (async () => {
  const rules = await idbGet<UrlSkipRules>('listUnits', URLSKIP_UNIT).catch(() => undefined);
  const target = rules && skipTarget(rules.sets.flatMap((s) => s.rules), blocked);
  if (!target) return;
  const leads = document.getElementById('leads')!;
  leads.textContent = t('strictLeads', target);
  leads.hidden = false;
  const skip = document.getElementById('skip')!;
  skip.textContent = t('strictSkip', webHost(target));
  skip.hidden = false;
  skip.addEventListener('click', (ev) => {
    if (ev.isTrusted && window.top === window) location.replace(`${chrome.runtime.getURL('ui/skip/go.html')}#${target}`);
  });
})();

const fail = (msg: string) => {
  const e = document.getElementById('error')!;
  e.hidden = false;
  e.textContent = msg;
};

// Only for a person on this page, not for a page that frames it.
const act = (type: 'strict.proceed' | 'strict.exempt') => async (ev: MouseEvent) => {
  if (!ev.isTrusted || window.top !== window || !host) return;
  const r = (await chrome.runtime.sendMessage({ type, url: blocked }).catch((e: unknown) => ({ ok: false, error: String(e) }))) as { ok: boolean; error?: string } | undefined;
  if (r?.ok) location.replace(blocked);
  else fail(t('strictFailed', r?.error ?? ''));
};

document.getElementById('back')!.addEventListener('click', () => (history.length > 1 ? history.back() : window.close()));
document.getElementById('proceed')!.addEventListener('click', act('strict.proceed'));
document.getElementById('exempt')!.addEventListener('click', act('strict.exempt'));
if (!host) {
  (document.getElementById('proceed') as HTMLButtonElement).disabled = true;
  (document.getElementById('exempt') as HTMLButtonElement).disabled = true;
}
