/**
 * Time on sites, in IndexedDB rather than storage.local: every content script reads and listens to
 * storage.local, and a year of browsing shouldn't reach every page, or wake every tab each minute.
 * One record per day, so a write touches a few hundred bytes.
 */
import {
  EMPTY_STATE,
  dateKey,
  siteKey,
  type Session,
  type Slice,
  type TrackerState,
} from "./tracker.ts";
import { whoHandle, whoSite } from "./who.ts";

/** Seconds per site, per hour of the day. */
export interface DayRecord {
  date: string;
  hosts: Record<string, Record<number, number>>;
  /** Visits that started this day. Only since sessions were added; older days have none. */
  sessions?: Session[];
  /** Seconds per channel or account (time/who.ts), when the page said whose it was. */
  who?: Record<string, number>;
  /** Posts seen per account, on sites that count them. */
  seen?: Record<string, number>;
}

const KEEP_DAYS = 400;
const DAYS = "days";
const STATE = "state";
const TRACKER = "tracker";
const ICONS = "icons";
const NAMES = "names";
/** Each picture is its own record, so keeping one doesn't rewrite the thousands before it. */
const avatarId = (key: string): string => `avatar:${key}`;
const everyAvatar = (): IDBKeyRange => IDBKeyRange.bound("avatar:", "avatar;", false, true);
/** Pictures of accounts not come across for this long are dropped, and fetched again if they are. */
const AVATAR_KEEP_DAYS = 60;

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("unhooked-time", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(DAYS, { keyPath: "date" });
      request.result.createObjectStore(STATE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opened;
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });

const read = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export async function commit(slices: Slice[], sessions: Session[]): Promise<void> {
  if (!slices.length && !sessions.length) return;
  const tx = (await open()).transaction(DAYS, "readwrite");
  const days = tx.objectStore(DAYS);
  const dates = new Set([
    ...slices.map((slice) => slice.date),
    ...sessions.map((session) => dateKey(session.start)),
  ]);
  for (const date of dates) {
    const record: DayRecord = (await read(days.get(date))) ?? { date, hosts: {} };
    for (const { host, hour, seconds, who } of slices.filter((slice) => slice.date === date)) {
      const hours = (record.hosts[host] ??= {});
      hours[hour] = Math.max(0, (hours[hour] ?? 0) + seconds);
      if (who) {
        const accounts = (record.who ??= {});
        accounts[who] = Math.max(0, (accounts[who] ?? 0) + seconds);
      }
    }
    const started = sessions.filter((session) => dateKey(session.start) === date);
    if (started.length) record.sessions = [...(record.sessions ?? []), ...started];
    days.put(record);
  }
  await done(tx);
}

/** Adds posts seen to a day. */
export async function commitSeen(date: string, seen: Record<string, number>): Promise<void> {
  const entries = Object.entries(seen).filter(([, count]) => count > 0);
  if (!entries.length) return;
  const tx = (await open()).transaction(DAYS, "readwrite");
  const days = tx.objectStore(DAYS);
  const record: DayRecord = (await read(days.get(date))) ?? { date, hosts: {} };
  const counts = (record.seen ??= {});
  for (const [key, count] of entries) counts[key] = (counts[key] ?? 0) + count;
  days.put(record);
  await done(tx);
}

export async function oneDay(date: string): Promise<DayRecord | undefined> {
  const db = await open();
  return read(db.transaction(DAYS).objectStore(DAYS).get(date));
}

export async function allDays(): Promise<DayRecord[]> {
  const db = await open();
  return read(db.transaction(DAYS).objectStore(DAYS).getAll() as IDBRequest<DayRecord[]>);
}

export async function putDays(records: DayRecord[]): Promise<void> {
  const tx = (await open()).transaction(DAYS, "readwrite");
  for (const record of records) tx.objectStore(DAYS).put(record);
  await done(tx);
}

export async function eraseAll(): Promise<void> {
  const tx = (await open()).transaction([DAYS, STATE], "readwrite");
  tx.objectStore(DAYS).clear();
  tx.objectStore(STATE).put(EMPTY_STATE, TRACKER);
  tx.objectStore(STATE).delete(NAMES);
  tx.objectStore(STATE).delete(everyAvatar());
  await done(tx);
}

/** Removes one site's history. What was removed comes back, so it can be put back. */
export async function forgetHost(host: string): Promise<DayRecord[]> {
  const same = (name: string) => siteKey(name) === host;
  const ours = (key: string) => whoSite(key) === host;
  const part = (counts: Record<string, number> | undefined, keep: boolean) =>
    Object.fromEntries(Object.entries(counts ?? {}).filter(([key]) => ours(key) !== keep));
  const records = await allDays();
  const touched = records.filter(
    (record) =>
      Object.keys(record.hosts).some(same) ||
      record.sessions?.some((s) => same(s.host)) ||
      Object.keys(record.who ?? {}).some(ours) ||
      Object.keys(record.seen ?? {}).some(ours),
  );
  const removed = touched.map((record) => ({
    date: record.date,
    hosts: Object.fromEntries(Object.entries(record.hosts).filter(([name]) => same(name))),
    sessions: record.sessions?.filter((session) => same(session.host)) ?? [],
    who: part(record.who, false),
    seen: part(record.seen, false),
  }));
  await putDays(
    touched.map((record) => ({
      date: record.date,
      hosts: Object.fromEntries(Object.entries(record.hosts).filter(([name]) => !same(name))),
      sessions: record.sessions?.filter((session) => !same(session.host)) ?? [],
      who: part(record.who, true),
      seen: part(record.seen, true),
    })),
  );
  return removed;
}

