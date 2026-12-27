# The BlockADe: design

Design v1.5, 2026-12-11: revised after milestones M0 to M2 and the first part of M3 (cosmetic filtering and scriptlets from bundled lists); v1.4 added Full Blockade, a text-only mode (section 11); v1.5 adds the user's own filters and the page tools (right-click "Block element…", picker, zapper, reveal: section 19), the rule that content scripts are untrusted (19.1), and more bundled lists (section 20); v1.6 (Claude Opus, same day) adds list updates in the browser, automatic and on request, and following `!#include` in lists (section 21); v1.7 (Claude Opus, 2026-12-27) adds popup filters (section 22); v1.8 (Claude Opus, same day) adds redirect rules and entities to the network filters (section 5) and tracking links (section 23), and updates of the extension itself (section 24); v1.9 (Claude Opus, same day) gives the project its new name and logo (24.8). M0 to M11 are built. Build order and acceptance criteria are in [ROADMAP.md](ROADMAP.md).

Two markers appear throughout:

- **[VERIFIED]**: checked on 2026-12-10 (the rows marked "page tools" and "list updates" on 2026-12-11), either against the Chrome extension docs, the Chromium or adblock-rust source and the uBO / uBO Lite repositories, or in a real browser by the M0 checks. Browser evidence is in [VERIFIED.md](VERIFIED.md), and the end-to-end tests under `extension/test/e2e/m0/` keep asserting it.
- **[VERIFY]**: believed true, not yet proven. None remained after M0; v1.5 added one, in section 20 (open). v1.6 added one in section 21, settled in M4u. Mark any new assumption this way, test it in a real browser, and record the result in VERIFIED.md before building on it.

## 1. What The BlockADe is

A Manifest V3 content blocker for Chromium-based browsers (Chrome, Edge, Brave, Opera, Vivaldi). It reads the filter lists and filter syntax that uBlock Origin reads (EasyList, uBO filters, AdGuard-style lists) and enforces them through the browser's declarative APIs.

The name: a blockade with an AD in it, the only one that gets through. Every request the browser makes passes one place where the user decides what gets through. It is written "The BlockADe", in file and package names `blockade`. Section 24.8 says how data from before the name is recognised. ("Full Blockade", section 11, is the text-only mode.)

Baseline features (parity with a good MV3 blocker): network blocking from bundled lists (regional and annoyance lists included, section 20), cosmetic filtering, scriptlet injection, redirect resources, popup filters (section 22), tracking links opened at their destination (section 23), user filters, custom list subscriptions, lists that update in the browser automatically and on request (section 21), element picker and zapper started from the popup, the right-click menu or a shortcut, per-site on/off.

Distinguishing features, the reason this project exists:

| # | Feature | In one line |
|---|---------|-------------|
| F1 | Per-site firewall | uBO's "advanced mode" matrix (block/allow/noop by site, destination and request kind), rebuilt on the `topDomains` rule condition. uBO Lite's FAQ lists dynamic filtering as not ported to MV3. |
| F2 | Explainable blocking | Every blocked request traces back to a filter line and the list it came from. Every filter that could not be converted is listed with the reason. |
| F3 | Breakage Doctor | A guided bisection that finds which rule broke a page in about log2(n) reloads, then offers the exact exception. |
| F4 | Rule budget planner | The browser's rule quotas are finite. The UI shows what each list costs and what was dropped, and lets the user set the order of precedence. |
| F5 | Dry run | Simulate a list against recently observed traffic before enabling it. |
| F6 | Scoped and timed control | Per-site switches for each filtering layer, per-tab pause, rules that expire, profiles, schedules. |
| F7 | Config as text | The whole configuration exports to one readable file. Firewall rules use uBO's rule syntax, so "My rules" from uBO imports directly. |
| F8 | Rules you can see and undo | Every rule the user makes with a page tool is listed for its site in the popup, can be switched off, deleted or undone, and "reveal" shows what is hidden on a page and which filter hides it (section 19). |

### Compared with other blockers (checked 2026-12-11)

Sources and versions are in VERIFIED.md ("Page tools"). Only what was read in their code, manifests or documentation is stated.

| Blocker | Making your own rules | Notes |
|---------|-----------------------|-------|
| uBlock Origin Lite 2026.1210 | Picker, zapper and "unpicker" from the popup or a shortcut; no right-click entry. The picker makes cosmetic filters only, stored per hostname and applied by asking the service worker. Full-syntax filters and list subscriptions go through a "sandbox" pane; their cosmetic and scriptlet filters need "Allow User Scripts". | Strict blocking and popup filters on by default. 57 rulesets, 6 on by default, regional ones switched on from the browser's languages. Modes: no filtering, basic, optimal, complete. No per-site firewall. Matched rules are shown only in a sideloaded build. |
| AdGuard 5.6 (MV3) | "Block ads manually" from the popup and the right-click menu; the menu opens the tool but does not select the element that was clicked. User rules as an editor and as a list, with undo on delete; the popup can delete all user rules of the site. | The filtering log shows "assumed" rules. `$popup` rules are not converted. |
| Brave Shields | "Block elements" in the right-click menu, again without selecting the clicked element. Rules land in one text box in settings. Per site there is "Clear all blocked elements"; no undo for one rule. | Built into the browser. |
| uBlock Origin (MV2, the model) | "Block element…" in the right-click menu selects the clicked element, from mouse coordinates its content script records. Cosmetic and network candidates, two sliders. | Manifest V2: removed from the Chrome Web Store in August 2026 (section 2). |

What The BlockADe lacks against them today (2026-12-27; what this list named before v1.7 is built):

- a store listing, and with it updates that need no help: an extension loaded from a folder announces a new version, but a script or the user has to put it there (section 24);
- popunders, and picking inside a frame;
- any language but English in the interface.

What the popup filters of section 22 do that uBO Lite's do not (its source read at commit 62555e27, 2026-12-25): they apply `domain=`, `3p` and `1p`, look at the first address as well as the last, close only tabs that a page opened, spare the link the user clicked, and show what was closed.

What the page tools of section 19 add that none of the three MV3 blockers above has:

- a right-click preselects the element that was clicked;
- the picker can also stop the element's resource from loading, not only hide it;
- a rule made by the picker is in force before first paint with the worker asleep, and needs no "Allow User Scripts";
- every rule is listed for its site in the popup, with on/off, delete and undo;
- reveal shows what is hidden on a page, by which filter of which list, and un-hides it in one click;
- the picker avoids generated class names, the usual reason a rule stops working.

Non-goals: Firefox and Safari; Manifest V2; CNAME uncloaking and response-body or HTML filtering (no Chromium API exists for them); telemetry; accounts or cloud services; "acceptable ads".

## 2. Platform facts the design rests on

