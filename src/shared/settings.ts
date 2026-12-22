/**
 * Every storage.local key and its default. Hide-control preferences are scalar keys built by
 * shared/preferences.ts (`unhooked.site.<site>.<feature>`), so they are not listed here.
 *
 * Plain constants rather than frozen objects, so the minifier writes each value where it's used and
 * a script carries only the keys it reads.
 */

export const STORAGE_KEYS = {
  /** Global pause: every page change the extension makes stops until resumed. */
  PAUSED: "unhooked.paused",
  /** Saved YouTube options from the upstream Unhook-style extension (read-only fallback). */
  LEGACY_YOUTUBE_OPTIONS: "unhookedOptions",
  /** Keyboard shortcut that starts the wand on a supported site (shared/shortcut.ts format). */
  WAND_SHORTCUT: "unhooked.wandShortcut",
  /** Excalidraw's site switch: hide the toolbars, leaving the canvas. */
  EXCALIDRAW_CANVAS_ONLY: "excalidraw_canvas_only",
  /** Whether the time tracker counts; off only once someone turns it off. */
  TIME_TRACKING: "unhooked.time.enabled",
  /** Whether it also counts channels, accounts and posts seen; off until someone turns it on. */
  TIME_WHO: "unhooked.time.who",
  /** Sites the time tracker leaves out. */
  TIME_IGNORED: "unhooked.time.ignored",
  /** The film button in each post's row of actions. */
  TWITTER_FILM_BUTTON: "twitter_film_button",
  TWITTER_WIDTH: "twitter_width",
  TWITTER_FONT_SIZE: "twitter_font_size",
  TWITTER_USE_DEFAULT_FONT: "twitter_use_default_font",
  TWITTER_CENTER_TIMELINE: "twitter_center_timeline",
  TWITCH_LINK_PILLS: "twitch_link_pills",
  TWITCH_URL_LOG_ENABLED: "twitch_url_log_enabled",
  TWITCH_URL_LOG: "twitch_url_log",
  TWITCH_HOVER_DELAY_MS: "twitch_hover_delay_ms",
  /** Said yes to previews of any link. Film mode's access to all sites doesn't mean this. */
  TWITCH_LINK_PREVIEWS: "twitch_link_previews",
} as const;

export const DEFAULTS = {
  EXCALIDRAW_CANVAS_ONLY: false,
  TIME_TRACKING: true,
  TIME_WHO: false,
  TWITTER_FILM_BUTTON: true,
  TWITTER_WIDTH: 80,
  TWITTER_FONT_SIZE: 15,
  TWITTER_USE_DEFAULT_FONT: true,
  TWITTER_CENTER_TIMELINE: false,
  TWITCH_LINK_PILLS: true,
  TWITCH_URL_LOG_ENABLED: true,
  TWITCH_HOVER_DELAY_MS: 180,
} as const;

/** Whether channels, accounts and posts seen are counted: time on, and this turned on by choice. */
export const countsWho = (raw: Record<string, unknown>): boolean =>
  raw[STORAGE_KEYS.TIME_TRACKING] !== false && raw[STORAGE_KEYS.TIME_WHO] === true;
