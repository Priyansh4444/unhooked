/**
 * Whose posts you see on X: a post counts once it has been at least half on screen for a second,
 * and once per page however often it's scrolled past. The counts go to the background in small
 * batches, which adds them to today on this computer.
 */
import { ext } from "../../shared/ext-api.ts";
import { imageOf, linkPath, textOf } from "../../time/page.ts";
import { TIME_SEEN, type SeenReport } from "../../time/protocol.ts";

/** Long enough to read who it's from; scrolling straight past isn't seeing it. */
const DWELL_MS = 1000;
const SEND_EVERY_MS = 15_000;
/** Posts counted on this page, so one seen twice counts once. Old ones go first past this. */
const REMEMBER = 2000;

let on = false;
const counted = new Set<string>();
/** Posts looked at already: once counted, or gone, a post is never observed again. */
let watched = new WeakSet<Element>();
/**
 * Posts being observed. An observer keeps hold of what it observes, and X removes posts as they
 * scroll away, so these are let go once counted or gone: an hour on X would otherwise keep
 * thousands of removed posts in memory.
 */
const observed = new Set<Element>();
const dwelling = new Map<Element, ReturnType<typeof setTimeout>>();
type Batch = Omit<SeenReport, "url">;
let pending: Batch = { seen: {}, names: {} };
let sendTimer: ReturnType<typeof setTimeout> | undefined;

/** The post's author and its own address. A quoted post inside it comes later in the page. */
function readPost(
  post: Element,
): { author: string; status: string; name?: string; avatar?: string } | null {
  const names = post.querySelector('[data-testid="User-Name"]');
  const author = linkPath(names?.querySelector("a[href]"));
  const status = linkPath(post.querySelector('a[href*="/status/"]:has(time)'));
  if (!author || !status || !/^\/\w{1,15}$/.test(author)) return null;
  return {
    author,
    status: status.replace(/\/(photo|video|analytics).*$/, ""),
    name: textOf(names?.querySelector("a[href]")),
    avatar: imageOf(post.querySelector('[data-testid="Tweet-User-Avatar"] img')),
  };
}

function send(): void {
  clearTimeout(sendTimer);
  sendTimer = undefined;
  if (!Object.keys(pending.seen).length) return;
  const report: SeenReport = { url: location.href, ...pending };
  pending = { seen: {}, names: {} };
  void ext.runtime.sendMessage({ action: TIME_SEEN, ...report }).catch(() => {});
}

function release(post: Element): void {
  sight.unobserve(post);
  observed.delete(post);
  clearTimeout(dwelling.get(post));
  dwelling.delete(post);
}

function count(post: Element): void {
  dwelling.delete(post);
  if (!on || document.visibilityState !== "visible" || !post.isConnected) return;
  const read = readPost(post);
  if (!read) return;
  release(post);
  if (counted.has(read.status)) return;
  counted.add(read.status);
  if (counted.size > REMEMBER) counted.delete(counted.values().next().value!);
  pending.seen[read.author] = (pending.seen[read.author] ?? 0) + 1;
  if (read.name) pending.names[read.author] = read.name;
  if (read.avatar) (pending.avatars ??= {})[read.author] = read.avatar;
  sendTimer ??= setTimeout(send, SEND_EVERY_MS);
}

const sight = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) {
        clearTimeout(dwelling.get(target));
        dwelling.delete(target);
        if (!target.isConnected) release(target);
      } else if (!dwelling.has(target)) {
        dwelling.set(
          target,
          setTimeout(() => count(target), DWELL_MS),
        );
      }
    }
  },
  { threshold: 0.5 },
);

/** Starts watching new posts and lets go of removed ones. X's script calls it as its page changes. */
export function watchPosts(posts: Iterable<Element>): void {
  if (!on) return;
  for (const post of observed) if (!post.isConnected) release(post);
  for (const post of posts) {
    if (watched.has(post)) continue;
    watched.add(post);
    observed.add(post);
    sight.observe(post);
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") send();
});
addEventListener("pagehide", send);

/** Whether posts are counted. Returns it, so the caller knows to call watchPosts. */
export function countSeenPosts(enabled: boolean): boolean {
  if (enabled === on) return on;
  on = enabled;
  if (on) return on;
  sight.disconnect();
  observed.clear();
  for (const timer of dwelling.values()) clearTimeout(timer);
  dwelling.clear();
  // Turning it off drops what wasn't sent yet, and the next start looks at every post afresh.
  watched = new WeakSet();
  pending = { seen: {}, names: {} };
  return on;
}