export async function restoreHost(removed: DayRecord[]): Promise<void> {
  const records = new Map((await allDays()).map((record) => [record.date, record]));
  await putDays(
    removed.map((part) => {
      const record = records.get(part.date);
      return {
        date: part.date,
        hosts: { ...record?.hosts, ...part.hosts },
        sessions: [...(record?.sessions ?? []), ...(part.sessions ?? [])],
        who: { ...record?.who, ...part.who },
        seen: { ...record?.seen, ...part.seen },
      };
    }),
  );
}

export async function pruneOld(now: number): Promise<void> {
  const oldest = dateKey(now - KEEP_DAYS * 86_400_000);
  const tx = (await open()).transaction(DAYS, "readwrite");
  const days = tx.objectStore(DAYS);
  days.delete(IDBKeyRange.upperBound(oldest, true));
  for (const record of (await read(days.getAll())) as DayRecord[]) {
    const seen = refiled(record.seen);
    if (seen) days.put({ ...record, seen });
  }
  await done(tx);
  await forgetUnused(now);
}

/**
 * Up to 1.0.1, posts seen on X just before leaving it for another site were filed under that site
 * ("twitch.tv/jack"). Only X counts posts, so they go back to X. Null when there's nothing to move.
 */
export function refiled(seen: Record<string, number> = {}): Record<string, number> | null {
  if (Object.keys(seen).every((key) => whoSite(key) === "x.com")) return null;
  const fixed: Record<string, number> = {};
  for (const [key, count] of Object.entries(seen)) {
    const handle = whoHandle(key).replace(/^@/, "");
    if (!/^\w{1,15}$/.test(handle)) continue;
    const right = `x.com/@${handle}`;
    fixed[right] = (fixed[right] ?? 0) + count;
  }
  return fixed;
}

/**
 * Names and pictures of accounts no day mentions any more: forgotten with their site, or past the
 * days kept. Left until the next start rather than at once, so undoing a Forget finds them again.
 */
async function forgetUnused(now: number): Promise<void> {
  const named = new Set<string>();
  const pictured = new Set<string>();
  const recent = dateKey(now - AVATAR_KEEP_DAYS * 86_400_000);
  for (const { date, who, seen } of await allDays())
    for (const key of [...Object.keys(who ?? {}), ...Object.keys(seen ?? {})]) {
      named.add(key);
      if (date >= recent) pictured.add(avatarId(key));
    }
  const tx = (await open()).transaction(STATE, "readwrite");
  const store = tx.objectStore(STATE);
  const known = ((await read(store.get(NAMES))) ?? {}) as WhoNames;
  const kept = Object.fromEntries(Object.entries(known).filter(([key]) => named.has(key)));
  if (Object.keys(kept).length !== Object.keys(known).length) store.put(kept, NAMES);
  for (const id of await read(store.getAllKeys(everyAvatar())))
    if (!pictured.has(id as string)) store.delete(id);
  await done(tx);
}

/** What's being counted. Kept here, because the background can be stopped at any moment. */
export async function getTracker(): Promise<TrackerState> {
  const db = await open();
  const state = await read(db.transaction(STATE).objectStore(STATE).get(TRACKER));
  return (state as TrackerState | undefined) ?? EMPTY_STATE;
}

export async function setTracker(state: TrackerState): Promise<void> {
  const tx = (await open()).transaction(STATE, "readwrite");
  tx.objectStore(STATE).put(state, TRACKER);
  await done(tx);
}

/** Each site's icon, as a small image kept here so showing it never touches the network. */
export type SiteIcons = Record<string, { src: string; at: number }>;

export async function getIcons(): Promise<SiteIcons> {
  const db = await open();
  return ((await read(db.transaction(STATE).objectStore(STATE).get(ICONS))) ?? {}) as SiteIcons;
}

export async function setIcon(host: string, src: string, at: number): Promise<void> {
  const tx = (await open()).transaction(STATE, "readwrite");
  const store = tx.objectStore(STATE);
  const icons = ((await read(store.get(ICONS))) ?? {}) as SiteIcons;
  icons[host] = { src, at };
  store.put(icons, ICONS);
  await done(tx);
}

/** What each channel or account is called, as its page last showed it. Kept only on this computer. */
export type WhoNames = Record<string, string>;

export async function getNames(): Promise<WhoNames> {
  const db = await open();
  return ((await read(db.transaction(STATE).objectStore(STATE).get(NAMES))) ?? {}) as WhoNames;
}

export async function setNames(names: WhoNames): Promise<void> {
  const entries = Object.entries(names).filter(([, name]) => name);
  if (!entries.length) return;
  const tx = (await open()).transaction(STATE, "readwrite");
  const store = tx.objectStore(STATE);
  const known = ((await read(store.get(NAMES))) ?? {}) as WhoNames;
  let changed = false;
  for (const [key, name] of entries) {
    const clean = name.trim().slice(0, 80);
    if (!clean || known[key] === clean) continue;
    known[key] = clean;
    changed = true;
  }
  if (changed) store.put(known, NAMES);
  await done(tx);
}

/** A channel's or account's picture, kept as an image so showing it never touches the network. */
export interface WhoAvatar {
  src: string;
  at: number;
}

export async function getAvatar(key: string): Promise<WhoAvatar | undefined> {
  const db = await open();
  return read(db.transaction(STATE).objectStore(STATE).get(avatarId(key)));
}

export async function setAvatar(key: string, src: string, at: number): Promise<void> {
  const tx = (await open()).transaction(STATE, "readwrite");
  tx.objectStore(STATE).put({ src, at } satisfies WhoAvatar, avatarId(key));
  await done(tx);
}
