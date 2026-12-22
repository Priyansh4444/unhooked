/**
 * "Skip the feeds": instead of hiding a feed, leave its page for one the user chose. Pure, so the
 * rules are unit-tested; sites/custom/content.ts does the navigating.
 */
import { FEEDS, classify, type ControlSiteId } from "../sites/routes.ts";
import { bool, isPaused, keyOf, siteSwitchOn, type RawStorage } from "./switches.ts";

export interface SkipSettings {
  paused: boolean;
  enabled: boolean;
  /** Skip the feeds: leave the site's feed pages for `redirectTo`. */
  redirect: boolean;
  redirectTo: string;
}

export type RedirectDecision =
  | { go: string }
  /** The target names the signed-in account, which the page hasn't shown yet. */
  | { needsUser: true }
  | null;

/** A path on the same site ("/feed/subscriptions"), never another origin ("//evil.example"). */
export const isSitePath = (path: string): boolean =>
  /^\/(?![/\\])/.test(path) && path.length < 300 && !/\s/.test(path);

export function skipSettings(raw: RawStorage, site: ControlSiteId): SkipSettings {
  const to = raw[keyOf(site, "redirectTo")];
  return {
    paused: isPaused(raw),
    enabled: siteSwitchOn(raw, site),
    redirect: bool(raw[keyOf(site, "redirect")], false),
    redirectTo: typeof to === "string" && isSitePath(to) ? to : FEEDS[site].to,
  };
}

export function redirectFor(
  site: ControlSiteId,
  url: URL,
  settings: SkipSettings,
  user?: string | null,
): RedirectDecision {
  if (settings.paused || !settings.enabled || !settings.redirect) return null;
  const route = classify(site, url);
  // A Short opens in the normal player instead, where it is one video rather than a feed.
  if (site === "youtube" && route === "shorts") {
    const id = url.pathname.split("/")[2];
    return id ? { go: new URL(`/watch?v=${encodeURIComponent(id)}`, url.origin).href } : null;
  }
  const feeds = FEEDS[site].routes;
  if (!feeds.includes(route)) return null;
  let path = settings.redirectTo;
  if (path.includes("{user}")) {
    if (!user) return { needsUser: true };
    path = path.replaceAll("{user}", encodeURIComponent(user));
  }
  if (!isSitePath(path)) return null;
  const target = new URL(path, url.origin);
  // Never into another skipped page (a loop), and never to where we already are.
  if (feeds.includes(classify(site, target)) || target.href === url.href) return null;
  return { go: target.href };
}
