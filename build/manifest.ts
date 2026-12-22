import { LOOKUP_HOSTS, SITE_HOSTS, type SiteId } from "../src/sites/hosts.ts";
import pkg from "../package.json" with { type: "json" };

export type Target = "chrome" | "firefox" | "safari";

/** Sites whose hide controls run through the shared social content script. */
export const SOCIAL_SITES = [
  "x",
  "reddit",
  "instagram",
  "tiktok",
  "facebook",
  "linkedin",
  "threads",
] as const satisfies readonly SiteId[];

/** Content bundles (`src/sites/<name>/content.ts`) and the stylesheets each one ships. */
export const BUNDLES = {
  youtube: ["controls.css"],
  x: ["style.css"],
  // Its stylesheets are made from the control registry, one per site.
  social: [],
  excalidraw: ["style.css"],
  twitch: ["style.css"],
  // Wand removals and hover previews, on every supported site.
  custom: [],
  // Injected by the popup on demand, never listed in content_scripts.
  wand: [],
  film: [],
  preview: [],
} as const;

export const ICONS = {
  "16": "icon-16.png",
  "32": "icon-32.png",
  "48": "icon-48.png",
  "128": "icon-128.png",
};

/**
 * The one description of the extension's manifest. Chrome (MV3 service worker), Firefox (MV3
 * event page) and Safari (MV2) differ in a handful of fields; those are the `target` branches.
 */
export function createManifest(target: Target, extraContentScripts: object[] = []) {
  const firefox = target === "firefox";
  const mv2 = target === "safari";

  const hostPatterns = [...Object.values(SITE_HOSTS).flat(), ...LOOKUP_HOSTS].map(
    (host) => `${firefox ? "*" : "https"}://${host}/*`,
  );
  const patterns = (...sites: SiteId[]) =>
    sites.flatMap((site) => SITE_HOSTS[site].map((host) => `*://${host}/*`));

  // CSS comes from the manifest so it applies before first paint and needs no script cleanup.
  const contentScript = (
    bundle: keyof typeof BUNDLES,
    matches: string[],
    run_at: string,
    css: readonly string[] = BUNDLES[bundle],
  ) => ({
    matches,
    ...(css.length && { css: css.map((file) => `sites/${bundle}/${file}`) }),
    js: [`sites/${bundle}/content.js`],
    run_at,
  });

  const action = {
    default_icon: ICONS,
    default_title: "Unhooked",
    default_popup: "ui/popup/index.html",
  };

  return {
    manifest_version: mv2 ? 2 : 3,
    name: "Unhooked",
    description:
      "Hide feeds on YouTube, X, Reddit and more, or remove anything with a magic wand. Film mode for clean screenshots.",
    version: pkg.version,
    author: "Pronsh",
    icons: ICONS,
    homepage_url: "https://github.com/Priyansh4444/unhooked",
    ...(firefox && {
      browser_specific_settings: {
        gecko: {
          id: "unhooked@pronsh.dev",
          // The first version that can show this at install.
          strict_min_version: "140.0",
          // What leaves the browser: links in Twitch chat, looked up to preview them, while
          // pills are on. Time history and settings never do.
          data_collection_permissions: { required: ["websiteContent"] },
        },
        gecko_android: { strict_min_version: "142.0" },
      },
    }),
    permissions: mv2
      ? ["alarms", "idle", "storage", "tabs", ...hostPatterns]
      : [
          "activeTab",
          "alarms",
          "idle",
          "scripting",
          "storage",
          "tabs",
          ...(firefox ? [] : ["favicon"]),
        ],
    ...(!mv2 && { host_permissions: hostPatterns }),
    // Only when asked: one site for the wand on a page Unhooked doesn't cover, or all of them for
    // film mode's screenshots or chat link previews, the first time they're needed.
    ...(mv2
      ? { optional_permissions: ["<all_urls>"] }
      : { optional_host_permissions: ["<all_urls>"] }),
    background: mv2
      ? { scripts: ["background.js"], persistent: false }
      : firefox
        ? { scripts: ["background.js"] }
        : { service_worker: "background.js" },
    [mv2 ? "browser_action" : "action"]: action,
    options_ui: { page: "ui/transfer/index.html", open_in_tab: true },
    commands: {
      "toggle-site": {
        suggested_key: { default: "Alt+Shift+S" },
        description: "Turn Unhooked on or off for this site",
      },
      "film-mode": {
        suggested_key: { default: "Alt+Shift+F" },
        description: "Start or stop film mode",
      },
    },
    content_scripts: [
      // Every frame, so embedded players on other sites get the YouTube controls too.
      { ...contentScript("youtube", patterns("youtube"), "document_start"), all_frames: true },
      // One entry each, so a page only gets its own site's rules (made by build.ts).
      ...SOCIAL_SITES.map((site) =>
        contentScript("social", patterns(site), "document_start", [`${site}.css`]),
      ),
      contentScript("x", patterns("x"), "document_end"),
      contentScript("excalidraw", patterns("excalidraw"), "document_start"),
      contentScript("twitch", patterns("twitch"), "document_idle"),
      contentScript("custom", patterns(...(Object.keys(SITE_HOSTS) as SiteId[])), "document_start"),
      ...extraContentScripts,
    ],
  };
}
