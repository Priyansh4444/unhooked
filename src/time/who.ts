/**
 * Who time on a site goes to: the channel, account, streamer or community a page belongs to. Pure,
 * so it is unit-tested. A key is the site's name and the account's own path on it,
 * "youtube.com/@handle", "twitch.tv/name", "reddit.com/r/name", so it reads as an address and two
 * sites' accounts never share one.
 */
import { siteForHost, type SiteId } from "../sites/hosts.ts";
import { siteKey } from "./tracker.ts";

const segments = (path: string): string[] =>
  path
    .split("/")
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });

/** First path parts that are the site's own pages rather than someone's. */
const RESERVED: Partial<Record<SiteId, ReadonlySet<string>>> = {
  x: new Set(
    "home explore search notifications messages i settings compose login logout signup tos privacy jobs premium hashtag account intent share download bookmarks lists communities".split(
      " ",
    ),
  ),
  twitch: new Set(
    "directory settings subscriptions inventory wallet drops videos search downloads jobs p turbo prime friends messages login signup signup-email payments store bits user broadcast dashboard following".split(
      " ",
    ),
  ),
  instagram: new Set(
    "explore reels reel p tv direct accounts about legal developer web emails challenge".split(" "),
  ),
};

const HANDLE = /^[\w.-]{1,64}$/;

/** The account a page's address names, or null when only the page itself can tell. */
export function whoFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const site = siteForHost(parsed.hostname);
  if (!site) return null;
  const name = siteKey(parsed.hostname);
  const [first = "", second = ""] = segments(parsed.pathname);
  const lower = first.toLowerCase();
  const key = (path: string) => `${name}/${path}`;

  switch (site) {
    case "youtube":
      if (/^@[\w.-]+$/.test(first)) return key(lower);
      if ((lower === "channel" || lower === "c" || lower === "user") && HANDLE.test(second))
        return key(`${lower}/${lower === "channel" ? second : second.toLowerCase()}`);
      return null;
    case "x":
      if (/^\w{1,15}$/.test(first) && !RESERVED.x!.has(lower)) return key(`@${lower}`);
      return null;
    case "twitch":
      // A popped-out or moderator view of someone's channel is still their channel.
      if ((lower === "popout" || lower === "moderator") && /^\w{2,25}$/.test(second))
        return key(second.toLowerCase());
      if (/^\w{2,25}$/.test(first) && !RESERVED.twitch!.has(lower)) return key(lower);
      return null;
    case "reddit": {
      const what = lower === "user" ? "u" : lower;
      if ((what === "r" || what === "u") && HANDLE.test(second)) {
        const community = second.toLowerCase();
        if (what === "r" && (community === "popular" || community === "all")) return null;
        return key(`${what}/${community}`);
      }
      return null;
    }
    case "tiktok":
    case "threads":
      if (/^@[\w.-]+$/.test(first)) return key(lower);
      return null;
    case "instagram":
      if (lower === "stories" && HANDLE.test(second) && second !== "highlights")
        return key(second.toLowerCase());
      if (HANDLE.test(first) && !RESERVED.instagram!.has(lower)) return key(lower);
      return null;
    case "linkedin":
      if ((lower === "in" || lower === "company") && HANDLE.test(second))
        return key(`${lower}/${second.toLowerCase()}`);
      return null;
    default:
      // Facebook's addresses rarely say whose a page is; Excalidraw has no one to name.
      return null;
  }
}

/** Pages whose account only the page knows: a video, a Short, a past broadcast. */
export function pageKnowsWho(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const { hostname, pathname } = new URL(url);
    const site = siteForHost(hostname);
    if (site === "youtube") return /^\/(watch|shorts\/|live\/)/.test(pathname);
    if (site === "twitch") return /^\/videos\/\d+/.test(pathname);
    return false;
  } catch {
    return false;
  }
}

/** The account's site: "youtube.com" for "youtube.com/@handle". */
export const whoSite = (key: string): string => key.slice(0, key.indexOf("/"));

/** The account as it reads on its site: "@handle", "r/rust", "xqc". */
export const whoHandle = (key: string): string => key.slice(key.indexOf("/") + 1);

/** A key read from a page, checked to be one of ours, so a page can't name anything else. */
export function whoKeyFromPath(pageUrl: string, path: string): string | null {
  try {
    return whoFromUrl(new URL(path, pageUrl).href);
  } catch {
    return null;
  }
}

/** The same page, for a report about it: same address, same video. */
export function samePage(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  try {
    const one = new URL(a);
    const two = new URL(b);
    return (
      one.hostname === two.hostname &&
      one.pathname.replace(/\/+$/, "") === two.pathname.replace(/\/+$/, "") &&
      one.searchParams.get("v") === two.searchParams.get("v")
    );
  } catch {
    return false;
  }
}

/**
 * Where each site keeps its avatars. A picture a page reports is only fetched from one of these,
 * so a page can't make the extension request anything else.
 */
const AVATAR_HOSTS: Record<string, RegExp> = {
  "yt3.ggpht.com": /^\//,
  "yt3.googleusercontent.com": /^\//,
  "pbs.twimg.com": /^\/profile_images\//,
  "static-cdn.jtvnw.net": /^\/jtv_user_pictures\//,
};

/** A channel's or account's picture, as an address it's safe to fetch, or null. */
export function avatarUrl(url: unknown): string | null {
  if (typeof url !== "string" || url.length > 500) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port)
      return null;
    return AVATAR_HOSTS[parsed.hostname]?.test(parsed.pathname) ? parsed.href : null;
  } catch {
    return null;
  }
}
