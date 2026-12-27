# Changelog

Each part is also the text of that version's [release](https://github.com/Sinamirshahi/BlockADe/releases).

## 0.2.0 (2026-12-27)

Pop-up tabs are closed, tracking links open at their destination, more of the filter lists is used, and new versions announce themselves.

### New

- **Pop-ups:** a tab that a page opens is closed when a filter list names its address. The toolbar popup lists what was closed, with "Open it" and "Allow from now on". A link you click yourself stays open.
- **Tracking links:** a link that leads through a service such as `google.com/url?q=…` opens at its destination, and the service is not asked. If the service is blocked, the warning page says where the link leads and offers to go there. The switch is in the dashboard's Privacy tab. It is not active while the extension is allowed in private windows.
- **More filters work:** `redirect-rule` and `domain=example.*`. Of the main lists, about 900 filters are now left out as impossible in Manifest V3; in 0.1.0 it was 4,600.
- **New versions:** The BlockADe asks GitHub once a day whether there is a newer release and tells you in its popup. When new files are in its folder, it loads them by itself. The switch is in the dashboard's About tab.
- **`blockade-update.mjs`:** a script that puts the newest release into the extension's folder, for you or for a daily schedule. The [README](https://github.com/Sinamirshahi/BlockADe#update-the-extension) explains it.

### Better

- Filter lists of 27 December 2026, and uBlock Origin's scriptlets of 25 December 2026.
- Checkboxes in the dashboard no longer show their old value for a moment.

### Update from 0.1.0

Unzip `blockade-0.2.0.zip` over the extension's folder, or run `node blockade-update.mjs <folder>`. Then click **Reload** on the extension's card once; later versions load by themselves. Your settings stay.

### Install

1. Download `blockade-0.2.0.zip` below and unzip it into a folder of its own, one per browser.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`), switch on **Developer mode**, click **Load unpacked**, and choose that folder.
3. For fixes that arrive with list updates, YouTube's among them, also switch on **Allow User Scripts** on the extension's details page.

Chrome, Edge or Brave with Chromium 145 or newer. The archive holds only the filter lists that may be passed on; Peter Lowe's list and five regional lists are left out for their licences.

## 0.1.0 (2026-12-11)

The first release: network blocking, hiding and scriptlets from the lists uBlock Origin uses, page tools, the per-site firewall, the logger, the Breakage Doctor, privacy switches, profiles and schedules, Full Blockade, and lists that update in the browser.
