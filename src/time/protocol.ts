/** Asks the background to credit the time so far, before a page reads the store. */
export const TIME_FLUSH = "unhooked/time-flush";

/** What a page says about itself when its address doesn't: a video's channel, a post's author. */
export interface PageWho {
  /** The page it was read from, so a report about the last video isn't credited to the next. */
  url: string;
  /** The account's own address on the site, as the page links to it: "/@handle", "/xqc". */
  path: string | null;
  name?: string;
  /** The account's picture as the page shows it, an address on the site's image server. */
  avatar?: string;
}

/** A content script reporting what it read. */
export const TIME_PAGE = "unhooked/time-page";
/** The background asking a page, when it has nothing for that tab (after a restart). */
export const TIME_ASK = "unhooked/time-ask";
/** Posts seen on a page, by account. */
export const TIME_SEEN = "unhooked/time-seen";

export interface SeenReport {
  /** The page they were on: the last report comes as it closes, when its tab may show another site. */
  url: string;
  /** Each account's address on the site ("/jack") to how many of its posts were on screen. */
  seen: Record<string, number>;
  names: Record<string, string>;
  /** Each account's picture, as its posts show it. */
  avatars?: Record<string, string>;
}
