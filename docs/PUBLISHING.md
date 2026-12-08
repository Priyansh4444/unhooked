# Packaging and publishing

Unhooked ships to Chromium browsers (Manifest V3 service worker) and Firefox (Manifest V3 event page). A Safari (Manifest V2) build is generated but untested.

## Produce the packages

```sh
bun install
bun run check
bun test
CHROME_PATH=/path/to/chromium MINIFY=1 bun run e2e chrome
FIREFOX_PATH=/path/to/firefox MINIFY=1 bun run e2e firefox
bun run package
```

`bun run package` writes `dist/chrome/`, `dist/firefox/`, `dist/safari/` and a reproducible ZIP for each (`dist/unhooked-<browser>-<version>.zip`: sorted entries, fixed timestamps). Each contains only the manifest, bundled scripts and styles, the popup and icons. Load the unpacked directory once before uploading to check the actual package. For Firefox review, `bun run package:firefox:review` adds the source tree.

## Validate before submitting

Check each supported site in a signed-in browser: home, profiles, direct posts, search, messages, newly loaded posts, SPA navigation, pause and resume, turning a site off, presets, and popup keyboard navigation. Check focus mode on YouTube (watch page, theater, leaving theater, Home), X and Excalidraw, with both **This tab** and **All tabs** memory, and the badge. Check Twitch pills and preview cards in a live chat. Stubbed e2e pages do not establish signed-in coverage.

The listing should present Unhooked as an independent Unhook-style extension, keep the upstream MIT attribution, and not imply affiliation with the commercial Unhook product or any supported site. Use screenshots of the real popup.

## Store submission

Use the Chrome Web Store, Microsoft Edge Add-ons, or addons.mozilla.org dashboards (Brave installs from the Chrome listing). Prepare a description, screenshots and a support URL; the privacy policy is [PRIVACY.md](../PRIVACY.md), linked from GitHub. This repository does not publish automatically.

Permission justifications must match the manifest:

- `storage`: settings and the Twitch link log, stored locally.
- `tabs`: opening the popup on the current site, and the time tracker knowing which site is in front.
- `alarms`, `idle`: the time tracker counting while a site is in use, and stopping when the user steps away. What it records, including time per channel or account on the social sites and posts seen per account on X (both off until the user turns them on), stays in the browser and is listed in the README's privacy section; store listings must disclose it.
- `activeTab`: film mode's screenshots, of a tab where the user started it.
- `scripting`: starting the wand, film mode and hover previews when the user asks.
- `favicon` (Chromium): icons beside sites on the time page, from the browser's own cache.
- Optional host access: one site for the wand there, or all sites for film mode's screenshots, each requested only when first needed.
- Host access: exactly the supported sites (to apply local CSS) and the Twitch link lookup hosts listed in the README. The lookups only run for links in Twitch chat while link pills are on.

There is no remote service, telemetry or account. Keep these statements accurate if behaviour changes, and list new permissions or lookup hosts in the release notes.

## Firefox's data declaration

addons.mozilla.org requires `data_collection_permissions` in the manifest. Unhooked declares `websiteContent`: while Twitch pills are on, links seen in chat go to the lookup services the README lists, and their domains to the icon service. With channel counting on, a channel's picture is fetched from the image server its own page just loaded it from (no cookies, no referrer); weigh whether that also needs `browsingActivity` before the next Firefox submission. Settings and time history never leave the browser. Check the zip with `bunx addons-linter dist/unhooked-firefox-*.zip` before uploading.
