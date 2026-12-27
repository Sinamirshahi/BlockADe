# Changelog

Each part is also the text of that version's [release](https://github.com/Sinamirshahi/BlockADe/releases).

## Unreleased

### Changed

- **Complete is now the default mode.** It also applies the hiding rules that lists have for every site, so blocked ads leave fewer empty boxes behind, and the annoyance lists work in full. If you never chose a default mode, you move to Complete with this version; a mode you chose stays. Should a site miss something, set it to Standard with the slider in the toolbar popup, or find the rule with "Show hidden" or the Doctor. The default for all sites is in the dashboard's Sites tab.

### Fixed

- The Lists tab said that generic hiding rules were not applied yet. They have been since 0.1.0, in the Complete mode.

## 0.3.1 (2026-12-27)

The new name now goes all the way down: the extension's internal storage uses it too. Your settings, stored lists and backups from older versions keep working.

### Update from an older version

Unzip `blockade-0.3.1.zip` over the extension's folder, or run `node blockade-update.mjs <folder>`. Then click **Reload** on the extension's card once; later versions load by themselves. Your settings stay.

### Install

1. Download `blockade-0.3.1.zip` below and unzip it into a folder of its own, one per browser.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`), switch on **Developer mode**, click **Load unpacked**, and choose that folder.
3. For fixes that arrive with list updates, YouTube's among them, also switch on **Allow User Scripts** on the extension's details page.

Chrome, Edge or Brave with Chromium 145 or newer. The archive holds only the filter lists that may be passed on; Peter Lowe's list and five regional lists are left out for their licences.

## 0.3.0 (2026-12-27)

The extension is now called **The BlockADe** and has a new logo. The only AD that gets through is the one in the name.

### New

- **Name and logo:** AD behind a road barrier. The project's address is now [github.com/Sinamirshahi/BlockADe](https://github.com/Sinamirshahi/BlockADe); the old one forwards to it. Backups from older versions can still be imported.

### Fixed

- On a slow or busy computer, an element could stay hidden although you had made an exception for it ("Keep showing on this site", or a rule in My filters).

## 0.2.0 (2026-12-27)

Pop-up tabs are closed, tracking links open at their destination, more of the filter lists is used, and new versions announce themselves.

### New

- **Pop-ups:** a tab that a page opens is closed when a filter list names its address. The toolbar popup lists what was closed, with "Open it" and "Allow from now on". A link you click yourself stays open.
- **Tracking links:** a link that leads through a service such as `google.com/url?q=…` opens at its destination, and the service is not asked. If the service is blocked, the warning page says where the link leads and offers to go there. The switch is in the dashboard's Privacy tab. It is not active while the extension is allowed in private windows.
- **More filters work:** `redirect-rule` and `domain=example.*`. Of the main lists, about 900 filters are now left out as impossible in Manifest V3; in 0.1.0 it was 4,600.
- **New versions:** The BlockADe asks GitHub once a day whether there is a newer release and tells you in its popup. When new files are in its folder, it loads them by itself. The switch is in the dashboard's About tab.
- **An updater script** that puts the newest release into the extension's folder, for you or for a daily schedule. The [README](https://github.com/Sinamirshahi/BlockADe#update-the-extension) explains it.

### Better

- Filter lists of 27 December 2026, and uBlock Origin's scriptlets of 25 December 2026.
- Checkboxes in the dashboard no longer show their old value for a moment.

## 0.1.0 (2026-12-11)

The first release: network blocking, hiding and scriptlets from the lists uBlock Origin uses, page tools, the per-site firewall, the logger, the Breakage Doctor, privacy switches, profiles and schedules, Full Blockade, and lists that update in the browser.
