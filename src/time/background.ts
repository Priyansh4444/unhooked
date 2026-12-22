/**
 * Counts time on the site in front. Every event ends in `step`: credit what has passed to the site
 * being counted, then look at what's in front now. Steps run one at a time, and the state lives in
 * IndexedDB, so the browser stopping the background between events loses nothing.
 */
import { ext } from "../shared/ext-api.ts";
import { STORAGE_KEYS, countsWho } from "../shared/settings.ts";
import {
  commit,
  commitSeen,
  getAvatar,
  getIcons,
  getTracker,
  pruneOld,
  setIcon,
  setAvatar,
  setNames,
  setTracker,
} from "./store.ts";
import {
  TIME_ASK,
  TIME_FLUSH,
  TIME_PAGE,
  TIME_SEEN,
  type PageWho,
  type SeenReport,
} from "./protocol.ts";
import {
  IDLE_SECONDS,
  advance,
  dateKey,
  hostToCount,
  siteOfUrl,
  type FrontTab,
} from "./tracker.ts";
import { avatarUrl, pageKnowsWho, samePage, whoFromUrl, whoKeyFromPath } from "./who.ts";

const HEARTBEAT = "unhooked-time";

let queue: Promise<unknown> = Promise.resolve();
export const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const turn = queue.then(work, work);
  queue = turn.catch(() => {});
  return turn;
};

const ICON_REFRESH_MS = 7 * 86_400_000;
const ICON_MOST_BYTES = 24_000;
/** Sites whose icon has been looked at since the background last started. */
const iconChecked = new Set<string>();

/**
 * The tab's icon as data, so showing it never touches the network: the tab's own when it's data
 * already, or Chromium's cache. An icon only reachable at an address isn't kept, because showing
 * it would ask that site for it (cookies and all) each time the time page opens.
 */
async function iconOf(tabUrl: string, favIconUrl: string): Promise<string | null> {
  if (favIconUrl.startsWith("data:image/"))
    return favIconUrl.length <= ICON_MOST_BYTES * 2 ? favIconUrl : null;
  if (!ext.runtime.getManifest().permissions?.includes("favicon")) return null;
  const url = new URL(ext.runtime.getURL("_favicon/"));
  url.searchParams.set("pageUrl", tabUrl);
  url.searchParams.set("size", "32");
  const response = await fetch(url);
  if (!response.ok) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > ICON_MOST_BYTES) return null;
  const type = response.headers.get("content-type") ?? "image/png";
  return dataUrl(bytes, type);
}