| Fact | Status |
|------|--------|
| The Chrome Web Store removed all remaining MV2 extensions on 2026-08-31. Edge is retiring MV2 during 2026. Brave keeps four named MV2 extensions only. A new blocker must be MV3. | [VERIFIED] (uBO README; press reports for Edge and Brave) |
| MV3 has no blocking `webRequest`. Network decisions are made by the browser from `declarativeNetRequest` (DNR) rules. `webRequest` remains available for observation only. | [VERIFIED] |
| Static rulesets: up to 100 declared, 50 enabled at once. 30,000 static rules are guaranteed per extension; rules beyond that come from a pool shared by all installed extensions. The docs give no number for the pool. Observed: 329,999 available on a clean profile with one rule enabled, i.e. a 300,000 pool. Always call `getAvailableStaticRuleCount()`. | [VERIFIED] |
| Dynamic rules: 30,000 total, of which at most 5,000 "unsafe" (`redirect`, `modifyHeaders`). Session rules: 5,000. Safe actions are `block`, `allow`, `allowAllRequests`, `upgradeScheme`. | [VERIFIED] |
| Regex rules: 1,000 for dynamic rules and 1,000 for static rulesets, counted separately. The static limit counts across all enabled rulesets. At install, a manifest-enabled ruleset that would exceed it is left disabled without any error the extension can see. Each compiled regex must fit in 2 KB. Syntax is RE2 (no lookaround, no backreferences). | [VERIFIED] |
| A static rule that parses but fails validation (non-ASCII `urlFilter`, regex RE2 rejects) stops an unpacked extension from loading at all. A rule that does not parse (e.g. unknown action) or whose regex exceeds the memory limit is skipped silently. | [VERIFIED] |
| `getEnabledRulesets()` does not wait for static rulesets to load; right after startup it can return `[]`. | [VERIFIED] |
| `topDomains` / `excludedTopDomains` rule conditions exist from Chrome 145. They match on the domain of the request's top-level frame, including subdomains. For requests with no top-level frame (service workers) the initiator's domain is used. | [VERIFIED] |
| For a `main_frame` request, the "top domain" is the destination (the document being loaded), not the page navigated from. Undocumented, so the design uses `requestDomains` for `main_frame`, which states the intent plainly. | [VERIFIED] |
| `initiatorDomains` and `requestDomains` match subdomains. `domainType` compares the request with the frame it originated from (eTLD+1), not with the top-level site. | [VERIFIED] |
| When `resourceTypes` and `excludedResourceTypes` are both omitted, a rule matches every type except `main_frame`. | [VERIFIED] |
| Rule choice: highest `priority` wins; at equal priority `allow`/`allowAllRequests` > `block` > `upgradeScheme` > `redirect`. Order between static, dynamic and session rules of equal priority and action is unspecified, so never depend on it. | [VERIFIED] |
| An `allow` rule with priority at or above a `modifyHeaders` rule stops that header modification; one below it does not. A `modifyHeaders` rule never stops a `block`, whatever its priority. | [VERIFIED] |
| A request redirected by a rule is matched against the rules again. **But if the redirecting rule also matches its own output** (a `queryTransform` that no longer changes anything), it wins again as a no-op, lower-priority rules are never consulted, and the request goes through unblocked. That also happens for URLs that never had the parameter. Section 5's removeparam encoding prevents this. | [VERIFIED] |
| `onRuleMatchedDebug` and `testMatchOutcome` work only in unpacked extensions (`"location": "unpacked"` in Chromium's `_api_features.json`). | [VERIFIED] |
| `getMatchedRules` needs `declarativeNetRequestFeedback`, or `activeTab` for the tab asked about. It returns rule id, ruleset id, tab id and timestamp, not the URL. Quota: 20 calls per 10 minutes, **also with the feedback permission**; calls tied to a user gesture are exempt. | [VERIFIED] |
| `getMatchedRules` works in a store-installed (packed) build: Chromium gates it only on the feedback permission, with no location check (from source, not observed). | [VERIFIED] |
| `webRequest` (observe-only) sees requests blocked by the extension's own DNR rules: `onBeforeRequest`, then `onErrorOccurred` with `net::ERR_BLOCKED_BY_CLIENT`. Redirects produce `onBeforeRedirect` with `redirectUrl`. | [VERIFIED] |
| The optional `webRequest` permission is granted without a prompt (it has no warning), and `chrome.webRequest` appears at once in open pages and in the running worker. | [VERIFIED] |
| Up to 5,000 individual static rules can be disabled with `updateStaticRules`. | [VERIFIED] |
| `scripting.registerContentScripts` accepts packaged files only (no code strings). It supports `world: "MAIN"` (Chrome 102), `runAt: "document_start"`, `allFrames`, `matchOriginAsFallback` (Chrome 119), `persistAcrossSessions`. | [VERIFIED] |
| `userScripts` accepts code strings and has `MAIN` and `USER_SCRIPT` worlds. From Chrome 138 the user must switch on "Allow User Scripts" on the extension's details page; otherwise `chrome.userScripts` is undefined. Switching it on takes effect at once, without a restart. A MAIN-world user script at `document_start` runs before the page's first script. | [VERIFIED] |
| WebAssembly runs in extension pages and the service worker when the extension CSP contains `'wasm-unsafe-eval'`. The MV3 default CSP does not allow it. | [VERIFIED] |
| `scripting.insertCSS({ origin: "USER" })` through a worker message takes about 15 ms with the worker awake, but 200 to 400 ms with it asleep: after first paint. A sheet adopted by the content script (`document.adoptedStyleSheets`) applies synchronously, and the page can see it. A user-origin sheet is invisible to the page. | [VERIFIED] |
| adblock-rust 0.13.6, MPL-2.0. It builds for `wasm32-unknown-unknown` unmodified behind our own `wasm-bindgen` wrapper (its npm bindings are a native Node addon). Module 2.7 MB. EasyList engine in 0.2 s and the full core set in 0.7 s; about 20 to 30 µs per check. Engine snapshots keep the filter text. | [VERIFIED] |
| adblock-rust stores `domain=` values as hashes; the original line is kept only in debug mode. Its option parser rejects `popup`, `denyallow` and `header`, and its option enum is crate-private. It has no DNR converter (only a Safari content-blocking one, which re-parses the raw line). The engine is immutable after construction. | [VERIFIED] |
| uBlock Origin is GPL-3.0. Filter lists reference its scriptlet and redirect-resource names. | [VERIFIED] |
| uBO Lite (Dec 2026) supports custom filters and remote list subscriptions, compiled to dynamic DNR rules and user scripts. | [VERIFIED] |
| Chrome writes its indexed copy of each static ruleset into an unpacked extension's own folder (`_metadata/generated_indexed_rulesets/`) when it loads it. Browsers sharing one folder overwrite each other's files; on Windows a parallel load can then fail outright. Each browser (and each test browser) needs its own copy of the folder. | [VERIFIED] (M2) |
| Domain lists (`requestDomains`, `initiatorDomains`, …) accept IPv4 addresses, bracketed IPv6 (`[::1]`), `localhost` and single labels; `requestDomains: ["127.0.0.1"]` matches requests to that IP. | [VERIFIED] (M1, M2) |
| A `block` rule with `excludedResourceTypes` and no URL condition blocks every other request type a page makes (image, script, font, media, frame, CSS background image). A `modifyHeaders` rule that appends a `Content-Security-Policy` to `main_frame` responses is enforced, also on a document served from the HTTP cache: inline scripts and the page's own `fetch` stop. | [VERIFIED] (Full Blockade) |
| A site's service worker fetches the pages it serves (`fetch(event.request)`) as `xmlhttprequest` with `tabId` −1 and the site as initiator, so a rule blocking `xmlhttprequest` blocks the page itself (`net::ERR_FAILED`). Such a page is never a `main_frame` response, so header rules for `main_frame` do not reach it. `domainType: "thirdParty"` works for the worker's requests. | [VERIFIED] (Full Blockade) |
| A `block` rule with a `responseHeaders` condition on `content-type` (Chrome 128) blocks `main_frame` and `xmlhttprequest` responses by type: the request reaches the server, the response is not delivered (an image does not show, a script does not run, a navigation ends in `ERR_BLOCKED_BY_CLIENT`). | [VERIFIED] (Full Blockade) |
| `tabIds` and `excludedTabIds` rule conditions are supported for session rules only. | [VERIFIED] (Chrome docs) |
| An extension's DNR rules also apply to its **own** requests (from its service worker and its pages); `excludedInitiatorDomains: [<extension id>]` exempts them. Other extensions' requests are not affected by its rules. | [VERIFIED] (Full Blockade) |
| `action.getBadgeBackgroundColor` reports `[0, 0, 0, 0]` until a colour is set; setting `[0, 0, 0, 0]` returns to that state. | [VERIFIED] (Full Blockade) |
| By default a content script can read **and write** `storage.local`, and is refused `storage.session` ("Access to storage is not allowed from this context"). `storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })` closes `storage.local` to content scripts; `storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" })` opens `storage.session` to them. Both levels are still in force after a browser restart, before the worker has run any code. | [VERIFIED] (page tools) |
| A content script's `storage.session.get` of a few keys, called at `document_start`, answers in about 1 to 5 ms. `storage.session` holds 10,485,760 bytes. `storage.local.getKeys()` exists. | [VERIFIED] (page tools) |
| `navigator.locks` in a content script is the page's lock manager, not the extension's (a lock held by an extension page is free there), and is undefined on an insecure page. The worker and extension pages share one lock manager. | [VERIFIED] (page tools) |
| A script injected with `scripting.executeScript` (isolated world) shares its globals with the extension's registered content scripts in that frame. | [VERIFIED] (page tools) |
| `contextMenus.OnClickData` carries no element. A capturing `contextmenu` listener that a `document_start` content script puts on `window` runs before the page's own, also when the page stops the event; `composedPath()[0]` is the element, the inner one for an open shadow root and the host for a closed one. `chrome.dom.openOrClosedShadowRoot` works in content scripts. | [VERIFIED] (page tools) |
| A context-menu item survives a restart of the service worker (creating its id again fails as a duplicate). Across a browser restart Chromium's source keeps the items of service-worker extensions and reads them back when the extension loads; in the probe, with an unpacked build loaded by command-line flag, the item was gone. So do not rely on either: `contextMenus.update` fails with "Cannot find menu item" for a missing id and doubles as an existence check. The `contextMenus` permission adds no install warning, and a click on an item grants `activeTab`. | [VERIFIED] (page tools) |
| An element with `popover="manual"` shown by a content script sits in the top layer, above a page element with the highest `z-index`, and takes the clicks. A closed shadow root on it is invisible to the page (`shadowRoot` is null), and clicks the page synthesises on the host do not reach elements inside. | [VERIFIED] (page tools) |
| While a page has a modal `<dialog>` open, a top-layer popover outside the dialog is inert: it shows but takes no clicks, whether it was shown before or after the dialog. Placed inside the dialog it works. | [VERIFIED] (page tools) |
| A page's Content-Security-Policy (`default-src 'none'; style-src 'none'`, Trusted Types required) does not stop a content script from styling its own elements (adopted stylesheet, `<style>`, `style` attribute) or from using `innerHTML`. | [VERIFIED] (page tools) |
| The extension's own static rules apply to its service worker's `fetch` (a static `block` on a host makes the fetch fail). A dynamic `allow` with `initiatorDomains: [<extension id>]` and that host at a higher priority lets the worker's fetch through, and does not let a web page's fetch of the same host through. | [VERIFIED] (list updates) |
| The worker can `fetch` a cross-origin text file that sends no CORS headers (host permission). With `cache: "no-store"` and its own `If-None-Match`, the worker sees the server's `304`. With `credentials: "omit"` no cookie is sent. | [VERIFIED] (list updates) |
| `updateStaticRules({ rulesetId, disableRuleIds })` takes effect at once and `getDisabledRuleIds` reports it. Dynamic rules with very long domain lists are accepted: four rules with 25,000 `requestDomains` each in 119 ms, and one rule with 120,000. | [VERIFIED] (list updates) |
| A browser started with `--load-extension` (the test harness) installs the extension afresh at every start: `onInstalled` reports `install` again, while `storage.local` and dynamic rules are kept. Disabled static rules, alarms and context-menu items are gone after such a restart. Whether an unpacked build loaded from `chrome://extensions`, or a store build, keeps them across restarts and updates was not observed. After `runtime.reload()` such an extension did not come back (its pages answer `ERR_BLOCKED_BY_CLIENT`), so reloads cannot be tested in the harness. | [VERIFIED] (list updates) |
| Branded Chrome ignores `--load-extension`, also with `--disable-features=DisableLoadExtensionCommandLineSwitch`. Over a DevTools pipe with `--enable-unsafe-extension-debugging`, `Extensions.loadUnpacked` loads an unpacked build (it validates the manifest and every static rule). | [VERIFIED] (Chrome 149) |

## 3. Decisions

Each decision is final for v1 unless M0 disproves a fact under it.

**D1. MV3 only, `minimum_chrome_version: "145"`.** Version 145 is required for `topDomains`, which the firewall (F1) and per-site switches depend on.

**D2. Enforcement is declarative; storage is the source of truth.** The browser enforces DNR rules and registered content scripts with the service worker asleep. The extension's job is to keep those registrations equal to what the stored configuration says. A single reconciler (section 12) does that. The service worker does no per-request work.

**D3. One filter compiler, written in Rust, built for two targets.** Native: a CLI that turns bundled lists into static rulesets at build time. WASM: the same code in the browser, for user filters and subscribed lists. One compiler means a filter converts the same way in both places.

**D4. The compiler has its own parser; it does not reuse adblock-rust's.** Reasons, all [VERIFIED] in section 2: adblock-rust hashes `domain=` values (DNR needs the strings), rejects options that DNR can express (`denyallow`, `header`), hides its option enum, and has no DNR output. Its own Safari converter works around this by re-parsing raw lines, which is the parser we would be writing anyway.

**D5. adblock-rust is the analysis engine and the test oracle.** It answers "which filter would match this request?" for the logger, for dry runs (F5) and for a URL tester, and it is the reference in differential tests of our compiler. It never makes a blocking decision. M0 confirmed the WASM build and its performance (section 2), so no fallback is needed.

**D6. TypeScript, Preact, esbuild; hand-written `manifest.json`.** A small build script (`extension/build.mjs`) bundles each entry point in the format it needs (ES module for the service worker and pages, IIFE for content scripts). No extension framework: generated rulesets and content-script files must land at exact paths, and a transparent build is easier to debug.

**D7. Scriptlets and redirect resources are vendored from uBlock Origin at a pinned commit. The project is GPL-3.0-or-later.** Lists refer to uBO's names and argument conventions; reimplementing a hundred scriptlets would be slower and less compatible. GPL-3.0 is compatible with depending on MPL-2.0 adblock-rust. A script (`scripts/vendor-ubo.mjs`) refreshes the vendored copy and records the commit.

**D8. Scriptlets from runtime sources need the `userScripts` API.** Scriptlets from bundled lists ship as packaged files and work for everyone. Scriptlets from user filters and subscribed lists can only be parameterised at runtime through `userScripts`, so they are inactive until the user switches on "Allow User Scripts"; the UI says so and links to the setting. No remote code is ever executed: a runtime scriptlet is a bundled function plus arguments from the list.

**D9. The firewall compiler is TypeScript, not Rust.** It handles tens to hundreds of rules, runs in the service worker on every edit, and must not require loading WASM there.

**D10. `webRequest` is an optional permission, used only to observe.** It is requested when the user first opens the logger or enables the traffic journal. Section 12 explains how the permission doubles as a synchronous feature gate.

**D11. The user's rules outrank list rules, always.** In uBO a list's `$important` filter beats a user exception. Here any user filter beats any list filter, and the firewall beats both. This is deliberate: control is the product.

## 4. Architecture

```
                BUILD TIME                                   RUN TIME (browser)
  lists/catalog.json                          ┌────────────────────────────────────────────┐
        │ fetch                               │ storage.local / storage.session / IndexedDB│
        ▼                                     │        (configuration = source of truth)   │
  filter list text                            └───────────────┬────────────────────────────┘
        │                                                     │ read
        ▼                                                     ▼
  blockade-cli ── uses ── blockade-filters        service worker: RECONCILER ── firewall compiler (TS)
        │              (parser + compiler)            │            └─ blockade-wasm.compile()  (user
        ▼                    ▲                        │               filters, subscribed lists)
  rulesets/dnr/*.json        │ same crate             ▼
  rulesets/map/*.txt.gz      │            ┌──────────────────────────────┐
  rulesets/content/*.json ───┼──build.mjs─▶ DNR static / dynamic / session│ enforced by the
  (cosmetic + scriptlet data)│            │ registered content scripts   │ browser, worker
                             │            │ registered user scripts      │ asleep
                       blockade-wasm        └──────────────────────────────┘
                  (compile + Analyzer)
                             ▲             UI pages: popup, dashboard, logger, doctor
                             └──────────── logger worker: Analyzer (adblock-rust) for attribution
```

### Repository layout

```
The BlockADe/
  CLAUDE.md                 working rules for the implementing agent
  LICENSE                   GPL-3.0-or-later
  Cargo.toml                Rust workspace
  crates/
    blockade-filters/         parser, AST, compiler to DNR + cosmetic/scriptlet data. No I/O, no std::time, wasm-safe.
    blockade-dnr/             serde types for DNR rules; naive reference matcher (tests, URL tester)
    blockade-cli/             native binary: list files in, ruleset artifacts out
    blockade-wasm/            wasm-bindgen API: compile(), validate_filter(), Analyzer (wraps adblock::Engine)
  extension/
    manifest.json
    build.mjs               esbuild driver; also turns ruleset data into content-script files
    scriptlets.mjs          build-time scriptlet packaging (uBO Lite's approach)
    content.mjs             build-time cosmetic bucket packaging
    vendor/ubo/             uBO's scriptlet library, vendored unchanged (GPL-3.0; VENDOR.json records the commit)
    src/
      sw/                   service worker: index.ts (listeners only), reconciler.ts, userfilters.ts, popups.ts, tools.ts, firewall/, lists/ (update.ts, compile.ts), messages.ts
      content/              cosmetic.ts, procedural.ts, keys.ts (later: generic.ts, tools/ for the picker, zapper and reveal)
      icons/                logo.svg (AD behind a road barrier: the A is the barrier's frame) and the PNGs rendered from it
      war/                  vendored redirect resources (web accessible) and resources.json
      ui/                   popup/, dashboard/, logger/, doctor/, components/
      shared/               types.ts, storage.ts, userFilters.ts, listText.ts, hostname.ts, priorities.ts, ids.ts, budgets.ts
    generated/              wasm-bindgen output, compiled test fixtures (gitignored)
    test/                   unit/ (vitest), e2e/ (Playwright; m0/ holds the platform checks), fixtures/ (test-build probes)
  lists/
    catalog.json            bundled lists: id, title, urls, licence, group, default on/off, trusted
    cache/                  downloaded list text (gitignored)
  scripts/                  fetch-lists.mjs, build-wasm.mjs, build-rulesets.mjs, vendor-ubo.mjs, validate-regex.mjs, package.mjs, render-icons.mjs, m0/bench-analyzer.mjs, m3/check-youtube.mjs, m4/platform-probe.mjs, m4/update-probe.mjs, m4/measure-drift.mjs, m9/popup-probe.mjs, m9/popup-timing.mjs
  docs/                     DESIGN.md, ROADMAP.md, VERIFIED.md
  dist/, dist-test/         built extension: production / test build with probes (gitignored)
```

## 5. The filter compiler (`blockade-filters`)

Input: the text of one or more lists, plus options. Output: one compile unit.

```jsonc
{
  "dnr": [ /* declarativeNetRequest rules, ids assigned from options.idBase */ ],
  "map": [ "filter␟filter", "…" ],       // map[i] = source filter(s) of dnr[i], joined by U+001F
  "cosmetic": {
    "selectors": ["…"],                  // deduplicated selector table; everything below indexes into it
    "specific":   { "example.com": [0, 5], "google.*": [7] },
    "exceptions": { "example.com": [3] },             // #@#
    "genericLow": { "ad-banner": [12] },              // generics keyed by one class or id token
    "genericHigh": [44, 45],                          // generics that cannot be keyed
    "genericExceptions": [9],
    "procedural": { "example.com": [ /* parsed operator chains */ ] },
    "off": { "all": ["a.com"], "generic": ["b.com"], "specific": [] }   // from $elemhide / $generichide / $specifichide exceptions
  },
  "popup": [ { "priority": 10, "to": ["ads.example"], "text": "||ads.example^$popup", "src": "easylist:120" } ],   // section 22
  "urlskip": [ { "urlFilter": "||go.example/out?url=", "steps": ["?url"], "text": "…", "src": "ubo:88" } ],         // section 23
  "scriptlets":          { "example.com": [["set-constant", "foo", "true"]], "*": [] },
  "scriptletExceptions": { "example.com": [["set-constant", "foo", "true"]] },
  "report": {
    "lines": 0, "networkIn": 0, "rulesOut": 0, "regexOut": 0, "merged": 0, "cosmeticIn": 0, "scriptletIn": 0,
    "dropped": [ { "line": 120, "text": "…", "reason": "option-unsupported:cname" } ]
  }
}
```

Options: `idBase`, `priorityOffset` (0 for lists, 100 for user filters), `maxRules`, `maxRegex`, `maxUnsafe`, `trusted` (see section 16), `merge` (on for static rulesets, off for user filters so each line maps to one rule).

### Network filters to DNR

| Filter syntax | DNR output | Notes |
|---------------|-----------|-------|
| Pattern with `\|\|`, `\|`, `^`, `*` | `urlFilter`, passed through (lower-case unless `match-case`) | DNR uses the same anchors and separator. Reject non-ASCII (punycode hostnames first), and patterns DNR refuses such as a leading `\|\|*`. A pattern made only of `*`, `\|` and `^` matches every URL and means no `urlFilter`. |
| `\|\|host^` with no path | `requestDomains: [host]` | Mergeable: filters with the same options collapse into one rule with many domains. IPv4 hosts too (Chrome accepts IPs in domain lists). Hosts-file lines (`0.0.0.0 host`) and, as in uBO, a bare hostname or IP without options take the same route. |
| `/regex/` | `regexFilter` | A regex without metacharacters (`/AdServer/`) is a plain substring and becomes a `urlFilter`, saving regex budget. Otherwise first screened with the Rust `regex` crate (close to RE2, rejects lookaround). Final verdict: Chromium's `isRegexSupported()`. For static rulesets `scripts/validate-regex.mjs` runs it at build time in Playwright's Chromium; for user and subscribed lists it runs before adding. It also reports the memory limit. A static rule RE2 rejects would stop the whole extension from loading; one over the memory limit would vanish silently (section 2). Over-budget or unsupported: drop and report. |
| Type options (`script`, `image`, `css`, `xhr`, `frame`, `font`, `media`, `websocket`, `ping`, `object`, `other`, and `~` forms) | `resourceTypes` / `excludedResourceTypes` | No type option: omit both (all types except `main_frame`, which is also uBO's behaviour). |
| `document` / `doc` | `resourceTypes: ["main_frame"]` | |
| `all` | every type including `main_frame` | plus a popup rule (section 22) |
| `3p` / `1p` (and long forms) | `domainType` | |
| `domain=` / `from=` | `initiatorDomains` / `excludedInitiatorDomains`; for the `main_frame` part of a rule, `topDomains` / `excludedTopDomains` | `domain=` names the document a request belongs to. For a `main_frame` request that is the page being loaded, but `initiatorDomains` is the page navigated *from*; `topDomains` on `main_frame` is the destination (VERIFIED.md check 1). So a rule whose types include `main_frame` is split: `main_frame` with `topDomains`, the other types with `initiatorDomains`. Entity values (`example.*`): see "Entities" below. Bracketed IPv6 entries (`[::1]`) are kept. |
| `to=`, `denyallow=` | `requestDomains` / `excludedRequestDomains` | |
| `method=` | `requestMethods` / `excludedRequestMethods` | |
| `header=` | `responseHeaders` | |
| `match-case` | `isUrlFilterCaseSensitive: true` | |
| `important` | priority band (section 6) | |
| `badfilter` | removes the identical filter inside the compile unit | "Identical" compares the parsed filter, so option aliases and order do not matter (`$3p,badfilter` cancels `$third-party`). Across units: not supported in v1, reported. |
| `@@` exception | `allow`; with `document`, `allowAllRequests` on `main_frame` + `sub_frame` | |
| `redirect=name` | block (priority 10) plus `redirect.extensionPath: "/war/<file>"` (11) for the request types the resource fits | uBO's `redirect=` also blocks. Only names in the vendored resource table. A positive rank (`redirect=name:5`) puts the redirect one step higher (12); a finer order cannot be expressed. `@@…$redirect` is dropped. |
| `redirect-rule=name`, `@@…$redirect-rule` | redirects (11, 12) for what the same lists block; an exception gives blocks above them (13) | See "Redirect rules" below. |
| `removeparam=name` | Two rules with `redirect.transform.queryTransform.removeParams: [name]`: one with `urlFilter: "?name="`, one with `urlFilter: "&name="`, both `isUrlFilterCaseSensitive: true` | The condition must match **only while the parameter is present**; see rule 6 below and VERIFIED.md check 3. The filter's own pattern must then be expressed without `urlFilter`: empty, or `\|\|host^` turned into `requestDomains`. Any other pattern needs one `regexFilter` combining the pattern with `[?&]name=`, budget permitting; otherwise drop. Bare `removeparam` uses `transform.query: ""` with `urlFilter: "?"`. Without type options it applies to `main_frame`, `sub_frame`, `xmlhttprequest`. Literal names only. Regex and negated forms are dropped. |
| `csp=`, `permissions=` | `modifyHeaders`, append on `main_frame` + `sub_frame` responses | |
| `@@…$elemhide`, `$generichide`, `$specifichide` | none; goes to `cosmetic.off` | |
| `popup` | none; a popup rule (section 22) | `$popup` and the popup part of `$all`. A filter that also names request types (`$script,popup`) gives both: the network rule and the popup rule. |
| `urlskip=`, `@@…$urlskip` | none; a rule for tracking links (section 23) | |
| `popunder`, `strict1p`, `strict3p`, `replace=`, `urltransform=`, `ipaddress=`, `genericblock`, `cname`, `webrtc`, anything unknown | dropped and reported | A filter that also names a supported type (`$script,popunder`) keeps the supported part. |
| Block filter with no pattern and no positive domain list (`$script`, `$third-party`, `*$websocket,3p`) | dropped (`pattern-too-broad`) | It would apply to the whole web. Global modifiers (`$removeparam=utm_source`, `*$permissions=…`) are meant and are kept. |
| `!#if` preprocessor blocks | evaluated | True: `env_chromium`, `env_mv3`, `ext_ublock`, `ext_ubol` (uBO Lite filters, written for the same declarativeNetRequest limits), `cap_user_stylesheet`. Everything else is false. `!#include` is resolved by the fetcher before the compiler sees the text (section 21.2); a directive that still reaches the compiler is reported. |

Rules of conversion:

1. **Never broaden.** If a filter cannot be expressed exactly, drop it and report it. A dropped block filter blocks less; a broadened one breaks sites.
2. **Dropped exceptions are reported separately and prominently**, because a missing exception is a likely cause of breakage.
3. **Exceptions to modifier filters** (`@@…$removeparam`, `@@…$csp`) are resolved at compile time: cancel an identical filter, or add the exception's domains as exclusions to the filter it targets. A value-less exception (`@@||web.archive.org/*/http$removeparam`) that matches no single target becomes an `allow` one step above the modifier band (priority 26), limited to the modifier's request types. This is an approximation, counted in the report under `approximated`: it also lifts ordinary blocks for those requests. Dropping the exception would break the site it exists for. Anything else: drop and report.
4. **Merging** (static rulesets only): deduplicate; merge rules that differ only in one list-valued field (`requestDomains`, `initiatorDomains` or `resourceTypes`) into one rule with the union, dropping subdomains a parent already covers. Each such merge matches exactly what the separate rules matched. `map` keeps every source filter of a merged rule. In M1 this turns 124,445 network filters of the core lists into about 18,000 rules.
5. Output is deterministic: same input and options give byte-identical output. Sort before emitting.
6. **A redirect with a URL transform must never match its own output.** The redirected request is matched again. If the same rule matches it, the rule wins again as a no-op: no lower-priority rule is consulted, and blocks below it are silently disabled for every URL the rule matches (VERIFIED.md check 3). Write every transform rule's condition so that the transform's result no longer satisfies it.
7. **Every emitted rule must be valid in Chromium.** For static rulesets an invalid rule is not a dropped filter but a broken extension (section 2). The compiler validates what it can (ASCII, regex syntax, required fields, allowed header names), and the build adds two Chromium-side checks: `scripts/validate-regex.mjs`, and the end-to-end suite, which loads the built extension.

**Entities.** `domain=example.*` means the name `example` under any public suffix. Domain conditions have no wildcard, and the public suffix list has thousands of entries. So an entity becomes the name under each of 175 suffixes (`SUFFIXES` in `crates/blockade-filters/src/entities.rs`): the ones that occur at least three times under such names in the lists themselves. That is narrower than the filter and never wider; the report counts these filters under `approximated` as `entity-expanded` (282 in core). A negated entity (`domain=~example.*`) would become broader by leaving suffixes out, so that filter is dropped (`domain-negated-entity`). The same expansion serves `to=`, `denyallow=` and popup filters. Cosmetic filters and scriptlets match entities exactly and need no list.

**Redirect rules.** `$redirect-rule` means: if something blocks this request, answer with this resource instead of an error. declarativeNetRequest has no rule that depends on another, so the compiler (`redirect_rule.rs`) looks up the blocks of the same lists and writes a redirect whose condition is both conditions at once, the filter's and the block's.

- Where the two conditions cannot be combined exactly, there is no redirect and the request stays blocked. Nothing is redirected that was not blocked before: the property test checks this against the reference engine.
- A filter tied to an address (`||host/path$script,redirect-rule=…`) is combined with every block of that host, its parents and its subdomains.
- A filter without an address (`*$script,redirect-rule=noopjs,domain=site`) would need a copy of every blocked host (94,000 in core) for each resource. It is combined with the blocked hosts that an exception or a redirect of the same lists names: the ones whose absence is known to break pages. The report counts these filters as `redirect-rule-known-hosts` (311 in core).
- A filter that meets no block is dropped as `redirect-rule-no-block`: it would never do anything.
- `@@…$redirect-rule` becomes a block one step above the redirects, so the request is blocked as the exception wants.
- Blocks are looked up inside one compile unit. A `$redirect-rule` in the user's filters does not see the bundled lists' blocks.

With the lists of 2026-12-22 these two and `$urlskip` bring core from 20,915 to 21,729 rules and its dropped filters from 1,767 to 905.

### Cosmetic filters and scriptlets

Supported (parser: `crates/blockade-filters/src/cosmetic.rs`):
- `##sel` and `#@#sel`, with domain lists that use `~` negation and entities.
- `#?#` and uBO procedural operators (`:has-text`, `:upward`, `:matches-css`, `:matches-css-before/after`, `:matches-attr`, `:matches-path`, `:min-text-length`, `:xpath`, `:others`, `:watch-attr`).
- Action operators `:style()`, `:remove()`, `:remove-attr()` and `:remove-class()`.
- `##+js(name, args…)`, `#@#+js(…)` and `#@#+js()` (disables all scriptlets on those hosts).
- Network options `$elemhide`, `$generichide` and `$specifichide`, which become per-host cosmetic switches. This works only for hostname patterns or `domain=` lists; others are dropped.

Scriptlet arguments follow uBO:
- commas separate them;
- `\,` is a literal comma;
- an argument wrapped in matching quotes (`'…'`, `"…"`, `` `…` ``) may contain commas, and the quotes are removed.

Dropped and reported:
- AdGuard `#%#` and `#$#` syntax, and HTML filters (`##^`);
- generic procedural or action filters (as in uBO);
- `:style()` with `url(`, and selectors with braces outside parentheses;
- unusable domain entries such as regexes and `>>`. An unusable exclusion drops the whole filter rather than broadening it.

Identical filters from several lists are kept once.

Dropped and reported: HTML filters (`##^`), AdGuard `#%#` JavaScript rules, scriptlet names not in the vendored library, selectors that fail CSS validation.

### Analyzer (in `blockade-wasm`)

```ts
compile(text: string, options: CompileOptions): CompileUnit     // for runtime sources also `lines` (section 19.2)
validateFilter(line: string): { kind: "network" | "cosmetic" | "scriptlet" | "comment" | "invalid";
                                status: "ok" | "dropped"; reason?: string; preview?: object;
                                scope: string[] }                 // page hosts the filter is limited to; empty = all sites
class Analyzer {
  static fromFilters(text: string): Analyzer            // adblock::Engine built in debug mode
  static fromBytes(bytes: Uint8Array): Analyzer         // Engine::deserialize
  check(url: string, sourceUrl: string, type: string, method?: string):
    { blocked: boolean; filter?: string; exception?: string; important: boolean; redirect?: string }
  toBytes(): Uint8Array
}
```

## 6. Priorities, rule ids and budgets

All of this lives in `shared/priorities.ts`, `shared/ids.ts` and `shared/budgets.ts`, and nowhere else.

### Priority bands

| Priority | Rule | Why this position |
|----------|------|-------------------|
| 9 | tracking links: the redirect to the skip page, and the session `allow` for a link it could not read (section 23) | Below every block and strict blocking, so a blocked site is not left for the site its link names without asking. Also for the user's own filters. |
| 10 | list block | |
| 11 / 12 | list `redirect=`, `redirect-rule=` / the same with a positive rank | Must beat the plain block of the same request so the neutered resource is served. |
| 13 | list `@@…$redirect-rule` (a block) | Above the redirects it takes back, below the exceptions. |
| 20 | list exception (`allow`, `allowAllRequests`) | |
| 25 | list `removeparam`, `csp`, `permissions` | Above 20 so an ordinary exception does not switch them off. After a parameter is stripped the request is matched again, so blocks still apply. Safe only because removeparam rules never match their own output (section 5, rule 6); a `modifyHeaders` rule never stops a block. |
| 26 | list value-less modifier exception (`@@…$removeparam`, `@@…$csp`) | One step above 25 so it switches the modifier off (section 5, rule 3). |
| 30 / 31, 32 / 33 | list `important` block / redirect, ranked redirect / block of a redirect exception | Beats list exceptions. |
| +100 | the same steps from 10 to 33 for user filters (110 to 133) | D11. |
| 1000–2999 | firewall (section 7) | Overrides all filters. |
| 15 | strict blocking: list hosts (section 8) | Above list blocks, so a blocked navigation shows the warning page; below list exceptions. |
| 115 | strict blocking: the user's own hosts | The same step for user filters. |
| 117 | "Open it this time" on the warning page (session) | Above both strict steps, for one host in one tab. |
| 25 | privacy switch: tracking parameters (section 11) | The list modifier band, for the same reason: the rules require the parameter, so after the redirect the request is matched again. |
| 4000 | Full Blockade (section 11) | Above every filter and the firewall, so no exception can let a non-text request through. Below trusted sites and per-tab overrides, which stay exempt. |
| 4100 | privacy switch: pings and CSP reports (section 11) | Above every filter and the firewall; below trusted sites. |
| 4500 | the extension's own list downloads (`LIST_FETCH`, section 21.2) | Above every filter and the firewall, so no rule can stop the extension from updating its lists. Its condition (initiator: the extension) keeps it away from web pages. |
| 5000 | site switched off ("trusted site") | |
| 8000 | privacy switch: the `Sec-GPC` header (section 11) | A `modifyHeaders` rule is switched off by an `allow` at the same or a higher priority: above trusted sites, so GPC is sent there too; below per-tab overrides. |
| 9000 | per-tab overrides ("Pause on this tab"), Doctor probes (session rules) | |

### Dynamic rule ids

| Range | Owner |
|-------|-------|
| 1–999 | system rules: 1–9 Full Blockade, 10–19 list downloads, 20–79 strict blocking, 80–699 privacy switches, 700–999 tracking links |
| 1,000–9,999 | per-site switches |
| 10,000–99,999 | firewall |
| 100,000–199,999 | user filters |
| 200,000 + 50,000·k | subscribed list in slot k (k = 0…15) |
| 1,000,000 + 100,000·r | update of the bundled ruleset with index r in `rulesets/index.json` (section 21) |

Session rule ids: 1–4,999 tab overrides, 5,000–9,999 Doctor, 10,000–10,999 "Open it this time" (strict blocking), 11,000–11,999 links the skip page could not read (section 23). An id therefore identifies its owner, which the logger uses.

### Budget

Dynamic rules are allocated in a fixed order: system, site switches, firewall, user filters, updates of the bundled lists, then subscribed lists in the order the user arranged them. Default reservations: 350 / 1,000 / 2,000 / 5,000 / 4,000, with the rest (17,650) for subscribed lists. Of the system's rules, tracking links may use 200 (section 23), each of them a regex rule and an unsafe one. Bundled-list updates may use 200 regex and 500 unsafe rules; at the pace measured in section 21.1 that lasts about a year without a rebuild. Disabled static rules (at most 5,000, section 2) are used only by those updates. The same order applies to the 5,000 unsafe rules and the 1,000 regex rules, which leaves subscribed lists 3,180 and 240. Dynamic and session rules share the 1,000 regex rules (VERIFIED.md, "Link skipping"). When a list does not fit, it is cut at the boundary and every filter that was cut appears in its report as `reason: "over-budget"`. Within their 5,000 rules, user filters may use at most 300 regex rules and 1,000 unsafe rules (defaults in `budgets.ts`; the planner makes them visible). Runtime cosmetic data (section 19.3) has its own limit: 8 MB in `storage.session`, user filters first, then subscribed lists in their order; what does not fit is reported as `over-budget:cosmetic`.

Static rulesets (lists/catalog.json):
- `core`: uBO filters, EasyList and EasyPrivacy, on by default.
- `peter-lowe`: Peter Lowe's list, on by default. Separate because of its licence (section 16), and only one rule, since all its hostnames merge.
- `adguard-url-tracking`: off by default.

URLhaus is not bundled. Its online list is about 200,000 distinct URLs, one rule each, which does not fit the budget; malware domains are covered by uBO's badware list in `core`.

`core` must stay under 30,000 rules so it never depends on the shared pool. The build fails if it exceeds 28,000; the remedy is to move the last list in catalog order out of `core`. Every other bundled list is its own optional ruleset. Before enabling one, compare its rule count (from `rulesets/index.json`) with `getAvailableStaticRuleCount()` and its regex count with what is left of 1,000.

The regex rules of all **default-enabled** static rulesets together must stay under 1,000; the build fails otherwise. The browser would not report the problem: at install it silently leaves the ruleset that crosses the limit disabled. The reconciler also compares the rulesets it asked for with `getEnabledRulesets()`, after they have loaded, and reports any difference.

The planner (F4) is the dashboard view of these numbers: a bar per quota, a row per list with rules used, filters dropped and why, and drag-to-reorder for subscribed lists.

## 7. The per-site firewall (F1)

### Model

A rule is a line of four fields, in uBO's syntax:

```
<scope> <destination> <type> <action>
*            *              3p-script   block      # block third-party scripts everywhere
example.com  *              3p-script   noop       # …except on example.com, where lists decide
example.com  cdn.widgets.io *           allow      # and this host is always allowed there
```

- `scope`: `*` or a hostname (the site in the address bar; covers subdomains).
- `destination`: `*` or a hostname (covers subdomains). If the destination is a hostname, the type must be `*`.
- `type`: a party and a kind. Party: any, `1p`, `3p`. Kind: any, `script`, `frame`, `image`, `media`, `font`, `css`, `xhr`, `inline-script`. Written `*`, `3p`, `image`, `3p-script`, `1p-script`, `3p-frame` and so on. uBO's seven types are a subset, so uBO rule files import unchanged.
- `action`: `block`, `allow`, or `noop` (stop here; let the filter lists decide).

### Evaluation (the reference semantics)

```
decide(topHost, reqHost, party, kind):
  for d in [reqHost, parent(reqHost), …]:                 # most specific destination first
    for s in [topHost, parent(topHost), …, "*"]:          # then most specific scope
      if rule(s, d, any, any) exists: return its action
  for (p, k) in [(party, kind), (party, any), (any, kind), (any, any)]:
    for s in [topHost, parent(topHost), …, "*"]:
      if rule(s, "*", p, k) exists: return its action
  return none
```

`noop` and `none` both mean "the firewall has no opinion". This order is uBO's. Implement `decide` as plain code in `sw/firewall/reference.ts`; it is the oracle for the compiler's tests and is also used by the popup to colour the matrix.

### Compiling to DNR

Each `block` or `allow` rule becomes one or more DNR rules. `noop` rules emit nothing themselves.

Priority, where `L(x)` is the number of labels in a hostname (0 for `*`, capped at 15):

| Rule class | Priority |
|------------|----------|
| destination is a hostname | 2000 + 32·L(dest) + L(scope) |
| party and kind | 1600 + L(scope) |
| party only | 1400 + L(scope) |
| kind only | 1200 + L(scope) |
| any | 1000 + L(scope) |

Conditions:

| Rule part | DNR condition |
|-----------|---------------|
| scope `s` | `topDomains: [s]` |
| destination `d` | `requestDomains: [d]` |
| party under a scope `s` | 3p: `excludedRequestDomains: [site(s)]`; 1p: `requestDomains: [site(s)]`, where `site()` is the registrable domain (use `tldts`) |
| party under scope `*` | `domainType`. This is relative to the requesting frame, not the top-level site: a third-party frame loading from its own domain counts as first-party. Document the difference in the UI help. |
| kind | `resourceTypes`: `script`→`script`, `frame`→`sub_frame`, `image`→`image`, `media`→`media`, `font`→`font`, `css`→`stylesheet`, `xhr`→`xmlhttprequest`, `websocket`, `ping` |
| kind any | omit `resourceTypes` (firewall rules never match `main_frame`; blocking navigation is done with a `$document` user filter) |
| `inline-script` block | `modifyHeaders` appending a `content-security-policy` response header without `'unsafe-inline'` (uBO uses `script-src 'unsafe-eval' * blob: data:`), on `sub_frame` under `topDomains` and on `main_frame` under `requestDomains`. `allow` is treated as `noop` for this kind. |

**`noop` is a carve-out, computed at compile time.** DNR has no "skip to lower-priority rules" action, and an `allow` rule would also defeat the filter lists. So for every `noop` rule N and every `block`/`allow` rule R that `decide` would consult after N and whose match region overlaps N's, subtract N's region from R. A region is a box over three axes (top site, destination, kind), so the subtraction yields at most three rules:

1. R outside N's scope: add N's scope to `excludedTopDomains` (empty if N's scope is `*`).
2. R inside N's scope but outside N's destination or party: restrict to N's scope, exclude N's destination (`excludedRequestDomains`, or the opposite party).
3. R inside N's scope and destination but outside N's kinds: restrict to both, with `resourceTypes` = R's types minus N's.

Drop empty pieces. Repeat for each overlapping `noop`.

**The test that defines correctness:** a property-based test (fast-check) generates random rule sets and random requests, and asserts that evaluating the compiled DNR rules with a small TypeScript DNR evaluator gives the same answer as `decide`. Requests in the test use initiator = top site, which is where `domainType` and the top-relative party agree.

### Temporary and permanent rules

Two rule sets, as in uBO: `firewall.permanent` and `tmp.firewall`, both in `storage.local` (`shared/firewallStore.ts`). Keys starting with `tmp.` are removed at every browser start (section 19.1 explains why this is not `storage.session`). The first edit in the popup copies the permanent set into the temporary one, and edits go there; while it exists, it is the set in force, so a rule the user removes is removed too. "Save" copies it to the permanent set (rules with an expiry are not saved); "Revert" drops it. The set in force is compiled as a whole into dynamic rules 10,000–99,999 (`sw/firewall/compile.ts`) and swapped in with one `updateDynamicRules` call; more than 2,000 rules is an error the reconciler reports. On browser start the temporary set is gone, and the reconciler recompiles from the permanent set. (Until M5 this paragraph said "overridden cell by cell"; a full copy, as uBO keeps it, also covers deletions.)

A temporary rule may carry `expiresAt`. The reconciler keeps an alarm, `hz-firewall`, at the earliest expiry; when it fires, expired rules are removed from both sets and the change triggers a recompile. This gives "allow this site for 15 minutes" (a temporary `<site> * * allow`).

As built (M5): `sw/firewall/model.ts` (rules, uBO syntax, `parseRules` for "My rules", which reports switches and `behind-the-scene` lines it cannot take), `reference.ts` (`decide`), `compile.ts` (regions as boxes over top site, destination, party and request types; a noop is subtracted from every lower-precedence rule it overlaps, leaving at most four pieces), `dnrEval.ts` (the test's evaluator). The property test (`extension/test/unit/firewall.test.ts`) runs 10,000 seeded random cases. Party under a concrete scope uses the scope's registrable domain from `tldts`; a scope that is itself a public suffix is not handled specially. The popup's matrix ("Firewall…") gets the page's hostnames from resource timing entries and element URLs in every frame; the background observer adds its own once it exists (M6).

## 8. Content side: cosmetic filtering and scriptlets

### Layers and per-site switches

Each site (a hostname, inheriting from its parent domains, then from the global default) has four switches:

| Switch | Off means |
|--------|-----------|
| `network` | Trusted site. One rule pair at priority 5000: `allowAllRequests` on `main_frame` with `requestDomains: [sites…]`, and `allow` with `topDomains: [sites…]`. |
| `cosmetic` | No specific or procedural cosmetic filters. |
| `generic` | No generic cosmetic filters. |
| `scriptlets` | No scriptlet injection. |

The popup slider is a preset over these: **Off** (all off), **Basic** (network only), **Standard** (network, cosmetic, scriptlets), **Complete** (all four; the default). The dashboard exposes the individual switches. The firewall of section 7 is separate and applies in every mode except Off. Full Blockade (section 11) is separate from these presets too: it is a global text-only mode, not a filtering level. (The top preset was called "Full" until v1.5; it was renamed so that it cannot be confused with Full Blockade.)

How the switches are applied (`shared/modes.ts`, `layerScope()` in `sw/desired.ts`):
- A site entry stores only what differs from the default mode; a host takes the entry of its nearest parent domain. The global default is Basic, Standard or Complete (when unset); Off exists per site only, as `network: false`.
- **Why Complete is the default** (since 2026-12-27; Standard before). Without the generic layer, blocked ads leave empty boxes on sites the lists have no own rules for, and the annoyance lists (section 20) work only in part. The price is some script time per frame, one stylesheet message from every document (each has the unkeyed generic selectors, so the worker wakes for pages that Standard would leave alone; no paint waits for it), both in VERIFIED.md, "The default mode", and a higher chance that something wanted is hidden; the slider, "Show hidden" (19.9) and the Doctor (section 10) undo that per site. An unset default follows the built-in one, so installs that never chose a mode moved to Complete with the update, as does a profile saved without a mode. A mode the user chose is kept.
- `network` off: a trusted site. It gets no content scripts at all (`excludeMatches` on every registration) and the rule pair above.
- `cosmetic`, `generic`, `scriptlets`: each list layer is its own set of registrations (hostname buckets, `hz-generic-<ruleset>`, `hz-scriptlets-*` and the user scripts of updated lists, 21.4). With the layer on in the default mode, sites that switch it off are excluded; with it off, the registration runs only on sites that switch it on.
- The cosmetic runtime (`hz-cosmetic`) runs on every page that is not trusted, whatever the layers: it applies the user's own filters, which follow every mode except Off (D11: the user wrote them), and it records right-clicks for the picker. For list data that reaches it at runtime (updates, 21.4) it reads the switches from the record `cs:switches` in `storage.session`: `{ d: { cosmetic, generic }, s: { <site>: { cosmetic?, generic? } } }`.
- The popup's slider writes the site entry for a preset; choosing the default removes it. The dashboard's Sites tab lists the entries with Reset, and sets the default mode.

### Registered content scripts

| Id | World | Run at | Files | Applies to |
|----|-------|--------|-------|------------|
| `hz-scriptlets-main` | MAIN | `document_start` | `scriptlets/main/begin.js`, then one file per enabled ruleset, then `scriptlets/main/end.js` | the hostnames those rulesets have scriptlets for; `<all_urls>` if any has generic or entity (`example.*`) ones |
| `hz-scriptlets-isolated` | ISOLATED | `document_start` | the same for the scriptlets uBO marks as isolated-world (e.g. `remove-node-text`) | as above |
| `hz-cosmetic` | ISOLATED | `document_start` | `content/cosmetic.js` (the runtime) | all sites |
| `hz-cosmetic-<ruleset>-<n>` | ISOLATED | `document_start` | one hostname bucket of specific cosmetic filters | the bucket's hostnames; bucket 0 of each ruleset (entities, the lists' `$elemhide`/`$specifichide` switches) on all sites |

All use `allFrames: true` and `matchOriginAsFallback: true`, and exclude trusted sites. The reconciler recomputes them (`desiredContentScripts()` in `sw/desired.ts`, a pure function) whenever the enabled rulesets or the sites change, and diffs them against `getRegisteredContentScripts()`. A match pattern that cannot express a hostname makes that registration `<all_urls>`, because Chrome rejects a registration with an invalid pattern.

File generation: the Rust CLI emits `rulesets/content/<id>.json` (parsed, validated cosmetic and scriptlet filters). `extension/build.mjs` turns it into files with two generators:

- **`extension/scriptlets.mjs`**, modelled on uBlock Origin Lite's build:
  - The scriptlet functions are uBO's own (`extension/vendor/ubo/js/resources/`, vendored unchanged by `scripts/vendor-ubo.mjs` at a recorded commit), read from uBO's registry at build time.
  - Redirect-resource scripts (`war/*.js`) can also be injected as scriptlets (`##+js(noeval)`), as in uBO Lite.
  - Per world, `begin.js` declares every function any ruleset uses and stores them, with the document's hostname keys, under a random secret key on `self`. Each ruleset file holds `{ args, lists, hosts }` (hostname key → call references; a negative reference excepts a call, `0` disables all) and runs the matching calls. `end.js` deletes the secret key.
  - All three run synchronously at `document_start` before any page script, and nothing is left on `window` (tested).
  - `trusted-*` scriptlets need a trusted source; unknown names are reported by the build.
- **`extension/content.mjs`**: specific cosmetic filters are grouped by hostname into buckets of about 400 hostnames, so a page loads only the selectors that can apply to it (the core lists give 25 buckets, 740 KB in total). This departs from the earlier plan of one data file per ruleset on every page, which would have meant parsing about 1.5 MB in every frame. Each bucket pushes `{ r, s, h, off? }` into `self.hzCosmetic.q` (the isolated world, invisible to the page), and the runtime drains the queue whichever loads first.
- Generic cosmetic filters (`##.ad-banner`; 13,955 in core after includes) go into one more file per ruleset, `cosmetic/<id>/generic.js`, registered where the generic layer is on (the Complete mode). Each is keyed by the class or id token its selector starts with, after an optional tag (13,409 in core), or else is "high" (546, mostly attribute selectors). Generic exceptions without hosts cancel their filter at build time; `~host` exclusions become exceptions of that ruleset on that host; the list's `$generichide` hosts are carried in the file.

### `cosmetic.js`

1. Build the lookup keys for `location.hostname`: the hostname, each parent domain, and entity forms obtained by replacing trailing labels with `*` (`www.google.co.uk` gives `www.google.co.*`, `www.google.*`, `google.co.*`, `google.*`). No public-suffix list is needed.
2. Collect selectors for those keys from the packaged data, remove exceptions, honour `cosmetic.off`.
3. **Apply them at once, synchronously.** Build a `CSSStyleSheet` in the isolated world and add it to `document.adoptedStyleSheets`. This provisional sheet is in effect before first paint (measured: about 1.5 ms after `document_start`). The page can see and remove it.
4. Read runtime data (user filters, subscribed lists) with one `chrome.storage.session.get` for the keys `cs:<key>` (section 19.3); no worker is involved unless the data has not been filled in yet. Add those selectors to the provisional sheet, and take out what the user's exceptions cancel.
5. Send the full CSS to the service worker in one message. The worker calls `scripting.insertCSS` with `origin: "USER"` for the sender's document (`documentIds: [sender.documentId]`; until M6 it was the sender's tab and frame, and a worker woken by the message could answer after the tab had moved on, putting the old page's sheet into the new one); the handler is stateless. When the worker confirms, remove the provisional sheet. One message is under way at a time (since 0.3.0): the worker handles messages side by side, so on a slow computer the second could remove the first sheet before it was inserted, and a filter the user had excepted stayed in force on that page.
   - A user-origin sheet cannot be overridden by page CSS.
   - Page scripts cannot see it.
   - The page's CSP does not apply to it.
6. Run procedural filters with a MutationObserver; hide matches through the same two-step path (by a generated attribute selector).
   - Operators supported (`src/content/procedural.ts`): `:has-text`, `:has` and `:not` with procedural arguments, `:upward`, `:nth-ancestor`, `:matches-css(-before/-after)`, `:min-text-length`, `:matches-attr`, `:matches-path`, `:matches-media`, `:xpath`, `:spath`, `:watch-attr`.
   - Actions supported: `:remove()`, `:style()`, `:remove-attr()`, `:remove-class()`.
   - A filter using anything else (`:others`, `:matches-prop`, `:shadow`) is skipped.
   - Native `:has()` stays plain CSS.
   - Each selector is its own CSS rule, so an invalid one drops only itself.

Why two sheets: through the worker alone, the CSS arrives about 15 ms after `document_start` when the worker is awake. When it is asleep, which is the usual state for the first page after 30 seconds idle, it takes 200 to 400 ms and lands after first paint (VERIFIED.md check 10). The provisional sheet covers that gap; the user-origin sheet is the durable one.

Generic filters are applied by the same runtime, once a generic file has arrived: it collects class and id tokens from the DOM (a scan, then a MutationObserver on children and on `class` and `id`), and applies a ruleset's keyed entries for the tokens seen plus its high entries, through the same two-sheet path, minus that ruleset's exceptions for the page's hostname keys. A list's `$elemhide` turns off all its hiding on a host; `$specifichide` only its site-specific part, so its generic filters still apply there.

### Strict blocking

A list filter that blocks a whole host without type options (`||host^`, a hosts-file line) also stops navigation to that host, with a warning page, as in uBlock Origin (and uBO Lite, where it is on by default). Without it, such a host stays reachable as a page: rules without `resourceTypes` never match `main_frame` (section 2).
- **Hosts.** A plain host-blocking rule is a `block` at a list or user block priority whose only condition is `requestDomains` (`shared/strict.ts`). The build writes each ruleset's hosts to `rulesets/strict/<id>.json` (92,959 for core); an applied update carries its own list (21.4); the user's own come from their compile unit.
- **Rules.** The redirect needs the extension's id in a `regexSubstitution`, so the rules are dynamic, written by the reconciler: per enabled ruleset one rule, `redirect` to `ui/strict/index.html?r=<ruleset>#<blocked URL>` with `regexFilter: "^https?://.*$"`, the hosts as `requestDomains`, `resourceTypes: ["main_frame"]`, priority `STRICT` (15): above list blocks, so a blocked navigation shows the page rather than an error, below list exceptions (20), so `@@…$document` still lets the page load. The user's own hosts: one more rule at `USER_OFFSET + STRICT` (115). Ids: `SYSTEM_RULES.STRICT` (20–79): 20 for the user's rule, then one per enabled ruleset by its position among the enabled ones (Chrome enables at most 50). Chrome accepts the 93,000-host rule.
- **The page** (`ui/strict/`, web accessible) names the host and the list, and offers Go back, "Open it this time" and "Don't warn me again about this site". Its buttons act only for a trusted click in a top-level page. When the blocked address is a tracking link whose destination can be read (section 23), the page says where the link leads and offers "Go straight to …".
- **Private windows:** the browser does not open an extension's pages there (the manifest's default "spanning" mode), so a blocked site shows the browser's own error page instead of the warning. It stays blocked.
- **Open it this time:** a `tmp.strict.proceed` entry `{ tabId, host }`, which the reconciler turns into a session rule `allow` for that host's `main_frame` in that tab at `STRICT_PROCEED` (117), ids `SESSION.STRICT_PROCEED`. It goes when the tab closes. The list's other rules still apply to what the page loads.
- **Don't warn me again:** the host joins `settings.strictExempt`, which every strict rule excludes. The Sites tab lists them, and switches strict blocking off as a whole (`settings.strictBlocking`).

### Scriptlets from runtime sources (D8)

When `chrome.userScripts` is available, the reconciler registers one user script per hostname group: code = the bundled scriptlet source (from a packaged name-to-source table) followed by its invocations, `world: "MAIN"`, `runAt: "document_start"`, `allFrames: true`.

The same mechanism handles scriptlet exceptions against bundled lists: for a site with `#@#+js()` exceptions, exclude the site from `hz-scriptlets-*` and register a user script holding the bundled set minus the exceptions. Without `userScripts`, the only granularity is the per-site `scriptlets` switch, and the UI says so.

### Picker and zapper

Injected on demand into the active tab with `scripting.executeScript`. The overlay UI lives in a closed shadow root. The zapper removes elements for the life of the page. The picker proposes selectors from specific to general, previews the match count live, and saves the chosen one as a user filter (`host##selector`), which goes through the normal user-filter pipeline. A third tool, reveal, shows what is hidden. Section 19 is the full design: how a tool starts (popup, right-click menu, shortcut), the overlay, each tool, and the rules for messages from content scripts.

## 9. Explainability (F2, F5)

### Logger

An extension page, also usable in the side panel. On first open it requests the optional `webRequest` permission. The page itself registers the `webRequest` listeners (`onBeforeRequest`, `onBeforeRedirect`, `onCompleted`, `onErrorOccurred`), so the service worker is not involved and there is no cost when the logger is closed.

One row per request: time, tab, frame, type, method, URL, initiator, outcome (allowed, blocked, redirected, modified), and the rule responsible. Filters by tab, outcome, type, text. Row actions: "create exception", "block this", "open in URL tester".

Attribution has three tiers; the UI labels which one produced each answer:

1. **Exact, unpacked builds.** `onRuleMatchedDebug` gives the request and the rule. `rulesetId` + `ruleId` index into `rulesets/map/<id>.txt.gz` (line N = rule N; gzip, read with `DecompressionStream`); dynamic ids resolve by owner range to the firewall rule, user filter line, a subscribed list's stored map, or the map of a bundled-list update (21.3). A merged rule's entry holds several filters: pick the one whose hostname matches the request URL.
2. **Exact rule, packed builds.** `getMatchedRules({ tabId, minTimeStamp })` gives rule ids and timestamps per tab, without URLs. Pair them with requests by tab and time. Call it on user actions (exempt from the quota) and otherwise at most once every 30 seconds.
3. **Predicted.** The Analyzer (adblock-rust, in a Web Worker of the logger page) checks the request against the filter text of the enabled lists and returns the matching filter. Mark it "predicted": DNR conversion is not perfectly faithful to filter semantics, so when the predicted outcome disagrees with the observed one, show both. That disagreement is itself useful, since it points at a conversion gap.

The Analyzer's input is the source-map text, which is exactly the set of network filters that were compiled. Building an engine for the core lists takes about 0.7 s in WASM. Its snapshot (about 14 MB) loads in about 15 ms and keeps the filter text. So cache `toBytes()` in IndexedDB under a hash of the enabled lists.

The toolbar badge uses `setExtensionActionOptions({ displayActionCountAsBadgeText: true })`, which counts blocked requests per tab with no extension code running.

**As built (M6).**
- Files: `ui/logger/` (`main.tsx` the page, `resolve.ts` the source-map lookup, `analyzer.ts` the Web Worker, `analyzerClient.ts` its page side, `boot.ts`), `shared/attribution.ts` (owners by id range, merged-rule choice, tier-2 pairing; pure, unit-tested), `shared/journal.ts`, `sw/observer.ts`, `ui/dashboard/tools.tsx`.
- The page opens in a tab from the popup's "Logger" or the dashboard's Tools tab; the click asks for `webRequest` first (no prompt). Opened any other way, it shows tier-1 rows at once and a "Record all requests" button. When it closes it gives the permission back (`permissions.remove` on `pagehide`), unless the journal is "always" (section 12, rule 3). The side panel comes with the Doctor (M7).
- Tier 1 needs no pairing: `onRuleMatchedDebug`'s `request.requestId` is the `webRequest` request id (checked in the e2e test: one row per request).
- Tier 2 pairs `getMatchedRules` entries with finished requests of the same tab within 3 s, preferring a rule whose action fits the outcome and whose filter's hostname covers the URL, then the nearest in time. The logger calls it on "Match rules now" and every 30 s, only where tier 1 is missing.
- Tier 3 is computed for every finished request. It is shown when there is no exact answer, and next to an exact answer from a filter list when it disagrees ("disagrees"). A block by the firewall, a site switch or another non-list rule is not a disagreement: the filter text cannot know it.
- Dynamic ids resolve through the owner ranges: firewall ids by compiling the rules in force again (`compileFirewallWithSources` gives each DNR rule its firewall rules, and the result is checked against the browser's rule with that id); the user's filters, subscriptions and list updates by their compile unit's `map`, which subscription and update units now keep (their `FORMAT` went up, so stored units are compiled again once).
- The Analyzer's input is the source-map text of what is in force: the enabled static rulesets without their disabled rules, and the compile units of the user's filters, the enabled subscriptions and the list updates in force. The cache key is a hash of the reconciler's last status (which records `build.json` and the desired-state hash), so a cached open needs one storage read; only a miss gathers the inputs. The snapshot is stored as a Blob (a stored `Uint8Array` took twice as long to read back in the worker).
- So that a cached open is fast, `boot.js` (a classic script in the page's head) starts the worker and asks for the engine before the page's own script runs, and the worker reads the snapshot and instantiates the WASM module at once, in parallel. Measured in the test build (core, Peter Lowe and the test rulesets, 11.6 MB snapshot): built 320 to 350 ms, cached 50 to 60 ms from the logger's first script (VERIFIED.md, "M6 findings").

### URL tester

A dashboard tool: enter a URL, a page URL and a type; see the Analyzer's verdict and filter, the DNR rules that `blockade-dnr`'s matcher says would apply, and (unpacked builds) the browser's own `testMatchOutcome`.

As built: in the dashboard's Tools tab (`#tools?url=…&page=…&type=…` fills it in; the logger's "Test" opens it so). The matcher runs in the Analyzer's worker as `dnrTest` (`blockade-wasm`) over every rule in force, renumbered: the enabled static rulesets without disabled rules, the dynamic and the session rules. A cheap pre-filter (the urlFilter's longest literal and `requestDomains`) keeps it from compiling a regex for each of 20,000 rules. Every rule it names is resolved through the logger's source-map lookup.

### Traffic journal and dry run (F5)

Opt-in. While the logger is open, or permanently if the user enables the background observer (section 12), request tuples (URL, page URL, type, outcome) go into an IndexedDB ring buffer of the last 5,000 requests.

"Try this list" builds an Analyzer from a candidate list's text and replays the journal: requests it would block, grouped by site and by filter, with likely-breakage hints (first-party scripts, XHR, documents). Nothing is enabled until the user confirms.

As built (M6): the setting `journal` is `off` (default), `logger` or `always` (Tools tab). The journal is slots 0 to 4,999 plus a counter, written in one transaction (`shared/journal.ts`), so two writers cannot take the same slot. The page URL is the initiator (webRequest gives no document URL), or the URL itself for documents. "Always" is the background observer: `sw/observer.ts` records `onCompleted`, `onErrorOccurred` (blocked when `net::ERR_BLOCKED_BY_CLIENT`) and redirects to the extension's own resources. The popup's firewall matrix adds the hosts the journal has for the page now open in the tab (its requests since the last `main_frame`), which covers blocked requests that neither elements nor resource timing name. "Try this list" takes pasted text or fetches a URL; confirming subscribes to the URL, or adds pasted text to My filters.

## 10. Breakage Doctor (F3)

A wizard for "this page is broken; which rule did it?". It runs in the side panel where `chrome.sidePanel` exists, otherwise in a small popup window, because it must stay open across reloads of the tab.

1. **Confirm the blocker is the cause.** Add a session rule `allow` for this tab (`tabIds`, priority 9000) and suppress cosmetic injection for the tab. Reload. Ask "does the page work now?". If no: stop, it is not us.
2. **Find the layer.** Re-enable layers one at a time (network, cosmetic, scriptlets), reloading and asking each time.
3. **Collect suspects.** Network layer: `getMatchedRules` for the tab after a clean reload, typically 5 to 50 rules. Cosmetic layer: `cosmetic.js` reports which selectors matched at least one element.
4. **Bisect.** Neutralise half of the suspects for this tab only, reload, ask. Network rule: a session rule with the same condition, action `allow`, `tabIds: [tab]`, priority 9000. Cosmetic selector: the worker's CSS handler filters it out for a tab listed under a `tmp.` key. Halve until one suspect remains, then confirm by neutralising only that one.
5. **Offer the fix.** Show the filter and its list. Offer: add the matching exception to user filters (`@@…` or `#@#…`), scoped to this site; copy a ready-made report for the list maintainers.

A neutralising `allow` also switches off any other lower-priority rule with the same condition; that does not harm the bisection, and the final confirmation step catches a wrong conclusion. Scriptlets can be bisected only when `userScripts` is available (section 8); otherwise the Doctor stops at "the scriptlet layer", lists the scriptlets that apply, and offers the per-site switch.

All Doctor state is in `storage.local` under `tmp.doctor:<tabId>` (section 19.1) and is removed when the wizard closes or the tab goes away.

**As built (M7).** `shared/doctor.ts` (the bisection and what a probe means; unit-tested, among others for every suspect count up to 64 and every culprit position), `ui/doctor/` (the page), `ui/openDoctor.ts`, and the reconciler, which applies the probes like any other state. Changes from the text above:
- **The probes go through the reconciler** (storage is the source of truth): the page writes `tmp.doctor:<tabId>`, waits for the reconciler's status, then reloads the tab with `bypassCache`. A `tmp.doctor:` key changing triggers a run; the run drops states whose tab is gone, and `tabs.onRemoved` removes the key.
- **Cosmetic and scriptlet probes are per host, not per tab.** Content scripts cannot be told apart by tab, and the worker's stylesheet handler comes after first paint and cannot neutralise procedural filters. So "all off" adds `off: ['all']` to the host's runtime cosmetic record (all hiding, the user's own filters included, as `@@||host^$elemhide` would) and switches the host's scriptlet layer off in the site switches the content-script registration sees (`doctorSites`, not the `sites` key). A neutralised cosmetic filter is an exception in the host's record, as a user's `#@#`. Other tabs on the same host see the probe while the Doctor runs; the intro says so. Network probes stay per tab (`tabIds`).
- **Fewer reloads.** Suspects are collected from the page as it is when the Doctor starts (the broken load): `getMatchedRules` for the tab from the Start click (no quota), `applied()` of the cosmetic script in every frame (filters with at least one element), and the scriptlet layer as one suspect when a registered scriptlet set covers the page. Step 1 switches everything off; then the bisection runs over all suspects at once (scriptlets, then cosmetic filters, then rules, so halves tend to split along layers), instead of first finding the layer. At most 1 + ceil(log2 n) + 1 reloads: 7 for up to 32 suspects. The last step is skipped when the last probe already neutralised only the culprit.
- **Scriptlets are one suspect**, also where user scripts are available: bisecting single scriptlets would mean generating a script set per probe. The fix offered is the per-site switch.
- **The fix**: for a filter from a list, the user's filters or a subscription, its exception on this site (`@@` + pattern and options, `domain=<host>`, without `domain=`, `redirect=` and `important`; one line per filter of a merged rule); for a firewall rule, `<host> <dest> <type> noop`; for a cosmetic filter, `<host>#@#<filter>`; the extension's own rules (site switches, Full Blockade, strict blocking) get an explanation instead. "Copy a report" puts page, filter, list and line, and versions on the clipboard.
- The popup's "Doctor" opens the side panel for the tab (`sidePanel.setOptions` and `open` from the click), or a small window where there is no side panel.

## 11. Other controls (F6, F7)

- **Full Blockade (text-only mode).** One global switch, `settings.blockade`, off by default. Pages load their document and its stylesheets, and nothing else: no images, media, fonts, scripts, frames, third-party fetch/XHR, WebSocket or beacons. For slow or metered connections and for reading without clutter. It cuts tracking down but does not end it: the document and stylesheet requests still reach their servers, with cookies, as in normal browsing.
  - Four dynamic system rules (ids 1 to 4) at priority 4000, written by the reconciler (`blockadeRules()` in `sw/desired.ts`). Rules 1 to 3 carry `excludedInitiatorDomains: [<extension id>]`, so the extension's own requests (subscribed list updates, M4) still go out. Rule 4 does not: a page the extension opens in a tab is an ordinary page and stays text-only.
    1. `block` with `excludedResourceTypes: ["main_frame", "stylesheet", "xmlhttprequest"]`, so request types the browser adds later are blocked too.
    2. `block` for `xmlhttprequest` with `domainType: "thirdParty"`.
    3. `block` for `main_frame` and `xmlhttprequest` whose `content-type` is image, video, audio, font, JavaScript or WebAssembly (a `responseHeaders` condition). This stops such files opened directly in a tab and what a site's service worker fetches for its pages. It is a list of types, not a test for text: PDFs, downloads (`application/octet-stream`) and responses with a missing or wrong content type pass. Blocking downloads was left out on purpose; a download is something the user starts. Response-header rules act when the headers arrive, so such a request has reached its server and part of the body may already be on its way; none of it is delivered.
    4. `modifyHeaders` appending `Content-Security-Policy: default-src 'none'; script-src 'none'; style-src * data: blob: 'unsafe-inline'; img-src data:; font-src data:` to every `main_frame` response. The page then asks for nothing but stylesheets and runs no script, inline ones included. It also applies to a document served from the HTTP cache.
  - Why first-party fetch/XHR is not simply blocked: a site's own service worker fetches the site's pages as `xmlhttprequest` with no tab, so blocking it leaves such sites without their text (`net::ERR_FAILED`). Telling the worker's requests apart by tab would need `tabIds`, which Chrome supports only in session rules, and those are lost at each restart. In a page, fetch/XHR needs a script, which rule 4 stops.
  - Pages a site's service worker delivers never pass the browser as `main_frame` responses, so they do not get rule 4's CSP: their inline scripts run, and their first-party requests reach the server. Rules 2 and 3 still keep everything but text and first-party stylesheets from loading there. Whatever such a worker already holds in its own cache (Cache Storage) it serves with no request at all: those pages, images and scripts show and run, and nothing is transferred.
  - Stylesheets stay: they are text, and without them many pages show hidden menus and full-size inline icons. The fonts and images a stylesheet refers to are still blocked, because they are requests of their own types.
  - Trusted sites (priority 5000) and per-tab overrides (9000) are exempt: the way out for a site that needs scripts. Every filter and the firewall rank below it, so no exception lets a non-text request through.
  - Content scripts keep running, so cosmetic filtering still hides empty ad boxes. Content already inside the document (inline SVG, `data:` images and fonts) still shows; it costs no extra transfer. Text files and JSON opened in a tab load.
  - Limits: the browser still counts scripting as on, so `<noscript>` content does not show, and pages that build their text with JavaScript stay empty (trust the site, or turn the mode off). Switching JavaScript off for real would need the `contentSettings` permission and its install warning (section 15), so it is not used. Pages already open keep what they loaded until they are reloaded; pages restored from the back/forward cache are expected to as well (not tested).
  - Shown to the user: the popup has the switch, and offers "Reload page to apply" only after the reconciler has applied the change without an error (otherwise it says the change could not be applied); the dashboard shows a banner with "Turn off" while it is on, then a reminder to reload open pages, or that the change failed; the toolbar badge turns red and the tooltip names the mode. The reconciler sets badge colour and title on every run.
- **Pause on this tab.** Session rule `allow` with `tabIds` at priority 9000, plus the tab id under `tmp.tabs.paused` so the CSS handler skips it. Packaged scriptlets still run until the tab is reloaded with the site's `scriptlets` switch off; say so in the tooltip.
- **Timed rules.** Any site switch or firewall rule can carry `expiresAt`.
- **Profiles.** A profile is a named snapshot of: enabled rulesets, the global default mode, privacy switches, and the global (`*` scope) firewall rules. Per-site settings are shared by all profiles. Activating a profile writes the snapshot into the configuration; the reconciler does the rest.
- **Schedules.** `chrome.alarms` activates a profile at set times ("Focus: weekdays 9 to 17").
- **Privacy switches.** Each is a small static ruleset or a few system rules: strip tracking parameters; send Global Privacy Control (`Sec-GPC: 1` request header, plus a packaged MAIN-world script defining `navigator.globalPrivacyControl`); block `ping` and CSP-report requests.
- **Config as text.** Export and import one JSON file (`version`, settings, sites, firewall rules as text lines, user filters as text, subscriptions, profiles). Import validates everything and shows a diff before applying. Also: import of a uBO backup's "My filters" and "My rules".
- **Managed settings.** A `storage.managed` schema so an administrator can preset or lock lists and switches.

**As built (M8).**
- **Privacy switches** (`settings.privacy`, Privacy tab; `sw/privacy.ts`): system rules in `SYSTEM_RULES.PRIVACY`. Tracking parameters: 25 literal names (utm_*, fbclid, gclid, msclkid and other click ids), two rules each in the removeparam encoding of section 5 (`?name=` and `&name=`, case-sensitive), on `main_frame` and `sub_frame`, priority 25. GPC: one `modifyHeaders` rule setting `Sec-GPC: 1` on every request type, the main frame included (a rule without `resourceTypes` leaves it out), priority 8000; and `hz-gpc`, a MAIN-world content script at `document_start` in every frame that defines `Navigator.prototype.globalPrivacyControl`, registered everywhere, trusted sites included, since it blocks nothing. Pings: one `block` for `ping` and `csp_report` at 4100 (`navigator.sendBeacon` is a `ping` too).
- **Pause on this tab** (popup; `sw/pause.ts`): tab ids under `tmp.tabs.paused`; the reconciler gives each a session `allow` for every type at 9000 (`SESSION.TAB_OVERRIDES`), and the stylesheet handler inserts no hiding for a paused tab. The tab's id leaves the list when the tab closes. Packaged scriptlets still run (the tooltip says so).
- **Timed rules**: built for the firewall (M5, "Allow this site for 15 minutes"); site switches have no `expiresAt` yet.
- **Profiles** (`profiles`, Profiles tab; `shared/profiles.ts`): `{ id, name, enabledRulesets?, mode?, privacy?, firewall: string[] }`, the firewall as text lines of the `*`-scope rules. "Save the current settings as a profile" takes a snapshot; activating writes the settings fields (an absent one is removed, so a profile without lists means the defaults), replaces the permanent `*`-scope firewall rules, drops the temporary set, and records `settings.activeProfile`.
- **Schedules** (`schedules`: `{ items: [{ id, profile, days, from, to }], otherwise? }`): a window on the given weekdays between two local times ("HH:MM" or "HH:MM:SS"; a window past midnight belongs to the day it starts on). The profile wanted is the first open window's, else `otherwise`. The reconciler keeps the alarm `hz-schedule` at the next window boundary; the alarm, the browser start and a change of the schedules run `runSchedule()`, which activates the wanted profile if it is not the active one. A profile activated by hand stays until the next boundary.
- **Config as text** (Backup tab; `shared/configText.ts`): `{ format: "blockade-config", version: 1, settings, sites, firewall: lines, userFilters: text, subscriptions: [{ url, enabled, trusted }], profiles, schedules }`. Import checks every field (unknown settings, bad hosts, rules, URLs, schedules naming missing profiles are left out and listed), shows the changes per section, and on "Apply" replaces every section in one write under the configuration lock; subscriptions get slots in file order, and their texts are fetched afterwards. A file from a newer version is refused.
- **uBO backup**: recognised by its keys (`userFilters`, `dynamicFilteringString`, `selectedFilterLists`). Its filters are appended to the user's under a comment line, its rules replace the user's for the same cells (switch lines and `behind-the-scene` rules are listed as left out), and its `whitelist` entries that are hostnames become trusted sites.
- **The desired-state hash** now also covers the privacy rules, the compiled firewall and the content-script registrations, so it compares the whole applied state (the export-import test compares it across two profiles).
- **Managed settings** (`shared/managed.ts`, `extension/managed_schema.json`): `enabledRulesets` (set and locked), `trustedSites`, `privacy` (each given switch locked). The reconciler lays them over the user's settings and sites; the Lists and Privacy tabs show the lock. A change of policy (`storage.onChanged`, area `managed`) runs the reconciler. Not tested in a browser: setting a policy needs administrator rights.
- **Release** (`npm run release`, `scripts/release.mjs`, `scripts/zip.mjs`): builds the distributable rulesets into `release/.work/` (so the personal `rulesets/` and `dist/` stay as they are), builds the extension from them, and writes `release/blockade-<version>.zip` with a `.sha256`; entries are sorted and dated alike, so the same build gives the same archive (`manifest.json` is last, section 24.3). It also makes `release/blockade-update.mjs`, the updater (24.4). `-- --personal` keeps every list. `scripts/m8/check-release.mjs` loads the archive in each installed browser.

## 12. Service worker and reconciler

Rules the worker code must follow:

1. **`sw/index.ts` registers every event listener synchronously at the top level** and contains nothing else. A listener added after an `await` is missed when the event is what woke the worker.
2. **No state in module variables** beyond caches that can be rebuilt. The worker is stopped after about 30 seconds idle. (One event wakes it for something a page does without asking: a page opening a tab, section 22. That is once per tab, not per request, so D2 holds. The cosmetic script's stylesheet message, section 8, wakes it once or a few times per document that has hiding rules; in the Complete mode that is every document.)
3. **Optional-permission gate.** `if (chrome.webRequest) { …addListener… }` at the top level. The API object exists only while the optional `webRequest` permission is granted, so granting the permission is what enables the background observer, and the check is synchronous. Revoking it disables the observer.
   - Verified in M0: after the next worker start, the gate registers the listeners, and requests wake the worker.
   - The worker that is running at the moment of the grant does not have them, because its top-level code ran before the grant. So a top-level `permissions.onAdded` handler also registers them in that instance, through the same function as the gate.
   - As built (M6): the logger needs the same permission, so the permission is held only while the journal is "always" or a logger page is open; the logger gives it back when it closes. A worker that started while only a logger held it finds the journal not "always" at its first event: it removes its own listeners, and gives the permission back if no logger page is open any more (`runtime.getContexts`). The unit test of `sw/index.ts` allows exactly one such gate, with `addListener` calls only.
4. **WASM is loaded lazily**, only for a compile job (user filters saved, subscribed list updated). Never on the message path used by content scripts.
5. **All rule and registration changes go through the reconciler.** The popup rules in force are one of its outputs too (section 22).
6. **Every message handler checks who sent the message.** Messages that change configuration or start a tool are accepted from extension pages only; what a content script may ask for is listed in section 19.4.

### Reconciler

```
desired = f(configuration in storage)        // pure function
applied = what the browser currently has     // getDynamicRules, getSessionRules,
                                             // getEnabledRulesets, getRegisteredContentScripts, userScripts.getScripts
diff → updateDynamicRules / updateSessionRules / updateEnabledRulesets / update content + user scripts
       + storage access levels, runtime cosmetic data, context-menu item (section 19)
```

- Triggered by `storage.onChanged`, `runtime.onInstalled`, `runtime.onStartup`, alarms, and permission changes.
- Besides DNR rules and script registrations it owns more browser state, each a function of the configuration: the storage access levels (19.1), the runtime cosmetic data in `storage.session` (19.3), the context-menu item (19.5), the disabled static rules and the `hz-lists` alarm (21.2, 21.4).
- Before it applies user filters or list updates it makes sure their compile units match the current text (19.2, 21.3). These are the only steps that load WASM, and only when a text has changed.
- Runs are serialised through one promise queue. Each run recomputes from current storage, so a run that is killed half-way is repaired by the next one.
- Each owner's rules are replaced as a unit with a single `updateDynamicRules({ removeRuleIds, addRules })`, which is atomic.
- Every run diffs the desired state against what the browser reports (`getEnabledRulesets`, `getDynamicRules`, …), which is cheap. It reads the dynamic rules once per run and keeps its copy current as it replaces owners: with the strict-blocking rules the list is about 2 MB, and reading it per owner made a run take 420 ms instead of about 115 ms. There is no short-circuit on a stored hash: the browser's state can change behind the extension's back (an update resets enabled rulesets to the manifest defaults). The status records a hash of the desired state for comparisons (M8 import/export).
- Each run writes its status (`ok`, `error`, refused rulesets with the reason, enabled rulesets) to `storage.local` under `reconciler`; the popup and dashboard show it.
- UI code never calls DNR or scripting APIs to change state. It writes configuration to storage and waits for the reconciler's status.

### Subscribed lists

As built (M4d):
- `subscriptions` in `storage.local`: the user's ordered list of `{ url, slot, enabled, trusted, added }`; the slot (0–15) is fixed when the list is added and chooses the id range. `subscriptions.state` holds the downloaded texts to compile (written by the update job), `subscriptions.status` what the compile job made of them. All three are in `RECONCILE_KEYS` except the status.
- The update job fetches them with the same fetcher and checks as the bundled lists (21.2); "Subscribe" and "Update now" first run the reconciler, so the list-download rule (`LIST_FETCH`) covers a host just added.
- The compile job (`sw/lists/subscriptions.ts`) compiles each enabled list, in the user's order, with merging on and what is left of the subscriptions' share of the budget (17,650 rules, 240 regex, 3,180 unsafe): the compiler cuts a list at the boundary and reports the cut filters as `over-budget`. The unit's hash includes the budget it was given, so reordering recompiles. Its cosmetic data goes into the runtime records as a delta from nothing (`d["sub-<slot>"]`; its generic filters under `*`, which apply in the Complete mode), after the user's filters and the bundled updates in the 8 MB budget; a list whose data does not fit is left out and marked. Its whole-host blocks join one strict-blocking rule for all subscriptions.
- Untrusted lists: the compiler drops `redirect=`, `redirect-rule=`, `urlskip=`, `csp=`, `permissions=`, `:style()` and other action operators, and `trusted-*` scriptlets, and reports them (`untrusted:*`). Ticking "Trust this list" recompiles it with them.
- Scriptlets: every set that is not packaged runs as user scripts `hz-us-<id>-<world>` where "Allow User Scripts" is on (`applyScriptletSets` in `sw/lists/apply.ts`): an updated bundled set, the user's own, each subscription's, and, when the user wrote scriptlet exceptions (`#@#+js(…)`), every enabled bundled ruleset's set with the exceptions added, which then replaces its packaged file. Without the permission the lines stay pending and the UI says so.
- The Lists tab lists the subscriptions with their counts, dropped filters by reason, over-budget lines, order buttons and the trust switch, and shows the planner (F4): the dynamic rules by owner against 30,000, regex against 1,000, redirect and header rules against 5,000.

Fetched and scheduled like the bundled lists (section 21.2). An update stores the text in IndexedDB, compiles it with `blockade-wasm`, stores the compile unit in IndexedDB (DNR rules, map, cosmetic data, scriptlet data for the user-script path), and lets the reconciler apply it: dynamic rules, and the `cs:` keys in `storage.session` (19.3). A failed fetch keeps the previous version. Update requests go only to the URLs the user subscribed to.

## 13. Storage

| Where | Key | Content |
|-------|-----|---------|
| `storage.local` | `settings` | global default mode, enabled rulesets, Full Blockade (`blockade`), context-menu item on or off (`contextMenu`), list updates `auto` or `manual` (`listUpdates`), popup filters on or off (`popups`, on when absent), tracking links on or off (`urlskip`, on when absent), the check for new versions on or off (`appUpdates`, on when absent), privacy switches, active profile, UI preferences |
| | `sites` | per-site switches, with optional `expiresAt` |
| | `firewall.permanent` | array of rule lines |
| | `userFilters` | the user's filter text (19.2) |
| | `userFilters.status` | derived: counts, problem lines, which lines belong to which site |
| | `subscriptions` | url, title, slot, enabled, order, trusted |
| | `lists.fetch`, `lists.state` | download metadata per URL; update state per bundled ruleset (21.5) |
| | `app.update` | what is known of new versions of the extension (section 24). Not in `RECONCILE_KEYS`. |
| | `profiles`, `schedules` | |
| | `reconciler` | last applied hash, last error, budget usage |
| | `profiles`, `schedules` (as built in M8, section 11) | profiles; schedules and the profile for outside them |
| | `tmp.firewall`, `tmp.tabs.paused`, `tmp.doctor:<tabId>`, `tmp.tool:<tabId>`, `tmp.userFilters.undo`, `tmp.popup.<tabId>`, `tmp.popups` (section 22), `tmp.strict.proceed` (section 8), `tmp.urlskip.pass` (section 23) | state that ends with the browser session: every `tmp.` key is removed at browser start and when the extension is installed or updated |
| `storage.session` | `cs:<hostname or entity>`, `cs:*`, `cs:ready` | runtime cosmetic data (19.3), and nothing else |
| IndexedDB `blockade` | `listText`, `listUnits`, `analyzerCache`, `journal` | large or binary data; `listText` holds downloaded list files by URL; `listUnits` holds one compile unit for the user's filters, one per subscribed list, one per updated bundled ruleset, under `popup` the popup rules in force (section 22), and under `urlskip` the rules for tracking links with the browser rules made of them (section 23); `analyzerCache` one entry, the Analyzer's snapshot with its key (section 9); `journal` the traffic journal, slots 0 to 4,999 and a counter (version 2 of the database added the last two) |
| `storage.managed` | administrator policy | read-only |

All access goes through `shared/storage.ts`, which owns the types, defaults and a `schemaVersion` with migrations. Its read-modify-write helpers (`updateSettings`, `setSite`, the user-filter edits of 19.2) run under one Web Lock (`hz-config`) shared by every extension context, so the popup and the dashboard cannot undo each other's change. Request `unlimitedStorage`.

**Who can read what** (section 19.1): `storage.local` is closed to content scripts, because it holds the configuration. `storage.session` is open to them and therefore holds only the runtime cosmetic data, which they need before first paint. That is why session-long state that decisions depend on is kept in `storage.local` under `tmp.` keys instead of in `storage.session`.

## 14. User interface

Preact, one shared component set, CSS custom properties for light and dark themes, no CSS framework. Every string goes through `chrome.i18n` from the start (English first).

| Surface | Content |
|---------|---------|
| Popup | Site name and state; mode slider; Full Blockade switch; blocked count; page tools (picker, zapper, reveal); the user's rules for this site with on/off, delete and undo (19.10); the tabs this page tried to open and that were closed (section 22); buttons for logger, Doctor, dashboard; "pause on this tab"; "allow for 15 minutes". An "advanced" toggle reveals the firewall matrix: rows for kinds and for hostnames the page contacted, two columns (global, this site), click to cycle block / allow / noop, Save and Revert. |
| Dashboard | A welcome panel on first run (section 20). Tabs: Lists (bundled and subscribed, with the budget planner, and list updates: section 21.6); My filters (editor with per-line status from `validateFilter`, 19.10); Firewall (text editor, permanent vs temporary diff); Sites; Privacy (the privacy switches and tracking links); Profiles; Tools (URL tester, dry run); Backup; About (versions, licences, list attributions). |
| Logger | Section 9. |
| Popup layout (as built, M8) | Cards: the site's state with the blocked count and two buttons (turn off here, pause this tab); the mode slider; page tools as three tiles; Full Blockade as a switch; "Your rules on this site" and "Firewall" as rows that open. Logger, Doctor and dashboard are icon buttons in the header. Every control that may raise a question has a tooltip (`ui/components/tip.tsx`: a bubble on hover and keyboard focus, the same text as `aria-description`), and section labels have a "?" that explains them. |
| Doctor | Section 10. |
| Page tools | The overlay that the picker, zapper and reveal draw inside the page (section 19). |

The matrix needs the hostnames the page contacted. The popup gathers them with a one-off `scripting.executeScript` that reads resource timing entries and element URLs in each frame, and adds the hosts the traffic journal has for the page (section 9), which is complete when the background observer is on. (Built so in M5 and M6; the per-tab counters first planned here were not needed.)

## 15. Manifest and permissions

```jsonc
{
  "manifest_version": 3,
  "name": "The BlockADe",
  "minimum_chrome_version": "145",
  "permissions": ["declarativeNetRequest", "declarativeNetRequestFeedback", "storage", "unlimitedStorage",
                  "scripting", "activeTab", "alarms", "userScripts", "sidePanel", "contextMenus",
                  "webNavigation"],   // section 22
  "optional_permissions": ["webRequest"],
  "host_permissions": ["<all_urls>"],
  "background": { "service_worker": "sw.js", "type": "module" },
  "content_security_policy": { "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
  "declarative_net_request": { "rule_resources": [ /* generated from rulesets/index.json */ ] },
  "web_accessible_resources": [ { "resources": ["war/*", "ui/strict/index.html", "ui/skip/index.html"], "matches": ["<all_urls>"] } ],
  "sandbox": { "pages": ["ui/skip/go.html"] },              // section 23
  "storage": { "managed_schema": "managed_schema.json" },   // section 11, managed settings
  "commands": {                      // no suggested keys: the user assigns them at chrome://extensions/shortcuts
    "tool-picker": { "description": "__MSG_cmdPicker__" },
    "tool-zapper": { "description": "__MSG_cmdZapper__" },
    "tool-reveal": { "description": "__MSG_cmdReveal__" }
  }
}
```

Install warnings (verified in M0): the manifest shows a single warning, "Read and change all your data on all websites", from the host permission. That one covers "Block content on any page" (`declarativeNetRequest`) and "Read your browsing history" (`declarativeNetRequestFeedback`, `webNavigation`). None of the other permissions warns.

`userScripts` and `sidePanel` could be optional, but they stay required:
- Neither adds a warning.
- An optional `userScripts` still needs the "Allow User Scripts" toggle after the grant, so it would only add a step.

`'wasm-unsafe-eval'` is required, because the MV3 default CSP blocks WebAssembly.

Users can restrict site access after install, so check `permissions.contains` and show a banner when host access is missing instead of failing silently.

## 16. Security, privacy, licensing

- **No remote code.** Lists are data. The only code that runs in pages is packaged: vendored scriptlets, our content scripts.
- **Trusted and untrusted sources.** Bundled lists and the user's own filters are trusted. Subscribed lists are untrusted by default: the compiler drops `trusted-*` scriptlets, `:style()`/`:remove()` actions, `csp=`, `permissions=`, `redirect=`, `redirect-rule=` and `urlskip=` from them and reports it. The user can mark a subscription trusted, with a warning.
- **List text is hostile input.** The compiler must not panic on any input (fuzz it), enforces a maximum line length and list size, and validates selectors and regexes.
- **Content scripts are untrusted.** They run in a web page's process. They cannot read or write the configuration, they never write it themselves, and what they may ask the worker for is a short, checked list (section 19.1 and 19.4).
- **No telemetry.** The extension makes two kinds of network requests, both without cookies: list downloads, from the URLs of the bundled lists and of the user's subscriptions (section 21.7), and, when it was loaded from a folder, one question a day to GitHub for the newest version (section 24.2). Both can be switched off.
- **Web-accessible resources** are the redirect resources and the two pages that navigations are redirected to: the strict-blocking page (section 8) and the page for tracking links (section 23). Neither does anything in a frame.
- **Licence.** GPL-3.0-or-later. Keep uBO's headers on vendored files and record the commit. `lists/catalog.json` records each list's licence, attribution and whether it may be redistributed (checked 2026-12-10). Peter Lowe's list ("McRae GPL": no use that makes anybody money) is `redistributable: false`. It is compiled into personal builds; `npm run build-rulesets -- --distributable` leaves it out, and any build given to others must use that flag. Attributions appear in About.
- **Store distribution** is an open decision (section 18). Unpacked use gets tier 1 attribution and `testMatchOutcome`; a store build must pass review as a single-purpose blocker with these permissions justified.

## 17. Testing

| Level | What | Tool |
|-------|------|------|
| Compiler unit | One test per option and per drop reason; snapshot tests of filter → DNR JSON | `cargo test`, `insta` |
| Compiler differential | For a corpus of requests and the real lists: adblock-rust's verdict vs the `blockade-dnr` matcher's verdict on our compiled rules. Every disagreement must be explained by a documented drop reason. | `cargo test` |
| Compiler robustness | No panic on arbitrary input; deterministic output | `cargo fuzz` or proptest |
| Firewall | Compiled rules agree with `decide` on random inputs | vitest + fast-check |
| Reconciler | Desired-state function and diffing, against a fake `chrome` API | vitest |
| End to end | Unpacked extension in Playwright's bundled Chromium; a local server answering for fake hostnames via `--host-resolver-rules`; assertions through `testMatchOutcome`, `onRuleMatchedDebug`, DOM checks (cosmetics) and page-side probes (scriptlets) | Playwright |
| Budget and validity guard | Build fails if `core` exceeds 28,000 rules, if the default-enabled rulesets exceed 1,000 regex rules together, or if any regex fails `isRegexSupported()`. CI prints the change in conversion statistics per list. The e2e suite loads the built extension, so any other invalid static rule fails CI (section 2). | `scripts/build-rulesets.mjs`, `scripts/validate-regex.mjs`, Playwright |
| Platform behaviour | The M0 checks stay in the suite and assert the observed browser behaviour this design relies on | Playwright (`extension/test/e2e/m0/`) |

Harness facts (verified in M0; details in VERIFIED.md, "Testing notes"):
- Branded Chrome ignores `--load-extension`. Playwright's bundled Chromium accepts it, headless too, with `channel: 'chromium'`; so do Edge and Brave.
- Test URLs carry a port, so match hosts with `requestDomains`, not `||host/`.
- `page.evaluate()` runs with a user gesture.
- Playwright does not report a stopped service worker, so the `WorkerMonitor` helper follows it through DevTools.
- Every test browser loads a private copy of the extension folder (`copyExtension()`), because Chrome writes into it (section 2). Tests that restart a browser reuse one copy, since an unpacked extension's id comes from its path.
- With the real rulesets enabled in the test build, test assets need names no filter list matches (`/hzt/hzasset.gif`, not `/pixel.gif`).
- The browser's own context menu and keyboard shortcuts for commands cannot be driven by a test. Tests start a tool through the same `startTool` path with the `tool.start` message, and make the right-click itself with a real mouse event (`page.click(…, { button: 'right' })`), which the recorder of 19.5 sees. (Chromium's bindings have an undocumented `onClicked.dispatch()`; the suite does not depend on it.)
- Every browser start in the harness is a fresh install (section 2). Tests of state that must survive a restart therefore show that the reconciler restores it, not that the browser keeps it. `runtime.reload()` cannot be tested.
- List updates are tested against the test server: in the test build, the storage key `test.listUrlPrefix` (`{ from, to }`) points list URLs at `http://lists.test:<port>/`, `http:` is accepted, and the alarm may fire a second after a run instead of a minute. The test build never downloads real lists: it updates only rulesets whose URLs a test has redirected. The production build has none of this. The fixture ruleset `test-content` carries a list URL and baseline for these tests.

## 18. Risks and open decisions

| Risk | Mitigation |
|------|-----------|
| A browser update changes behaviour the design relies on | The M0 checks assert that behaviour and run with the e2e suite, so the change shows up as a failing test. |
| One invalid static rule breaks the whole extension | Compiler validation, `isRegexSupported()` at build time, and the e2e suite loading the built extension (section 5, rule 7). |
| A transform rule matching its own output silently disables blocks | Section 5, rule 6, enforced by compiler tests. |
| The WASM module (2.7 MB) grows as compile() is added in M4 | Measure in CI; apply `wasm-opt`; the module is loaded only by pages and compile jobs, never on the content-script path. |
| `core` does not fit in 30,000 rules as lists grow | Budget guard in the build; move lists out of `core`. |
| Flash of unhidden ads after the worker has been idle | Provisional sheet applied by the content script itself (section 8); measured in M0. |
| Carve-out compilation is subtle | The property test against `decide` is the definition of correct. |
| Few users switch on "Allow User Scripts" | Only runtime scriptlets and per-scriptlet exceptions depend on it; everything else works without. |
| DNR semantics differ between Chromium browsers and versions | E2E suite runs against the minimum version (145) and current stable. |
| A site changes its markup and a picker-made rule stops matching | The picker avoids names that look generated and warns when it has to use them (19.7); the popup lists the site's rules, so a dead one is easy to find and replace. |
| A page fights the page tools (removes the overlay, opens a modal dialog over it) | The tool quits cleanly; a page can break a tool but cannot use one to add rules (19.6). |
| A compromised page process abuses the extension's content-script privileges | Configuration is closed to content scripts; their messages are checked; runtime cosmetic data is validated when read (19.1, 19.3, 19.4). |
| Runtime cosmetic data is missing right after browser start | `cs:ready` marks a complete refill; without it the content script asks the worker (19.3). |
| An updated list breaks sites | "Use the bundled version" per ruleset (21.6). |
| Someone takes over the GitHub account and publishes a release | The extension never installs anything by itself. The updater script does, for those who run it: its checksum proves a complete download, not an honest one (24.5). |
| A list host serves an error page or a truncated file | Downloads are checked, and an update with under 80 % of the build's filters is refused (21.2, 21.3). |
| The lists drift further from the build than the update budget allows | The ruleset stays on its last version that fit and the dashboard asks for a rebuild (`npm run update-lists`). At the measured pace the budget lasts about a year. |

Open decisions for the project owner (defaults are assumed until changed):

1. **Licence GPL-3.0-or-later** (default). Choosing anything more permissive means not vendoring uBO's scriptlets and resources, and writing them from scratch.
2. **Distribution**: personal unpacked use first (default), Chrome Web Store later. This affects only packaging and section 16.
3. **Lists in `core`**: uBO filters, EasyList, EasyPrivacy. Peter Lowe's list is a separate default-on ruleset because of its licence. Regional, annoyance and cookie-notice lists are optional rulesets.

## 19. Your own filters and the page tools (F8)

What the user can do without knowing any filter syntax:

- Right-click anything on a page and choose **Block element…**. The element is highlighted. **Hide** makes it disappear on this site for good; **Just this once** removes it until the page is reloaded.
- Start the same tools from the popup or with a keyboard shortcut: the **picker** (hide for good), the **zapper** (remove until reload) and **reveal** (show what is hidden on this page and which filter hides it).
- See every rule they made for the current site in the popup, switch one off, delete it, or undo the last change.
- Edit all their filters as text in the dashboard ("My filters"), in uBO's syntax.

There is one pipeline. Whatever a tool creates is an ordinary line in the user's filter text; the text goes through the compiler (WASM) and comes out as dynamic rules and runtime cosmetic data.

```
picker / reveal ──message──▶ worker: checks, appends ─┐
popup, My filters editor ────────────────────────────┤ write (under the hz-config lock)
                                                      ▼
                                   storage.local  userFilters { text }
                                                      │ storage.onChanged
                                                      ▼
                    reconciler: compile unit stale? ── blockade-wasm.compile() ──▶ IndexedDB listUnits["user"]
                          │                                                      + userFilters.status
                          ├─▶ dynamic rules 100,000–199,999 (priority +100)
                          └─▶ storage.session  cs:<host>  ──read at document_start──▶ cosmetic.js
```

### 19.1 Content scripts are untrusted

A content script runs in the process of the web page it is injected into. If that process is taken over, the attacker has everything the content script has. So:

1. **`storage.local` is closed to content scripts.** The reconciler calls `chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })` on every run (it is idempotent, and the level persists across restarts). Without this, any content script can read and write the whole configuration (section 2). The user's filters are trusted input: they may use `trusted-*` scriptlets, `csp=` and `redirect=`. A page process that could write them would gain script injection on every site.
2. **`storage.session` is opened to content scripts** (`TRUSTED_AND_UNTRUSTED_CONTEXTS`, set the same way) **and holds only the runtime cosmetic data** (19.3). Content scripts need that data within milliseconds of `document_start`, with the worker asleep. They can also write it, so nothing a decision depends on may live there. The worst a hostile write can do is hide or restyle elements until the next refill, and `cosmetic.js` validates what it reads.
3. **Session-long state that must be trusted lives in `storage.local` under `tmp.` keys:** temporary firewall rules, paused tabs, Doctor state, tool sessions, the undo copy. `runtime.onStartup` and `runtime.onInstalled` remove every `tmp.` key (found with `getKeys()`) before the reconciler runs. Entries that name a tab are also dropped when the tab no longer exists.
4. **A content script never writes configuration.** It asks the worker with a message; the worker checks the sender and the content and does the write. There is a second reason: `navigator.locks` in a content script is the page's lock manager (section 2), so it could not take the `hz-config` lock.
5. **Handlers check the sender.** A message counts as coming from an extension page when `sender.url` starts with the extension's own origin. Everything else with `sender.tab` set is a content script and may send only the messages of 19.4.

This changes three places where earlier versions of this document said `storage.session`: temporary firewall rules (section 7), Doctor state (section 10) and paused tabs (section 11).

### 19.2 User filters: storage and the compile job

| Key (`storage.local`) | Content |
|-----------------------|---------|
| `userFilters` | `{ text, updatedAt }`. The source of truth, in uBO's filter syntax. At most 512 KB. In `RECONCILE_KEYS`. |
| `userFilters.status` | Derived, written by the compile job: `{ hash, at, ok, error?, counts, problems, scopes }`. |
| `tmp.userFilters.undo` | `{ text, resultHash, what, nonce?, at }`: the text before the last quick edit. |

- `counts`: `lines, network, cosmetic, scriptlet, off, dropped, pending, overBudget, rules, regex, unsafe`.
- `problems`: `[{ n, state: "dropped" | "pending" | "over-budget", reason }]`, `n` being the 1-based line number.
- `scopes`: `{ "<hostname or entity as written in the filter>": [line numbers], "*": [lines not limited to a site] }`. This is how the popup finds the rules of the current site without loading the compiler: it looks up the page's hostname keys (`hostnameKeys()` of `content/keys.ts`).

Two conventions inside the text keep it readable and compatible with uBO:

- **Switched off:** a line the user switched off is kept as the comment `!~ <filter>`. The compiler sees a comment. The job strips the prefix and classifies the rest, so the line still appears in `scopes` and the popup can offer to switch it on again.
- **Made by a tool:** the tool's lines follow a comment `! <YYYY-MM-DD> <page origin>`, for example `! 2026-12-11 https://example.com`. uBO's picker writes the same comment with a date in the user's locale; the ISO date sorts and reads the same everywhere. As in uBO, the comment is written only if it differs from the last comment in the text.

`shared/userFilters.ts` holds the edits as pure functions from text to text (`append`, `removeLines`, `setOff`), covered by unit tests, and one writer that takes the configuration lock, stores the undo copy, and writes. Callers that name line numbers pass the `hash` they read; the writer refuses when the text has changed since. Undo restores `tmp.userFilters.undo.text` if the current text still hashes to `resultHash`. It is one level deep.

**Compile job** (`sw/userfilters.ts`). The reconciler runs it when the stored unit's `hash` differs from the hash of the current text, compiler version and options. The compiler version is the hash of the packaged WASM module, which the build writes to `build.json`; the build also packages the redirect-resource table as `rulesets/resources.json`, which `redirect=` filters need. Every build includes the WASM module (`npm run build` builds it first). An empty text needs no compile. So a job that was cut short is repeated by the next run, and a browser start with unchanged filters loads no WASM.

1. Load `blockade-wasm`.
2. `compile([{ id: "user", text }], { idBase: 100000, priorityOffset: 100, merge: false, trusted: true, maxRules: 5000, maxRegex: 300, maxUnsafe: 1000 })`.
3. Ask `declarativeNetRequest.isRegexSupported` about every `regexFilter` in the result. If one is refused, compile again with those in `rejectedRegex`, so they are reported as dropped. (The build does the same for static rulesets.)
4. Store the unit in IndexedDB `listUnits` under `user`: `{ hash, dnr, map, cs, scriptlets, status }`. `cs` is this unit's runtime cosmetic data in the format of 19.3, computed from `content.hide` and `content.cosmeticOff` by a pure TypeScript function.
5. Write `userFilters.status`.

The reconciler then replaces the owner range 100,000–199,999 with `unit.dnr` and refills the `cs:` keys.

What `blockade-wasm` needs for this (part of M4):

- `compile()` as in section 5, returning in addition `lines: [{ n, kind, state, reason?, scope }]` for every line that is not blank. `scope` is the list of page hosts the filter is limited to: the included hosts of a cosmetic or scriptlet filter, the positive `domain=` / `from=` entries of a network filter, empty for all sites.
- `validateFilter(line)` as in section 5, with `scope` added.

Scriptlet lines (`example.com##+js(…)`) are compiled into the unit but take effect only through the `userScripts` path (D8), which arrives with subscribed lists (ROADMAP M4d). Until then their state is `pending`, reason `needs-user-scripts`, and the editor says so.

### 19.3 Runtime cosmetic data

```ts
// storage.session
"cs:ready":  { hash: string }          // written last; missing means "not filled yet"
"cs:<key>":  { s?: Entry[]; n?: Entry[]; x?: Entry[]; off?: Kind[]; d?: Record<string, Delta> }
// <key>: a hostname ("example.com"), an entity ("example.*"), or "*" for every site
// Entry: as in the packaged buckets: a selector string, or { s, p?: 1, a?: Action }
// s: filters to apply.  n: not here (the user's own filters excluded with ~host).
// x: exceptions (#@#).  off: from @@…$elemhide / $specifichide / $generichide.
// Kind: "all" | "specific" | "generic"
// d: updates of bundled rulesets (section 21), by ruleset id:
//    Delta = { s?: Entry[]; x?: Entry[]; off?: Kind[];      // added since the build
//              rs?: Entry[]; rx?: Entry[]; roff?: Kind[] }  // removed since the build
```

- **Filled by the reconciler** from the `cs` parts of all runtime units: the user's filters, the updates of bundled lists (section 21), later each subscribed list in the user's order. When `cs:ready.hash` differs from the hash of those parts it clears `storage.session`, writes all records, and writes `cs:ready` last. The 8 MB limit of section 6 is applied here.
- **`storage.session` is empty after a browser start** and after the extension is reloaded or updated. The reconciler refills it on both occasions.
- **Read by `cosmetic.js`** right after it has applied the packaged buckets: one `storage.session.get(["cs:ready", "cs:*", …"cs:" + each hostname key])`, which takes about 1 to 5 ms.
  - If `cs:ready` is missing, it sends `hz:cs` with its keys. The worker makes sure the refill has run and answers with the same records. This slow path happens only in the first moments after a start; frames that ask at once share one refill.
  - Every entry is validated before use: the types, a length limit, and for a `style` action the same checks as the compiler (no `url(`, no braces). An entry that fails is skipped.
  - `x` and `off` from runtime data apply to every source, the bundled rulesets included: the user's exception beats a list's filter (D11).
  - The user's filters without a host (`##.ad`) are stored under `cs:*` and apply on every page whatever the cosmetic mode: the user wrote them (D11). A `~host` exclusion of the user's own filter (`n`) applies to that filter only, not to the lists.
  - Procedural filters (packaged or the user's) start only once the runtime data has been read, because a user exception may cancel them; plain selectors apply at once and are corrected when the data arrives.
  - `d[r]` is part of ruleset r: added entries join r's packaged ones, removed entries are taken out of them, before r's own exceptions are applied. So an update changes a bundled ruleset exactly, and nothing else.
  - Where the site's `cosmetic` switch is off, runtime entries are not applied either. On a trusted site no content script runs at all.
- **Tools API.** `cosmetic.js` exposes to other scripts of the same isolated world, as `self.hzCosmetic.tools`:
  - `ctx`: the last right-clicked element (19.5);
  - `add(entry)` and `except(entry)`: apply a new rule or exception at once in this frame, through the normal two-sheet path;
  - `applied()`: the entries in force in this frame, each with the elements it matches and its source (ruleset id, `user`, or a subscription slot);
  - `suspend()` and `resume()`: lift and restore all cosmetic hiding in this frame (the provisional sheet and, through `hz:removeCSS`, the user-origin one).

A new rule reaches other open tabs of the site when they next load.

### 19.4 Messages

From extension pages (popup, dashboard), checked as in 19.1 rule 5:

| Message | Effect |
|---------|--------|
| `reconcile` | Run the reconciler, answer with its status (exists). |
| `popup.check { url }` | From the strict-blocking page: check the sender's own tab at the address that page stands in for (section 22). |
| `urlskip.pass { url }` | From the page for tracking links: it could not read this link. Lets the link's host through in the sender's own tab (section 23). |
| `app.check` | From the dashboard: ask GitHub now for the newest version (section 24.2). |
| `app.build` | From the popup and the dashboard: the id of the build the worker is from (section 24.3). |
| `tool.start { tool, tabId, hints? }` | Start a page tool in that tab (19.5). Answers `{ ok }` or `{ ok: false, reason }`. |

From content scripts. Each handler takes the tab and frame from `sender`, never from the message:

| Message | Allowed when | Effect |
|---------|--------------|--------|
| `hz:insertCSS { css, previous }` | always | Insert a user-origin sheet into the sender's frame (exists). |
| `hz:removeCSS { css }` | always | Remove that user-origin sheet from the sender's frame. |
| `hz:cs { keys }` | at most 40 keys, each starting with `cs:` | Make sure the runtime cosmetic data is filled, answer with those records. |
| `hz:tool.boot` | top frame; `tmp.tool:<tabId>` exists and is younger than 30 minutes | Answer with the boot data: tool, nonce, hints, the site's host, whether the site is trusted. |
| `hz:tool.save { nonce, lines }` | top frame; nonce matches the tab's tool session; at most 4 lines, each at most 2,000 characters; every line passes the checks below | Append the lines to the user's filters under the tool comment. Answers `{ ok }` or `{ ok: false, line, reason }`. |
| `hz:tool.remove { nonce, lines }` | reveal only; nonce matches; at most 4 lines, each one of the user's own cosmetic hide filters whose `scope` is exactly the session's host | Remove those lines from the user's filters. |
| `hz:tool.undo { nonce }` | nonce matches, and the undo copy was made by this tool session | Undo that save or removal. |
| `hz:tool.explain { nonce, items }` | nonce matches; at most 200 items | For each `{ ruleset, selector }`, answer with the filter's text and the list it came from (19.9). |
| `hz:tool.done { nonce }` | nonce matches | Remove `tmp.tool:<tabId>` and the overlay's user-origin sheet (19.5). |
| `hz:popup` | top frame | Check the sender's own tab against the popup filters, at the address the browser reports for the sender; does nothing unless a page opened that tab a moment ago (section 22). |

Checks on a line a tool wants to save. The worker runs `validateFilter` on it and accepts only:

- **picker:** a cosmetic hide filter without an action operator whose `scope` is exactly the session's host; or a network filter whose compiled preview is a single `block` rule at the plain user-block priority and whose `scope` is exactly the session's host;
- **reveal:** a cosmetic exception (`#@#`) whose `scope` is exactly the session's host;
- in both cases `validateFilter` must report `status: "ok"`: a line the compiler would drop is not saved, and the panel shows the reason;
- no regex rules: the picker never makes one, and a regex Chromium refuses would only be found later.

The session's host comes from the tab's URL as the browser reports it, with a leading `www.` removed. So a page can at most get hide rules, block rules and cosmetic exceptions for itself saved, and only while the user has a tool open on it. Anything wider (a rule for all sites, a `:style()`, an exception to blocking) is written in My filters.

### 19.5 Starting a tool

Three ways in, one function (`startTool(tool, tabId, hints)` in `sw/tools.ts`):

| Entry | Listener | Tool |
|-------|----------|------|
| Popup buttons | `runtime.onMessage` (`tool.start`) | picker, zapper, reveal |
| Right-click menu "Block element…" | `contextMenus.onClicked` | picker, with the click's `frameId`, `frameUrl`, `srcUrl`, `linkUrl`, `mediaType` as hints |
| Keyboard shortcuts | `commands.onCommand` | `tool-picker`, `tool-zapper`; `tool-reveal` with reveal (M4c) |

All listeners are registered at the top level of `sw/index.ts`, with `tabs.onRemoved` (which removes that tab's `tmp.` entries).

`startTool`:

1. Refuse if the tab's URL is not `http:` or `https:`, or the extension has no host access to it. The popup shows the reason and disables its tool buttons on such pages.
2. Write `tmp.tool:<tabId>` = `{ tool, nonce, startedAt, hints, host, trusted }`, replacing an earlier session of that tab. `nonce` is `crypto.randomUUID()`.
3. Insert a user-origin stylesheet into the top frame that fixes the overlay host in place: position, size and `display`, all `!important`, for the attribute `hz-<8 characters of the nonce>` (`shared/toolHost.ts`). Page CSS cannot override a user-origin `!important` rule, so the page cannot hide or move the overlay with CSS. The host itself takes no pointer events; the layers inside it do, so after saving only the notice takes clicks.
4. `scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ["content/tools.js"] })`, isolated world. The file is safe to inject twice: a second injection restarts the tool with the new boot data.
5. `tools.js` sends `hz:tool.boot` and builds the overlay for the tool it is told.

**The menu item** is browser state derived from the configuration, like a DNR rule, so the reconciler owns it. When `settings.contextMenu` is not `false` the item `hz-pick` must exist; otherwise it must not. To check, the reconciler calls `contextMenus.update("hz-pick", { title })`; if that fails because the item is missing, it creates it:

```ts
{ id: "hz-pick", title: i18n("menuBlockElement"),
  contexts: ["page", "frame", "link", "image", "video", "audio", "selection"],
  documentUrlPatterns: ["http://*/*", "https://*/*"] }
```

There is exactly one item. Chrome shows a single item directly in the page's menu and moves several into a submenu named after the extension, which would cost a second click every time. The zapper is one button away in the picker's panel ("Just this once"), and reveal starts from the popup or a shortcut.

**Which element was right-clicked.** The menu event carries no element. So `cosmetic.js`, which runs in every frame at `document_start`, registers one capturing `contextmenu` listener on `window` and keeps `{ el: new WeakRef(event.composedPath()[0]), x, y, at }` as `self.hzCosmetic.tools.ctx`. It costs nothing until the user right-clicks. Registered before any page script, it runs even when the page swallows the event. `tools.js` runs in the same isolated world and reads it. The picker's first target is, in this order:

1. the recorded element, if it was recorded less than 30 seconds ago and is still in the document;
2. an element found from the hints: for `srcUrl` the `img`, `video`, `audio` or `source` whose `currentSrc` or `src` is that URL; for a click inside a sub-frame (`frameId` not 0) the `iframe` whose `src` resolves to `frameUrl`; for `linkUrl` the `a[href]`. Of several matches, the visible one nearest the recorded point;
3. nothing: the picker starts in hover mode.

There is no recorder on trusted sites (no content scripts run there) and on pages that were open before the extension was installed or updated; cases 2 and 3 cover them.

### 19.6 The overlay

Shared by the three tools (`content/tools/overlay.ts`).

- **Host:** a `div` carrying the random attribute of 19.5, with `popover="manual"`, appended to `documentElement` and shown with `showPopover()`. That puts it in the top layer, above any `z-index`.
- **Modal dialogs:** while the page has a modal `<dialog>` open, everything outside the dialog is inert, the overlay too (section 2). If `document.querySelector("dialog:modal")` finds one when the tool starts, the host goes inside the last such dialog in document order. A dialog that opens while a tool is running makes the tool unclickable until it closes; Escape still quits the tool.
- **Closed shadow root.** All tool UI is inside it. The page cannot read it, and clicks a page synthesises on the host do not reach the buttons (section 2). Buttons that change something also require `event.isTrusted`.
- **Styles** come from an adopted constructable stylesheet inside the shadow root. A page's Content-Security-Policy does not affect a content script's own styling.
- **The page can remove the host** from its DOM. A MutationObserver puts it back once. If it is removed again the tool quits. A page can break a tool this way but cannot make it save anything.
- **Layers:** highlight boxes, one per matched element (at most 200), repositioned on scroll and resize inside `requestAnimationFrame`; and the panel, bottom right, which moves to the left when it would cover the target.
- **Hit testing:** `document.elementsFromPoint(x, y)`, first element that is not the host.
- **Targets:** never `html`, `body` or the overlay. An element inside a shadow tree is replaced by its outermost shadow host, because a document stylesheet cannot hide anything inside a shadow tree.
- **Keys** (capturing listener on `window`, stopped from reaching the page): Escape quits; in hover mode Arrow Up moves to the parent and Arrow Down back; Enter confirms.
- The mouse wheel keeps scrolling the page.

### 19.7 Picker

States: **hover** (the element under the pointer is outlined; a click selects it), **selected** (the panel shows what would be hidden), then saved, zapped or cancelled. Started from the right-click menu with a known element, it opens directly in the selected state.

**First target.** From the clicked element, climb while the parent's box equals the element's box within 4 px on every side and the parent is not `body`. This selects an ad's wrapper rather than the image inside it.

**Chain.** The target and its ancestors up to but not including `body`, at most 10. For each, a plain description: `{ tag, id, classes, attrs, nthOfType, sameTagSiblings }`. `attrs` holds only `data-testid`, `data-test`, `data-component`, `aria-label`, `role`, `name`, `title`, `alt`, and for `src` and `href` the URL's origin plus its first path segment; values longer than 60 characters are left out.

**Stable names.** Many sites generate class names and ids that change with every release. A rule built on them stops working silently. A name counts as unstable if any of these holds:

- it has three or more digits in a row (`post-98231`, `ember1023`);
- one of its parts (split at `-` and `_`) is five or more characters long and mixes letters and digits, other than a word followed by one or two digits (`x1lliihq`, `Card_wrapper__3hP9x`; but `top10` and `col-12` are stable);
- it starts with a known generator prefix (`css-`, `sc-`, `jsx-`, `svelte-`, `emotion-`, `r-` followed by letters and digits) or with `:` (`:r1a:`);
- it is longer than 40 characters.

The unit test for this function is a table of real examples. Unstable: `css-1dbjc4n`, `sc-bdVaJa`, `jsx-3287463`, `r-1awozwy`, `_3xk2a`, `x1lliihq`, `post-98231`, `svelte-1tky8bj`. Stable: `ad-banner`, `sidebar`, `promo`, `col-12`, `mainContent`, `btn-primary`, `site-header`, `top10`.

**Selectors for one element**, built from stable names only:

| Name | Form | Example |
|------|------|---------|
| by id | `#id` | `#taboola-below` |
| by classes | tag and up to three classes, rarest on this page first | `div.promo-card.sponsored` |
| by one class | the rarest class | `.sponsored` |
| by attribute | tag and one attribute from `attrs` | `iframe[src^="https://ads.example.net/embed"]` |
| by position | nearest ancestor that has a by-id or by-classes selector, then `>` steps with `:nth-of-type()` | `#sidebar > div:nth-of-type(3)` |

**Candidates** for the current target, from narrow to broad:

1. **Only this one:** the first of by id, by classes, by attribute, `<anchor> <by classes>`, by position that matches exactly the target. The anchor is the nearest ancestor with a by-id selector.
2. **All like it:** by classes, if it matches more than the target.
3. **Broader:** by one class, if it matches a different set again.
4. **By address:** by attribute, if it matches a different set again.

A candidate is kept only if `document.querySelectorAll` accepts it, its matches include the target, it matches neither `html` nor `body`, and it is at most 1,000 characters. Candidates that match the same set of elements are merged, the shortest text kept. If the target has no stable name at all, "only this one" is by position and the panel warns that the rule depends on the page's layout.

`content/tools/candidates.ts` is a pure function `candidates(chain, count)` where `count(selector)` is injected, so vitest covers it without a DOM.

**The panel** (selected state):

- Title: "Hide on example.com", and the live count: "Matches 3 elements on this page".
- **Size** slider: which element of the chain is the target, from the clicked element to its largest ancestor. The outline follows.
- **Match** choice: the candidates above, each with its count.
- Warnings, when they apply: the rule uses generated names and may stop working when the site changes; the rule matches more than 20 elements or its matches cover more than half of the window; nothing matches.
- **Also stop it from loading**, a checkbox shown when the target or an element inside it loads something (below). Off by default.
- **Edit as text:** the lines that will be saved, editable.
- Buttons: **Hide** (the default), **Just this once**, **Pick another**, **Cancel**. A **Preview** switch hides the matches for real, through a temporary sheet adopted on the document, so the user sees the page as it will be.

**Stop it from loading.** If the target or a descendant is an `img`, `video`, `audio`, `source`, `iframe`, `embed` or `object` with an `http(s)` URL, the picker can add a network filter, so the resource is not fetched at all (the cosmetic rule alone still downloads it). Candidates, from narrow to broad: the URL without its query, each parent directory (both with the port, if the URL has one), the host: `||ads.example.net/embed/$subdocument,domain=example.com`. The type option comes from the element (`image`, `media`, `subdocument`). Every candidate carries `domain=<site>`. A candidate that would match the page's own address is not offered. The cosmetic line is saved with it, because a blocked image or frame can leave an empty box.

**Saving.** `hz:tool.save` with the lines. The filter's host is the one in the boot data. On success the picker calls `tools.add(entry)` so the element stays hidden without a reload, shows "Hidden on example.com. Undo" for six seconds, and quits. Undo sends `hz:tool.undo` and shows the element again.

**Where a rule would not apply.** On a trusted site **Hide** is disabled and the panel says why; **Just this once** still works. (A site whose list cosmetic layer is off still applies the user's own rules, section 8.)

### 19.8 Zapper

- Hover outlines, a click removes the element (`element.remove()`). Nothing is stored; a reload brings everything back.
- It stays open for more clicks. Escape or **Done** quits.
- Ctrl+Z, or **Undo** in its small panel, puts the last removed element back where it was (the tool keeps the last 20 with their parent and next sibling).
- **Scroll lock.** Overlays that cover a page usually also stop it from scrolling. If the removed element was `position: fixed` or `sticky` and covered at least half of the window, and `html` or `body` computes to `overflow: hidden`, the zapper sets `overflow: auto` on them through its temporary document sheet.
- The picker's **Just this once** does one zap and quits.

### 19.9 Reveal

For "something is missing on this page". It answers what the logger cannot: which elements are hidden, and by which filter.

1. Ask `tools.applied()` for the entries in force and the elements each one matches. Procedural filters report the elements they marked.
2. `tools.suspend()`: the hidden elements show again.
3. Draw a dashed box and a short label on every revealed element (at most 200). The panel lists the filters with their match counts: "7 elements hidden by 4 filters".
4. `hz:tool.explain` adds, for each filter from a bundled ruleset, its text and the list it came from: "`example.com##.promo-box`, EasyList, line 48,211".
5. A click on a box or a row offers **Keep showing on example.com**, which saves the exception `example.com#@#.promo-box` through `hz:tool.save` and applies it with `tools.except(entry)`. For one of the user's own rules the offer is **Delete this rule** instead (`hz:tool.remove`, undoable like a save).
6. Quitting calls `tools.resume()`: everything is hidden again except what the user excepted.

If nothing is hidden it says so, and points to the logger for blocked requests (M6). Gaps left by blocked images and frames are not its subject.

As built (M4c):
- The tools API is `applied()`, `suspend()`, `resume()`, `except(entry)` and `unexcept(entry)` on `self.hzCosmetic.tools`. `applied()` returns each entry in force with its sources (a ruleset id, or `user`) and the elements it matches now; for procedural filters the engine runs the filter again (`ProceduralEngine.matches`). `suspend()` drops the provisional sheet and asks the worker to remove the user-origin one (`hz:removeCSS`); `resume()` applies everything again. `except()` stops an entry in this page at once, for "Keep showing" and for a deleted rule.
- `hz:tool.explain` takes `{ ruleset, entry }` items and answers the filter (rebuilt from its hosts and selector), the list's title, and the line in the list as the build assembled it (with includes inlined, so not always the line of the list's own file).
- `hz:tool.remove` takes the selector and removes the user's line `<host>##<selector>` for exactly the session's host; a line that names more hosts is refused (`shared-rule`, to be edited in My filters).
- The `tool-reveal` shortcut and the popup's "Show hidden" button start it. Limits: the top frame only, and elements a `:remove()` filter removed are gone and cannot be shown.

**Cosmetic source map.** The build packages `rulesets/content/<id>.json` gzipped as `content/source/<id>.json.gz`: every cosmetic and scriptlet filter with its source (`list:line`); 893 KB for the full core. The worker reads it to answer `hz:tool.explain` (fetch, `DecompressionStream`, find the entries whose selector is the one asked for and whose hosts cover the page) and keeps nothing afterwards. List updates use the same file as their cosmetic baseline (21.3). For a filter that came with an update, the source is the update unit's. Generic filters join it when generic cosmetic filtering is built.

### 19.10 Popup and dashboard

Popup:

- A tools row: **Block element**, **Zap**, **Show hidden**. A click sends `tool.start` and closes the popup. Disabled, with the reason, on pages where tools cannot run.
- **Your rules on this site (n):** opens a list of the user's lines whose scope covers this site, read from `userFilters.status.scopes`. Each line shows its text, a switch (on or off) and a delete button. Edits go through `shared/userFilters.ts`. After an edit the popup offers "Reload page to apply", by the same logic as the site switch.
- **Undo** appears while an undo copy exists that still fits the current text.
- A link to My filters.

Dashboard, tab **My filters:**

- A plain text editor with line numbers and a status column. 300 ms after the last keystroke the page compiles the whole text with the user's options (WASM loaded in the page) and marks every line: fine, dropped with the reason, switched off, pending. Compiling all of it is fast enough and gives the same answer as the real compile, budget included; `validateFilter` is for single lines (the page tools).
- **Apply** and **Revert**; nothing is written until Apply. **Import** appends a text file (a uBO "My filters" export works as it is); **Export** saves the text.
- Counts and the budget: "412 lines, 380 rules of 5,000". A list of problem lines that jumps to the line.
- Settings gets one new switch: show "Block element…" in the right-click menu (on by default).

### 19.11 Limits of the first version

- Tools work in the top frame. An element inside a frame cannot be picked; the frame itself can.
- Inside a shadow tree the host is picked.
- Picker rules are for the site they were made on. A rule for all sites is written in My filters.
- The picker makes plain selectors. Rules that need text matching (`:has-text()`) are written by hand.
- A new rule applies to other open tabs of the site when they next load.
- A page can make a tool quit by removing its overlay, and a page that hides its own root element (`html { display: none }`) hides the overlay with everything else.
- The injected tool exposes `self.hzTools.inspect()` in the extension's isolated world, which pages cannot reach; the end-to-end tests read the tool's state and the position of its controls through it, and click with the real mouse.

## 20. More bundled lists, and the first run

Blockers are compared first by what they block out of the box. Two things are missing after `core`: lists for other languages, and lists against cookie notices and similar annoyances.

**Catalog.** Each additional list is its own static ruleset, never merged into `core`, so it can be switched on alone and costs nothing while off. `lists/catalog.json` gains two fields per ruleset: `group` (`default`, `privacy`, `annoyances`, `regions`) and, for regional rulesets, `languages` (language codes such as `["de"]`).

- **Regions:** the regional lists uBlock Origin offers, with uBO's own mapping from list to languages. Both come from uBO's `assets.json` at the vendored commit (`scripts/vendor-ubo.mjs` already pins it), so they are data with a recorded origin, not typed in by hand: `node scripts/import-ubo-catalog.mjs` writes the `regions` and `annoyances` entries of the catalog, as `ubo-*` lists in `region-*` and `annoyances-*` rulesets.
- **Annoyances:** cookie notices as one ruleset (`annoyances-cookies`, uBO's "EasyList/uBO – Cookie Notices", with `role: "cookies"`); other annoyances (EasyList's newsletter, notification, chat and other annoyance lists) as another (`annoyances-other`).
- Every list's licence is read from its own header (`! License:`) by the import and recorded with the attribution and `redistributable`, as in section 16. A list that states no licence is left out of the catalog and named in `$importedFrom.leftOut` (11 of uBO's 38 regional lists on 2026-12-11). A stated licence the import cannot name is recorded as stated and marked not redistributable until someone checks it (4 lists), as is CC BY-NC-SA (Polish). A list that may not be redistributed is left out of `--distributable` builds.
- Guards in `scripts/build-rulesets.mjs`: the build fails if the catalog declares more than 90 rulesets or a list has no licence. `--check` validates the catalog and prints what a build would contain, without compiling (the unit tests use it).
- Limits: the manifest may declare 100 rulesets and enable 50 (section 2). The catalog stays under 90 so test and future rulesets fit. The build prints rule, regex and unsafe counts per ruleset; the Lists tab shows them next to what is still available.

Annoyance lists rely heavily on generic cosmetic filters, which apply in the Complete mode only (section 8), like every list's generic filters; their site-specific filters and scriptlets apply in Standard too.

**First run.** On `runtime.onInstalled` with reason `install`:

1. Enabled rulesets = the defaults, plus every regional ruleset whose `languages` contain the primary language of an entry of `navigator.languages` (as the worker sees it), of `chrome.i18n.getAcceptLanguages()` or of `chrome.i18n.getUILanguage()`; uBO Lite uses the first and the last. English needs none. Each one is enabled only if it fits the static rule and regex budgets (section 6); one that does not fit is reported, not forced. **[VERIFIED]** (Lists milestone): `--accept-lang=de-DE,de` changes `navigator.languages` in the worker and `getAcceptLanguages()`; `--lang` changes neither in headless Linux; Playwright's `locale` changes only `navigator.languages`. The tests use `--accept-lang`.
2. The dashboard opens once on a **welcome panel** (`#welcome`): what is on and why ("EasyList Germany, because your browser lists German"), what was left off and why, one question ("Also hide cookie notices?", which enables the rulesets with `role: "cookies"`), how to pin the toolbar button, and what "Block element…" in the right-click menu does. The test build does not open it by itself (it would get in every test's way); the tests open `#welcome`.

`sw/firstRun.ts` records what it did under `firstRun` in `storage.local`, and runs only while that record is missing: on an update it does not run at all, and where every start counts as an install (the test harness) it still runs once. The user's choices are never changed afterwards.

## 21. Keeping the lists current

The bundled lists are compiled into static rulesets at build time, and a static ruleset cannot change until the extension itself is updated. uBlock Origin Lite and AdGuard's MV3 extension accept that: their built-in lists update only with a new release of the extension. The BlockADe is loaded unpacked and has no store releases, so its lists would be as old as the last build. This section updates them in the browser, automatically and on request, and keeps a one-command rebuild for a fresh baseline.

### 21.1 The idea: the build is the baseline, an update is a delta

An update never replaces a static ruleset. It is a set of changes against the bundled version of that ruleset:

- **network rules:** bundled rules that are no longer in the list are disabled (`updateStaticRules`); new rules are added as dynamic rules with the same priorities;
- **cosmetic filters:** removed and added filters go into the runtime cosmetic data (19.3), tagged with the ruleset they belong to;
- **scriptlets:** if the ruleset's scriptlets changed at all, the whole updated set replaces the packaged one through the `userScripts` path (D8).

The result is exactly what a fresh build from the same list text would enforce: the same compiler and the same options, so the same rules. Order between static and dynamic rules of equal priority and action does not matter, because the set of rules is identical (section 2).

How much lists change, measured on 2026-12-11 with `scripts/m4/measure-drift.mjs`. The core ruleset was compiled from versions of uBlock filters, EasyList and EasyPrivacy of different ages, taken from uBO's list mirror on GitHub (`uBlockOrigin/uAssetsCDN`), all with today's compiler and `!#include` followed (21.2). Each version was compared with today's. Rules are compared as their JSON without the id.

| Age of the older version | Rules removed | Rules added | regex among added | redirect / modifyHeaders among added | Hiding filters removed / added | Scriptlet filters removed / added |
|---|---|---|---|---|---|---|
| 1 day | 11 | 19 | 1 | 2 | 3 / 22 | 15 / 19 |
| 3 days | 17 | 29 | 3 | 4 | 7 / 47 | 35 / 57 |
| 7 days | 67 | 108 | 11 | 8 | 74 / 90 | 134 / 136 |
| 14 days | 143 | 203 | 13 | 18 | 159 / 172 | 324 / 292 |
| 30 days | 254 | 449 | 25 | 25 | 293 / 390 | 530 / 525 |
| 90 days | 391 | 1,021 | 58 | 54 | 455 / 894 | 683 / 878 |

Core has 20,899 rules. Four of the added rules in every row are large merged rules (over 1,000 domains each, about 100,000 domains together); Chrome accepts dynamic rules of that size (section 2). Scriptlet changes touch many sites at once (one filter can name thousands of hosts), which is why scriptlets are replaced as a set and not patched.

### 21.2 Fetching

**What is fetched.** The URLs of the bundled lists of every enabled ruleset, as in `lists/catalog.json`. The build packages them in `rulesets/index.json`, each with the `sha256`, `bytes` and `fetchedAt` of the version that was compiled in (from `lists/cache/index.json`). Disabled rulesets are not fetched; a ruleset that is enabled later starts from its bundled version and is due at once. Subscribed lists (M4d) use the same fetcher.

**`!#include`.** uBlock filters is mostly made of includes: `filters.txt` names `filters-general.txt`, `filters-2020.txt` to `filters-2026.txt`, `ubo-link-shorteners.txt` and `filters-mobile.txt`, and `privacy.txt` names `resource-abuse.txt`. Until 2026-12-11 they were not followed (the compiler reported the directive), so the bundled uBlock filters lacked about 32,600 of their lines. `scripts/fetch-lists.mjs` follows them since then. Following them, measured on 2026-12-11: core grows from 17,988 to 20,899 rules (regex 159 to 344, redirect and modifyHeaders 702 to 1,049), hiding filters from 27,140 to 32,635 and scriptlet filters from 3,177 to 10,313. All of it stays within the build guards (section 6). Rules for following an include, the same as uBO's:

- the name is resolved against the URL of the list that contains it, and the result must have the same origin and lie in the same directory or below it; anything else is skipped and reported;
- one level only: an `!#include` inside an included file is reported, not followed (none exist today);
- the included text replaces the directive line, between the marker lines `! blockade-include: <url>` and `! blockade-include-end`, so conditional blocks (`!#if env_mobile`) around it keep working and the logger can name the file a filter came from;
- an include that fails to download fails the list, like any other part.

`scripts/fetch-lists.mjs` (build time) and the extension's fetcher use the same code: a dependency-free module `extension/src/shared/listText.ts`, which Node 22 imports directly. It joins a list's parts (with the `! blockade-source:` lines fetch-lists writes today), resolves includes through a `load(url)` function it is given, and reads `! Expires:`.

**Requests.** From the service worker, with `credentials: "omit"`, `cache: "no-store"`, `If-None-Match` or `If-Modified-Since` from the last answer, a 60-second timeout, at most 32 MB per file. Only `https:` (also after redirects). A `304` counts as checked and unchanged. The extension's own filter rules apply to its requests (section 2), so a system rule lets them through: `allow`, `initiatorDomains: [<extension id>]`, `requestDomains: [<hosts of every fetched URL>]`, `resourceTypes: ["xmlhttprequest"]`, priority `LIST_FETCH` (4500), id range `SYSTEM_RULES.LIST_FETCH`. It does not open those hosts to web pages (section 2).

**Checks on a download.** A file is refused, and the previous version kept, if its content type is `text/html` or its first non-blank character is `<` (a captive portal or an error page), if it is empty, or if it is less than half the size of the version compiled into the build. A download whose `sha256` equals the build's is "unchanged since the build".

**Storage.** Each file's text goes to IndexedDB `listText` under its URL. Its metadata goes to `storage.local` under `lists.fetch` (21.5). A file's text is replaced only by a newer download that passed the checks.

**Schedule.** A file is due when `checkedAt + interval` has passed. `interval` is its `! Expires:` value clamped to between 4 hours and 7 days, 1 day if it has none. Today that is 8 hours for uBO's `quick-fixes.txt`, 5 to 7 days for the other parts of uBlock filters and for EasyList, EasyPrivacy and AdGuard URL Tracking, and 1 day for Peter Lowe's list, which has no `! Expires:` line. After a failure the file is due again after 1 hour, then 4, then its interval. EasyList's and AdGuard's `Diff-Path` patches are not used in the first version: full downloads with conditional requests.

**Alarm.** The reconciler owns one alarm, `hz-lists`. While automatic updates are on, it must exist and fire at the earliest due time, but not earlier than 1 minute after the browser started, so updates never slow the start. Alarms do not survive a reinstall or every kind of restart (section 2), so the reconciler checks it on every run, like the context-menu item. When it fires, the update job (`sw/lists/update.ts`) fetches the due files of every enabled ruleset and writes the results; the reconciler does the rest.

**"Update now"** (dashboard) sends `lists.update { force: true }`: every file of every enabled ruleset is fetched at once, still with conditional requests, and the dashboard shows the progress per list. It works also while automatic updates are off.

### 21.3 Compiling an update

Run by the reconciler, like the user-filter compile job (19.2), when a ruleset's update unit is stale: its `hash` differs from the hash of the inputs. Inputs:

- the **effective text** of each of the ruleset's files: the downloaded text if it is newer than the build's (fetched after the build's `fetchedAt` and with a different `sha256`), otherwise the bundled version, which needs no download because it is unchanged;
- the compiler version, the ruleset's build options (`maxRules`, `maxRegex`, `trusted`, `merge`: packaged in `rulesets/index.json`), and the build id (`rulesets/index.json` `generatedAt` and `distributable`).

If no file is newer than the build's, the ruleset is on its bundled version: no unit, no delta. Otherwise:

1. Assemble the list text as the build does and compile it with `blockade-wasm` (`compile`, same options).
2. Ask `isRegexSupported` about every regex that is not in the bundled ruleset; compile again without the refused ones (as in 19.2).
3. **Sanity check.** If the update has fewer than 80 % of the network filters the build compiled for this ruleset (`networkFilters` in `rulesets/index.json`), refuse it as "looks truncated" and keep the previous state.
4. **Network delta.** Baseline: the packaged `rulesets/dnr/<id>.json`. Key: each rule's JSON without its `id` (the compiler's output is sorted and deterministic). Rules of the baseline that are not in the update: their ids go to `disable`. Rules of the update that are not in the baseline: they go to `dnr`, with new ids from the ruleset's dynamic range (section 6).
5. **Cosmetic delta.** Baseline: the packaged `content/source/<id>.json.gz`, which is `rulesets/content/<id>.json` (every cosmetic and scriptlet filter with its source), gzipped by the build. Hiding filters, exceptions and the lists' cosmetic switches (`$elemhide`, `$specifichide`, `$generichide`) are compared without their source; the removed and the added ones become the `d` records of 19.3 for this ruleset.
6. **Scriptlets.** If the ruleset's scriptlet filters, compared without their source, differ from the baseline, the unit keeps the whole updated set for the `userScripts` path.
7. **Budget**, all or nothing per ruleset: the added rules must fit what is left of the update budget (section 6) and the disabled rules what is left of the 5,000 the browser allows. If they do not fit, the ruleset keeps its previous state (an earlier update, or the bundled version), and its state is `over-budget`.
8. Store the unit in IndexedDB `listUnits` under `bundled:<id>`: `{ hash, buildId, disable, dnr, cs, scriptlets?, counts, report }`. Write the ruleset's state to `lists.state` (21.5).

A unit whose `buildId` is not the current build's is stale. After a rebuild, the new build becomes the baseline, and downloads older than the new build's own versions are no longer used: `lists.state` records the build its texts were checked against, and texts recorded for another build are ignored until the next check downloads the files again.

Merged rules (section 5, rule 4) make some changes look bigger than the filters: a host added to a list changes the merged rule it joins, so that bundled rule is disabled and the merged rule is added whole (Chrome accepts dynamic rules with very long domain lists, section 2).

Measured natively: compiling the full core takes 0.96 s and peaks at 316 MB. **[VERIFIED]** (M4u) in WASM in the service worker: 1.06 s, an 18.5 MB JSON result, and the module's memory grows to 209 MB, which is released when the idle worker stops. So the compile job stays in the worker; no offscreen document is needed.

### 21.4 Applying an update

The reconciler, on every run, for each enabled ruleset whose state is `updated` and whose unit belongs to the current build:

- **Dynamic rules:** the ruleset's range holds exactly `unit.dnr`.
- **Disabled static rules:** `getDisabledRuleIds({ rulesetId })` must equal `unit.disable`; the difference is applied with `updateStaticRules`. For every other ruleset the set must be empty. The browser does not reliably keep this set: in the test harness every browser start is a fresh install and clears it (section 2), so it is checked on every run, not only when an update arrives.
- **Order, so that blocking is never weaker during the switch:** when an update arrives, add its dynamic rules first, then disable the old static ones. When going back to the bundled version, enable the static rules first, then remove the dynamic ones.
- **Cosmetic delta:** the `d` records go into the `cs:` refill (19.3). The bundled-list deltas come after the user's filters and before subscribed lists in the 8 MB budget.
- **Scriptlets:** if the unit carries an updated set and `chrome.userScripts` is available, the ruleset's packaged scriptlet files are left out of the `hz-scriptlets-*` registrations, and the updated set is registered as user scripts (`hz-upd-<ruleset>-<world>`): the same lookup structure as the packaged file, built by the same generator (`shared/scriptletGen.ts`, which the build uses too) from the packaged scriptlet sources (`scriptlets/registry.json`) and the updated arguments (section 8, D8). Scriptlets uBO marks as isolated-world run in the user-script world. Without `userScripts`, the packaged scriptlets stay as built and the ruleset's status says "scriptlets not updated".

Network changes take effect at once. Cosmetic filters and scriptlets reach a page when it next loads.

### 21.5 Storage, settings, messages

| Where | Key | Content |
|-------|-----|---------|
| `storage.local` | `settings.listUpdates` | `"auto"` (default) or `"manual"` |
| | `lists.fetch` | per URL: `{ etag?, lastModified?, sha256, bytes, fetchedAt, checkedAt, interval, failures, error? }`. Not in `RECONCILE_KEYS`: a check that changes nothing does not run the reconciler. |
| | `lists.state` | per ruleset: `{ build, texts?: { <url>: sha256 }, frozen?: true }`: which downloaded texts to compile, checked against which build. In `RECONCILE_KEYS`. Written by the update job (and `frozen` by the dashboard). |
| | `lists.status` | per ruleset, derived by the compile job: `{ state: "bundled" \| "updated" \| "refused" \| "over-budget" \| "error" \| "frozen", reason?, at, newest?, counts?, scriptlets? }`. Not in `RECONCILE_KEYS`. |
| | `lists.checked` | time of the last check |
| IndexedDB `blockade` | `listText`, `listUnits` (`bundled:<id>`) | as above |

`counts`: rules added and disabled, regex and unsafe among the added, hiding filters added and removed, scriptlet set replaced or not, the age of the newest text.

One new message, from extension pages only (checked as in 19.1): `lists.update { force }` runs the update job now and answers when it has finished, with a summary per ruleset. Freezing a ruleset is a configuration write from the dashboard, not a message. Every write to `lists.fetch` and `lists.state`, by the dashboard, the update job or the compile job, goes through `storage.ts` under the `hz-config` lock.

### 21.6 What the user sees

Dashboard, Lists tab:

- A switch **Update lists automatically** (on by default) and a button **Update now**, with "Last checked 10 minutes ago".
- Per ruleset, one line: "Bundled version from 10 Dec. Updated 11 Dec, 08:00: 19 rules added, 11 removed, 22 hiding rules added", or "Same as the bundled version", or the problem in plain words: a failed download with its error and time, "looks truncated, kept the previous version", "changed too much since this build; rebuild the extension", "scriptlets not updated: switch on Allow User Scripts" with the link of D8.
- Per ruleset, **Use the bundled version**: freezes the ruleset (`frozen`), removes its delta, and stops updating it until the user switches updates on for it again. This is the way back when an update breaks something.
- If automatic updates are on and a ruleset has not been updated successfully for 14 days, the Lists tab shows a warning line, and the dashboard's tab label carries a dot.

The popup shows nothing new.

**Rebuilding.** `npm run update-lists` runs `fetch-lists`, `build-rulesets` and `package` in one go. Then press Reload on the extension's card. The new build is the new baseline, so the deltas start again from zero. This is also the answer to "changed too much since this build".

### 21.7 Privacy and trust

- The only requests for lists are to the URLs of the bundled lists and of the user's subscriptions (section 16), without cookies, with conditional headers only. Nothing about the user or the browsing is sent.
- A list fetched at runtime from its catalog URL is trusted as much as the same list was at build time, because the build fetched it from the same URL. A subscription is untrusted unless the user marks it (section 16).
- Updates never change code: scriptlets are packaged functions with arguments from the list (D8).

### 21.8 Limits of the first version

- Scriptlet updates, which carry most fixes for sites like YouTube, need "Allow User Scripts" switched on. Network and cosmetic updates do not.
- No diff patches: changed files are downloaded whole (core is about 7 MB of text; most checks end in `304`).
- A distributable build does not fetch lists it was built without, such as Peter Lowe's list.
- Generic cosmetic filters join the delta when generic cosmetic filtering is built (M3).

## 22. Popup filters

`$popup` filters name addresses that must not open in a new tab. They were the largest group of filters the compiler dropped: 2,872 of the 4,611 dropped from core with the lists of 2026-12-22. The platform facts below are in VERIFIED.md, "Popup filters".

### 22.1 Why the worker does it

A declarativeNetRequest rule sees a request, not the tab it belongs to: `main_frame` is the same for a popup and for a link the user follows. A rule made from `||example.com^$popup` would block the site itself, so it would broaden the filter (section 5, rule 1).

The browser does announce each tab that a page opens, once, with `webNavigation.onCreatedNavigationTarget`: the new tab, its first address, and the tab and frame that opened it. The worker checks that against the popup rules and closes the tab. This is one short job per tab a page opens and none per request, so it fits D2.

Nothing holds the new tab's request back meanwhile. The tab closes about 30 ms after the click (60 ms when the worker was asleep), and against a server on the same computer the request got out first every time. A distant server needs longer to connect to, but nothing is promised there either. So popup filters keep pages off the screen; they do not keep the server from hearing about the visit. A network filter does that, and most ad hosts have one as well.

### 22.2 What the compiler makes of them

`crates/blockade-filters/src/popup.rs` turns a filter with `popup`, and the popup part of `all`, into a record in `content.popup`:

- the address it opens: `to`, `notTo` (hosts), `urlFilter` (declarativeNetRequest's syntax) or `regex`, `matchCase`;
- the document that opens it: `from`, `notFrom` (`domain=`), `thirdParty` (`3p`, `1p`);
- `priority` in the bands of section 6 (10 block, 20 exception, 30 important; +100 for the user's filters) and `allow`. The highest priority decides; an exception wins a tie.

A regex here is run by JavaScript, not by the browser's RE2, so lookaround is allowed and there is no memory limit. The compiler checks its syntax. An untrusted subscription's regex is dropped (`untrusted:popup-regex`): a hostile one could block the worker with catastrophic backtracking.

What cannot be expressed is dropped and reported as everywhere: a modifier on a popup filter (`popup-modifier`), conditions the event does not carry (`popup-condition-unsupported`), a filter with no address and no opener (`pattern-too-broad`), negated entities (`domain-negated-entity`; the others are expanded, section 5).

The build writes the bundled rulesets' popup rules to `rulesets/popup/<id>.json`. A list update, the user's filters and a subscription carry theirs in their compile unit. The reconciler puts the rules of every enabled source together into one record, IndexedDB `listUnits` → `popup`, which is all the worker reads when a tab opens.

### 22.3 Checking a tab

`sw/popups.ts`:

1. **The tab opens.** The worker checks the first address. A match closes the tab.
2. **The tab is forwarded.** Ad servers often open a harmless address that forwards to the listed one. A tab that passed stays a candidate for 10 seconds, as in uBO (`tmp.popup.<tabId>`: the opener's tab and frame and the time, no address). `cosmetic.js` in the first document of a new tab (`history.length === 1`, top frame) sends `hz:popup`, and the worker checks the address the browser reports for that document. When strict blocking stopped the address, its warning page asks instead, so a listed popup is closed and does not leave a warning behind.

The opener is the document that opened the tab: for a frame, the frame's host decides `domain=` and `3p`.

A tab stays open, whatever the filters say, when:

- no web page opened it: typed addresses, bookmarks, other programs, other extensions;
- blocking is off for the opener's site or for the address it opens (trusted sites, the administrator's included), or one of the two tabs is paused;
- the user chose "Open it this time" or "Don't warn me again" for that host (section 8);
- it opens the link the user pressed last in the opener, as in uBO. `cosmetic.js` notes the address of a link on a trusted `mousedown`, Enter key or `contextmenu`, in its isolated world, where the page cannot write. The worker reads it from the opener only when a filter matched. An opener that does not answer within a second gets the benefit of the doubt;
- the pop-up checkbox in the dashboard's Sites tab is off (`settings.popups`).

### 22.4 What the user sees

The toolbar popup lists the tabs this page tried to open and that were closed, each with the filter and its list, "Open it", and "Allow from now on", which adds `@@||host^$popup,domain=opener` to the user's filters. The list is `tmp.popups` (at most 50 entries; an entry goes when the opener's tab closes). Tabs closed in a private window are not listed, because the list is written to disk.

### 22.5 Limits of the first version

- **Popunders** (`$popunder`: the page opens itself in the new tab and sends the old tab to the ad) are not handled; those filters are dropped.
- **A late forward:** a page that waits until it has loaded and then forwards by script adds a history entry, so the landing page's `history.length` is 2 and it does not ask. A longer rule would also ask for pages the user went on to.
- **A clicked link that forwards** to a listed address is closed, as in uBO: only the link's own address is spared.
- Neither the logger nor the Doctor knows popup filters. The toolbar popup names the filter and undoes it.

## 23. Tracking links

Some links lead through a service that counts the click or shortens the address, and carry their destination in themselves: `https://www.google.com/url?q=https%3A%2F%2Fexample.com%2F`. A `$urlskip` filter names such links and the steps that take the destination out. The BlockADe goes to the destination without asking the service. The browser facts below are in VERIFIED.md, "Link skipping".

### 23.1 Why a page does it

A declarativeNetRequest rule can move text from one address into another (`regexSubstitution`), but it cannot decode it, and nearly every destination is percent-encoded or in base64. A redirect to an undecoded address is broken. So the rule redirects the navigation to a page of the extension, `ui/skip/index.html`, with the link in the fragment, and that page takes the steps. No request goes out in between, the worker is not needed, and it works while the worker sleeps.

### 23.2 What the compiler makes of the filters

`crates/blockade-filters/src/urlskip.rs` turns a filter into a record in `content.urlskip`: the link's address (`to`, `notTo`, and `urlFilter` or `regex`, `matchCase`) and the `steps`, which are uBlock Origin's: `?name`, `&n`, `/regex/`, `#`, `+https`, `-base64`, `-safebase64`, `-uricomponent`. `@@||host^$urlskip` becomes a record with `allow`.

Dropped and reported: filters for anything but the document (`urlskip-not-document`), conditions the page cannot check (`urlskip-condition-unsupported`: `domain=`, `3p`, `method=`, `header=`), other exceptions (`urlskip-exception-unsupported`), unknown steps (`urlskip-invalid`), and every `$urlskip` of an untrusted subscription (`untrusted:urlskip`), because such a filter decides where a navigation ends.

uBO's `-blocked` step (follow the link even when the service is blocked) is left out, and the filter counted under `approximated`. A link to a blocked site shows the warning page of section 8, which names the destination and offers to go there. So the user learns that the link passes a blocked service, and still gets on with one click.

### 23.3 The browser rules

The build writes the bundled rulesets' records to `rulesets/urlskip/<id>.json`; an update, the user's filters and a subscription carry theirs in their compile unit. The reconciler puts the records of every enabled source into one, IndexedDB `listUnits` → `urlskip`, and makes the browser rules of it (`sw/urlskip.ts`, `skipConditions` in `shared/urlskip.ts`): `redirect` for `main_frame` GET requests at priority `URLSKIP` (9), ids `SYSTEM_RULES.URLSKIP`.

A redirect that passes the address on needs a `regexFilter`, and a compiled regex must fit in 2 KB. So filters with the same hosts share a rule, as alternatives, as long as `isRegexSupported` accepts the regex; two or three fit. The 242 filters of core need 128 rules. At most 200 are made (section 6); filters without a rule are counted in the Privacy tab.

### 23.4 The way to the destination

1. `ui/skip/index.html` reads the link from its fragment, and the records from IndexedDB. The first record that matches and whose steps end in a web address decides. The destination must be `http:` or `https:` and differ from the link.
2. It goes on through `ui/skip/go.html`, a page in the manifest's `sandbox`: no extension APIs, no origin. A navigation started by the extension's own page counts as the extension's, and because the extension has access to the site, the request would carry the site's `SameSite=Strict` cookies. From the sandboxed page it is an ordinary request from another site, as it would have been from the service. No referrer is sent.
3. Both steps replace the history entry, so Back leads to the page with the link.
4. The destination is an ordinary navigation: every rule applies to it, strict blocking and popup filters included. A destination that is itself a tracking link takes the same way again.
5. **A link that cannot be read** (the service changed its format) must still open. The page sends `urlskip.pass`; the worker records `{ tabId, host }` in `tmp.urlskip.pass`, which the reconciler turns into a session `allow` at the same priority for that host's documents in that tab, and the page opens the link itself. The entry goes when the tab closes. Blocks are above priority 9 and still apply.

The page is web accessible, because a redirect target has to be. A web page can therefore send the user there, with a link of its own. It gains nothing: the destination comes from the link by the filters' steps, and a page can navigate to any address without us. In a frame the page does nothing.

### 23.5 Switching it off

- The Privacy tab's "Skip tracking links" (`settings.urlskip`, on when absent; part of the exported configuration). The reconciler removes the browser rules. The records stay for the warning page, and for a navigation already on its way.
- `@@||host^$urlskip` in My filters, and turning blocking off for the service's site: the trusted-site rule is above priority 9.
- **Private windows.** The browser does not open an extension's pages there, so the redirect would end in an error, and a rule cannot tell a private window from another. While the user allows the extension in private windows, the browser rules are left out everywhere and the Privacy tab says so.

### 23.6 Limits of the first version

- Only links that carry their destination. A shortener that keeps it on its server has to be asked.
- Navigations only: an address opened by typing, a link or a script. A tracking address inside a frame is loaded as it is.
- The logger shows these redirects as "Tracking links", without the filter's name.
- A `$urlskip` filter names the link's address, never the page it is on.

## 24. Updates of the extension itself

Lists update in the browser (section 21). The extension's code, the scriptlet library and the compiler do not: a browser updates extensions from a store or by policy, and The BlockADe is loaded from a folder. This section is about that case. The browser facts are in VERIFIED.md, "Updates".

### 24.1 The three parts

An extension cannot write into its own folder, and The BlockADe never runs code it downloaded (section 16). So an update has three parts, and the extension does the first and the last:

1. **Know:** the extension asks GitHub once a day for the newest release and says so when it is newer (24.2).
2. **Put:** the new files are written into the folder, by the updater script (24.4), by `npm run update` for a build from the source, or by hand.
3. **Load:** the extension notices that its folder holds another build and reloads itself (24.3).

All of it applies only when `chrome.management.getSelf()` reports `installType: "development"`, which is "Load unpacked". Otherwise there is no alarm, no request and no notice.

### 24.2 Asking for the newest release

`sw/appUpdate.ts`, run by the alarm `hz-app-update` (every 30 minutes, set by the reconciler) when a day has passed, 4 hours after a failure, or at once by "Check now" in the About tab:

- `GET https://api.github.com/repos/Sinamirshahi/BlockADe/releases/latest`, with `credentials: "omit"` and `If-None-Match`. Drafts and pre-releases are not in the answer.
- From the answer only the version number, the date and the archive's checksum are taken, each checked for its form, and only when the archive is there (`shared/release.ts`). The links the user sees are made from the version number. Nothing else in the answer is used or shown.
- The host is part of the `LIST_FETCH` rule (section 21.2), so the user's own filters do not stop the question.
- The result is in `app.update`: `{ checkedAt, nextAt, etag, latest, error, hidden, reloadedFor }`.

A newer version is announced in the popup and on top of the dashboard, with a link to its release page and "Not now", which silences that version. The About tab always shows the state, and has the switch (`settings.appUpdates`, on when absent; part of the exported configuration). A build made from the source (`distributable` is not true in `rulesets/index.json`) is told to run `npm run update` instead of a download, because a release holds fewer lists.

### 24.3 Loading a new build

**The build id.** `extension/build.mjs` hashes all files of a build. The id is in the worker's code, in `build.json`, and in the manifest's `version_name`: `0.2.0 (lists 2026-12-27, build 1a2b3c4d)`. The same input gives the same id.

**Noticing.** The worker reads `manifest.json` and `build.json` from its folder (an extension's `fetch` of its own files reads the disk) and compares the id with its own. Its own id, not that of `chrome.runtime.getManifest()`: when files are replaced while the browser is closed, the browser starts with the new manifest and the new pages but with the **old** worker and the old static rules, and stays so until a reload. The worker looks every 30 minutes and at every browser start.

**A copy that is not complete** must not be loaded. Whoever writes a build writes `manifest.json` last (the updater, `npm run package`, and the order of files in the archive), and the ids in `manifest.json` and `build.json` must agree.

**Reloading.** `chrome.runtime.reload()`. The new worker runs after about a second and a half, `onInstalled` runs the reconciler, dynamic rules and settings are kept, web pages stay open. What ends is `storage.session` (refilled), session rules made from `tmp.` keys, and the extension's own pages. So the worker waits while one of the extension's pages is open, a tab is paused, temporary firewall rules are in force, or a page tool or the Doctor is at work. Meanwhile the popup and the dashboard offer "Load it now". It reloads once per build id (`reloadedFor`), so a reload that changes nothing is not repeated.

### 24.4 The updater script

`blockade-update.mjs` is part of every release: one file, for Node 20 or newer, without dependencies (`scripts/blockade-update.mjs` and `scripts/updater.mjs`, bundled by `npm run release`).

`node blockade-update.mjs <folder> …` brings each folder to the newest release:

- It downloads the archive, compares its SHA-256 with the `.sha256` file and with the digest GitHub reports, and checks every name (plain relative paths, nothing in `_metadata/`), the manifest's name and version, and the size.
- It writes each file beside the old one and renames it, `manifest.json` last, then removes the files the new build does not have. The browser's `_metadata/` and anything else in the folder stay.
- It fills a new or empty folder, and refuses one that holds something else. It leaves a build from the source alone unless told `--force`. `--check` only says what it would do.

The user runs it, by hand or from cron or the Task Scheduler (README). `npm run package` writes its folders with the same function.

### 24.5 Trust

An update is as trustworthy as the GitHub account that publishes it. The checksum shows that the download is complete and is the one GitHub has; it does not protect against someone who can publish releases. Releases are built by GitHub Actions from a tag (24.6), so the source of each one can be looked up.

### 24.6 Tests and releases on GitHub

- `.github/workflows/test.yml`, on every push to `main` and every pull request: today's filter lists, all rulesets, type check, unit tests, compiler tests, and the end-to-end suite in four parts, with the timing tests alone. The token is read-only.
- `.github/workflows/release.yml`, on a tag `v<version>`: checks that the tag, the manifest and CHANGELOG.md agree, runs the tests, builds the distributable archive from the same lists the tests used, loads it in the browsers of the runner (`check-release.mjs`), and publishes the archive, its checksum and the updater. Only the publishing job may write.
- `npm version <x.y.z>` changes `package.json` and the manifest, commits and makes the tag. Nothing is published without a tag: there are no scheduled releases, since the lists update by themselves.
- Actions are GitHub's own, pinned to a commit.
- `fetch-lists` refuses an error page or a file less than half its last size, like the extension's own updates.

### 24.7 Limits

- Without the updater or a hand the new version stays an announcement.
- Between the new files and the reload, at most half an hour while the browser runs, new pages work with the old worker.
- "Developer mode" must stay on, as for every extension loaded from a folder: with it off, a reload leaves the extension disabled.
- Version 0.1.0 has none of this: the first update from it needs "Reload" on the extension's card.

### 24.8 The new name

The project got its name with version 0.3.0 (2026-12-27); the repository, the packages, the crates, the scripts and the archive are named after it. Data from before keeps working, and is recognised by its form:

- an exported configuration is imported whatever word stands before `-config` in its `format` (`shared/configText.ts`);
- the updater script accepts a folder whose `rulesets/index.json` is one of ours (`scripts/updater.mjs`);
- since 0.3.1 the IndexedDB database is called `blockade`. When it is first made, it takes over what a database of another name holds, and deletes that one (`shared/idb.ts`). If that fails, lists are downloaded and compiled again.

The prefix `hz` in ids, message types and test variables is only an abbreviation.

Version 0.2.0 does not announce 0.3.0 or later: it looks for an archive under another name.
