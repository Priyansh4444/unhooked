/**
 * What page of a site this is, and which of its pages are feeds. Split from the control registry
 * (sites/registry.ts), whose labels, descriptions and selectors no page script needs.
 * Classifiers are conservative and unknown routes fail open, so profiles, direct posts, search and
 * messages stay reachable.
 */
import type { SiteId } from "./hosts.ts";

/** "*" is for sidebar-only selectors that never cover the page's primary content. */
export type Route =
  | "home"
  | "discovery"
  | "shorts"
  | "detail"
  | "search"
  | "messages"
  | "profile"
  | "live"
  | "other"
  | "*";

/** The sites with hide controls. */
export type ControlSiteId = Exclude<SiteId, "twitch" | "excalidraw">;

const path = (url: URL): string => url.pathname.replace(/\/+$/, "") || "/";

const CLASSIFIERS: Record<ControlSiteId, (p: string) => Route | undefined> = {
  youtube(p) {
    if (p === "/") return "home";
    if (/^\/shorts(\/|$)/.test(p)) return "shorts";
    if (/^\/(feed\/(trending|explore)|gaming)$/.test(p)) return "discovery";
    if (p === "/watch") return "detail";
    if (p === "/results") return "search";
  },
  x(p) {
    if (p === "/home" || p === "/") return "home";
    if (/^\/explore(\/|$)/.test(p)) return "discovery";
    if (p === "/search") return "search";
    if (/^\/(messages|i\/chat)(\/|$)/.test(p)) return "messages";
    if (/^\/[^/]+\/status\/[^/]+$/.test(p)) return "detail";
    if (
      /^\/[^/]+$/.test(p) &&
      !/^\/(settings|notifications|compose|i|login|logout|signup)$/.test(p)
    )
      return "profile";
  },
  reddit(p) {
    // Front page, r/popular, and r/all, including their sort tabs (/best, /r/all/new, ...).
    if (p === "/" || /^(\/r\/(popular|all))?(\/(best|hot|new|top|rising))?$/.test(p)) return "home";
    if (/\/comments\//.test(p)) return "detail";
    if (/^\/(message|chat)(\/|$)/.test(p)) return "messages";
    if (p === "/search" || /^\/r\/[^/]+\/search$/.test(p)) return "search";
    if (/^\/(r|user|u)\/[^/]+$/.test(p)) return "profile";
  },
  instagram(p) {
    if (p === "/") return "home";
    if (p === "/explore") return "discovery";
    // The Reels tab rewrites its URL to /reels/<id>/ while scrolling; shared links use /reel/<id>/.
    if (p === "/reels" || p === "/reel" || /^\/reels\/[^/]+$/.test(p)) return "shorts";
    if (/^\/reel\/[^/]+$/.test(p)) return "detail";
    if (/^\/direct(\/|$)/.test(p)) return "messages";
    if (/^\/(p|tv)\/[^/]+$/.test(p)) return "detail";
    if (/^\/[^/]+$/.test(p) && !/^\/(accounts|about|legal|stories)$/.test(p)) return "profile";
  },
  tiktok(p) {
    if (p === "/" || p === "/foryou" || p === "/following") return "home";
    if (p === "/explore") return "discovery";
    if (p === "/live") return "live";
    if (p === "/search") return "search";
    if (/^\/messages(\/|$)/.test(p)) return "messages";
    if (/^\/@[^/]+\/video\/[^/]+$/.test(p)) return "detail";
    if (/^\/@[^/]+$/.test(p)) return "profile";
  },
  facebook(p) {
    if (p === "/" || p === "/home.php") return "home";
    if (p === "/reel" || p === "/reels") return "shorts";
    if (/^\/messages(\/|$)/.test(p)) return "messages";
    if (/^\/search(\/|$)/.test(p)) return "search";
    if (p === "/watch" || p === "/gaming") return "discovery";
    if (/\/(posts|videos|permalink)\//.test(p) || p === "/permalink.php" || p === "/photo.php")
      return "detail";
    if (p === "/profile.php" || p.startsWith("/people/")) return "profile";
  },
  linkedin(p) {
    if (p === "/" || /^\/feed(\/(foryou|following|network))?$/.test(p)) return "home";
    if (/^\/messaging(\/|$)/.test(p)) return "messages";
    if (/^\/search(\/|$)/.test(p)) return "search";
    if (/^\/in\/[^/]+$/.test(p)) return "profile";
    if (p.startsWith("/feed/update/") || p.startsWith("/posts/")) return "detail";
  },
  threads(p) {
    if (p === "/" || p === "/following" || p === "/for_you") return "home";
    if (p === "/search") return "search";
    if (/^\/messages(\/|$)/.test(p)) return "messages";
    if (/^\/@[^/]+\/post\/[^/]+$/.test(p)) return "detail";
    if (/^\/@[^/]+$/.test(p)) return "profile";
  },
};

export const classify = (site: ControlSiteId, url: URL): Route =>
  CLASSIFIERS[site](path(url)) ?? "other";

/** "Skip the feeds": the routes each site's feeds are on, and where to go unless told otherwise. */
export const FEEDS: Record<ControlSiteId, { routes: readonly Route[]; to: string }> = {
  youtube: { routes: ["home", "discovery"], to: "/feed/subscriptions" },
  x: { routes: ["home", "discovery"], to: "/notifications" },
  reddit: { routes: ["home"], to: "/user/me/saved/" },
  instagram: { routes: ["home", "discovery", "shorts"], to: "/direct/inbox/" },
  tiktok: { routes: ["home", "discovery", "live"], to: "/messages" },
  facebook: { routes: ["home", "shorts", "discovery"], to: "/notifications" },
  linkedin: { routes: ["home"], to: "/notifications/" },
  threads: { routes: ["home"], to: "/activity" },
};

export const isControlSite = (id: string): id is ControlSiteId =>
  // Not `in`, which says yes to "constructor": ids also come from imported files.
  Object.hasOwn(FEEDS, id);

/** The class on <html> that turns one control's rules on. */
export const featureClass = (siteId: string, featureId: string): string =>
  `uh-social-${siteId}-${featureId}`;