const dataUrl = (bytes: Uint8Array, type: string): string => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${type};base64,${btoa(text)}`;
};

// ---- pictures of channels and accounts --------------------------------------------------------

const AVATAR_REFRESH_MS = 14 * 86_400_000;
const AVATAR_MOST_BYTES = 40_000;
const AVATAR_TYPES = /^image\/(jpeg|png|webp|gif)$/;
/** Accounts whose picture has been looked at since the background last started. */
const avatarChecked = new Set<string>();

/**
 * Keeps an account's picture as an image, fetched once from the site's own image server, without
 * cookies or a referrer, so the time page can show it without touching the network.
 */
async function rememberAvatar(key: string, address: unknown, now: number): Promise<void> {
  const url = avatarUrl(address);
  if (!url || avatarChecked.has(key)) return;
  avatarChecked.add(key);
  const known = await getAvatar(key);
  if (known && now - known.at < AVATAR_REFRESH_MS) return;
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "force-cache",
  });
  const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!response.ok || !AVATAR_TYPES.test(type)) return;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > AVATAR_MOST_BYTES) return;
  await setAvatar(key, dataUrl(bytes, type), now);
}

const MOST_AVATARS_PER_REPORT = 30;

async function rememberIcon(host: string, tab: FrontTab, now: number): Promise<void> {
  if (iconChecked.has(host) || !tab.url || !tab.favIconUrl) return;
  iconChecked.add(host);
  const known = (await getIcons())[host];
  if (known && now - known.at < ICON_REFRESH_MS) return;
  const src = await iconOf(tab.url, tab.favIconUrl);
  if (src) await setIcon(host, src, now);
}

// ---- whose page it is ------------------------------------------------------------------------

/** What each tab's page last said about whose it is. Lost when the background stops; asked again. */
const pages = new Map<number, PageWho>();
const ASK_TIMEOUT_MS = 400;

/** For tests: what a stopped and restarted background would have. */
export const forgetPageReports = (): void => pages.clear();

/** A page's report as an account key, checked against the page it came from. */
function keyOf(report: PageWho | undefined, url: string | undefined): string | null {
  if (!report?.path || !samePage(report.url, url)) return null;
  return whoKeyFromPath(report.url, report.path);
}

async function askPage(tabId: number): Promise<PageWho | undefined> {
  const reply = ext.tabs.sendMessage(tabId, { action: TIME_ASK }) as Promise<PageWho | undefined>;
  const late = new Promise<undefined>((resolve) => setTimeout(resolve, ASK_TIMEOUT_MS));
  return Promise.race([reply.catch(() => undefined), late]);
}

/** The channel or account in front: from the address, or from the page when only it knows. */
async function whoInFront(tab: FrontTab): Promise<string | null> {
  const fromUrl = whoFromUrl(tab.url);
  if (fromUrl || !pageKnowsWho(tab.url) || tab.id === undefined) return fromUrl;
  let report = pages.get(tab.id);
  if (!samePage(report?.url, tab.url)) {
    report = await askPage(tab.id);
    if (report && samePage(report.url, tab.url)) pages.set(tab.id, report);
  }
  return keyOf(report, tab.url);
}

const MOST_PER_REPORT = 500;

/** Posts a page saw, by account. Only for a page that's counted, under its own site's accounts. */
async function takeSeen(report: SeenReport, tab: chrome.tabs.Tab): Promise<void> {
  if (tab.incognito) return;
  const { who, ignored } = await settings();
  const host = siteOfUrl(report.url);
  if (!who || !host || ignored.includes(host)) return;
  const seen: Record<string, number> = {};
  const names: Record<string, string> = {};
  for (const [path, count] of Object.entries(report.seen ?? {})) {
    const key = whoKeyFromPath(report.url, path);
    if (!key || !Number.isFinite(count) || count <= 0) continue;
    seen[key] = (seen[key] ?? 0) + Math.min(Math.round(count), MOST_PER_REPORT);
    const name = report.names?.[path];
    if (typeof name === "string") names[key] = name;
  }
  await commitSeen(dateKey(Date.now()), seen);
  await setNames(names);
  // Pictures last, and not waited for: one slow image server never holds up the counts.
  const pictures = Object.entries(report.avatars ?? {}).slice(0, MOST_AVATARS_PER_REPORT);
  void (async () => {
    for (const [path, address] of pictures) {
      const key = whoKeyFromPath(report.url, path);
      if (key && key in seen) await rememberAvatar(key, address, Date.now()).catch(() => {});
    }
  })();
}

export async function frontTab(): Promise<FrontTab | null> {
  // The one tab, not `populate: true`, which copies every tab in the window on each event.
  const window = await ext.windows.getLastFocused().catch(() => null);
  if (window?.id === undefined) return null;
  const [tab] = await ext.tabs.query({ active: true, windowId: window.id }).catch(() => []);
  if (!tab) return null;
  return {
    id: tab.id,
    url: tab.url,
    favIconUrl: tab.favIconUrl,
    focused: Boolean(window.focused),
    incognito: Boolean(tab.incognito),
    audible: Boolean(tab.audible),
    idle: ((await ext.idle?.queryState(IDLE_SECONDS).catch(() => "active")) ??
      "active") as FrontTab["idle"],
  };
}

async function settings(): Promise<{ enabled: boolean; who: boolean; ignored: string[] }> {
  const raw = await ext.storage.local.get([
    STORAGE_KEYS.TIME_TRACKING,
    STORAGE_KEYS.TIME_WHO,
    STORAGE_KEYS.TIME_IGNORED,
  ]);
  const ignored = raw[STORAGE_KEYS.TIME_IGNORED];
  return {
    enabled: raw[STORAGE_KEYS.TIME_TRACKING] !== false,
    who: countsWho(raw),
    ignored: Array.isArray(ignored) ? (ignored as string[]) : [],
  };
}

/** Only while there's something to count. Otherwise the background sleeps until an event wakes it. */
async function setHeartbeat(on: boolean): Promise<void> {
  if (!ext.alarms) return;
  const running = await ext.alarms.get(HEARTBEAT);
  if (on && !running) await ext.alarms.create(HEARTBEAT, { periodInMinutes: 1 });
  if (!on && running) await ext.alarms.clear(HEARTBEAT);
}

export const step = (readFront: () => Promise<FrontTab | null> = frontTab): Promise<void> =>
  inTurn(async () => {
    const now = Date.now();
    const { enabled, who: countWho, ignored } = await settings();
    const tab = await readFront();
    const host = hostToCount(tab, enabled, ignored);
    const state = await getTracker();
    // A site just left out has its visit dropped rather than saved on its way out.
    const open = Object.fromEntries(
      Object.entries(state.open).filter(([name]) => !ignored.includes(name)),
    );
    const who = host && tab && countWho ? await whoInFront(tab).catch(() => null) : null;
    const wentIdle = tab?.idle === "idle" && !tab.audible;
    const next = advance({ ...state, open }, now, host, wentIdle, who);
    await commit(next.slices, next.closed);
    await setTracker(next.state);
    await setHeartbeat(Boolean(next.state.watch) || Object.keys(next.state.open).length > 0);
    // Not waited for: a missing icon never holds up or fails the counting.
    if (host && tab) void rememberIcon(host, tab, now).catch(() => {});
  });

export function initTimeTracker(): void {
  const onEvent = () => void step().catch(() => {});
  ext.tabs.onActivated.addListener(onEvent);
  ext.tabs.onRemoved.addListener((tabId) => {
    pages.delete(tabId);
    onEvent();
  });
  ext.tabs.onUpdated.addListener((_id, change) => {
    if (change.url !== undefined || change.audible !== undefined) onEvent();
  });
  ext.windows.onFocusChanged.addListener(onEvent);
  ext.idle?.setDetectionInterval(IDLE_SECONDS);
  ext.idle?.onStateChanged.addListener(onEvent);
  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (
      changes[STORAGE_KEYS.TIME_TRACKING] ||
      changes[STORAGE_KEYS.TIME_WHO] ||
      changes[STORAGE_KEYS.TIME_IGNORED]
    )
      onEvent();
  });
  ext.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === HEARTBEAT) onEvent();
  });
  const start = () => {
    void pruneOld(Date.now()).catch(() => {});
    onEvent();
  };
  ext.runtime.onStartup.addListener(start);
  ext.runtime.onInstalled.addListener(start);
  // A page showing the numbers asks for the latest before it reads them.
  ext.runtime.onMessage.addListener((message: { action?: string }, sender, sendResponse) => {
    const tab = sender.tab;
    // A page saying whose it is: a new video, or its channel drawn late.
    if (message?.action === TIME_PAGE && tab?.id !== undefined) {
      const report = message as PageWho & { action: string };
      pages.set(tab.id, { url: report.url, path: report.path, name: report.name });
      const key = keyOf(report, report.url);
      // Nothing from a private window is kept, not even a name, nor from a site left out.
      if (key && (report.name || report.avatar) && !tab.incognito)
        void settings()
          .then(async ({ who, ignored }) => {
            const host = siteOfUrl(report.url);
            if (!who || !host || ignored.includes(host)) return;
            if (report.name) await setNames({ [key]: report.name });
            await rememberAvatar(key, report.avatar, Date.now());
          })
          .catch(() => {});
      if (tab.active) onEvent();
      return false;
    }
    if (message?.action === TIME_SEEN && tab) {
      void inTurn(() => takeSeen(message as SeenReport & { action: string }, tab)).catch(() => {});
      return false;
    }
    if (message?.action !== TIME_FLUSH) return false;
    step().then(
      () => sendResponse(true),
      () => sendResponse(false),
    );
    return true;
  });
  onEvent();
}
