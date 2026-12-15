/**
 * The page's side of "whose is this": a content script reads the channel or author off its page and
 * tells the background, which can't see the page. Only an address on the site and a name are sent,
 * and only to this extension's background.
 */
import { ext } from "../shared/ext-api.ts";
import { TIME_ASK, TIME_PAGE, type PageWho } from "./protocol.ts";

export interface Owner {
  path: string | null;
  name?: string;
  avatar?: string;
}

/** Sites draw the channel after the address changes, sometimes seconds after. */
const LOOK_AFTER_MS = [0, 400, 1200, 2500, 5000, 9000];

/** An element's link as a path on this site, or null for a link anywhere else. */
export function linkPath(link: Element | null | undefined): string | null {
  const href = link?.getAttribute("href");
  if (!href) return null;
  try {
    const url = new URL(href, location.href);
    return url.origin === location.origin ? url.pathname : null;
  } catch {
    return null;
  }
}

export const textOf = (element: Element | null | undefined): string | undefined =>
  element?.textContent?.replace(/\s+/g, " ").trim() || undefined;

/** A picture's address, only when it's a real https one (not a placeholder still loading). */
export function imageOf(image: Element | null | undefined): string | undefined {
  const src = image?.getAttribute("src");
  if (!src) return undefined;
  try {
    const url = new URL(src, location.href);
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Moving between channels without a page load, a site can link to the new one while still drawing
 * the last one's name and picture. Whatever is still the last one's is left out until it changes.
 */
export function withoutLeftovers(): (owner: Owner | null) => Owner | null {
  let shown: Owner | null = null;
  let before: Owner | null = null;
  return (owner) => {
    if (!owner?.path) return owner;
    if (shown && shown.path !== owner.path) before = shown;
    shown = owner;
    return {
      path: owner.path,
      name: owner.name === before?.name ? undefined : owner.name,
      avatar: owner.avatar === before?.avatar ? undefined : owner.avatar,
    };
  };
}

/**
 * Reports what `read` finds whenever it changes, and answers the background when it asks. Call
 * `update` from the page's render: it looks again, a few times, only when the address or the
 * setting has changed, so a render on every change to the page costs nothing.
 */
export function reportOwner(read: () => Owner | null): { update(enabled: boolean): void } {
  let on = false;
  let at = "";
  let sent = "";
  let timers: ReturnType<typeof setTimeout>[] = [];
  const settled = withoutLeftovers();

  const current = (): PageWho => {
    const owner = on ? settled(read()) : null;
    return {
      url: location.href,
      path: owner?.path ?? null,
      name: owner?.name,
      avatar: owner?.avatar,
    };
  };

  const send = () => {
    const report = current();
    const id = JSON.stringify(report);
    if (id === sent || !report.path) return;
    sent = id;
    void ext.runtime.sendMessage({ action: TIME_PAGE, ...report }).catch(() => {});
  };

  ext.runtime.onMessage.addListener((message: { action?: string }, _sender, reply) => {
    if (message?.action !== TIME_ASK) return false;
    reply(current());
    return false;
  });

  return {
    update(enabled: boolean) {
      if (enabled === on && location.href === at) return;
      on = enabled;
      at = location.href;
      for (const timer of timers) clearTimeout(timer);
      timers = on ? LOOK_AFTER_MS.map((ms) => setTimeout(send, ms)) : [];
    },
  };
}
