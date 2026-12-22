/** YouTube: hide controls (controls.css, gated on <html> classes) in every frame, including embeds. */
import { runPageController } from "../../shared/page-runtime.ts";
import { countsWho } from "../../shared/settings.ts";
import type { RawStorage } from "../../shared/switches.ts";
import { imageOf, linkPath, reportOwner, textOf, type Owner } from "../../time/page.ts";
import { setFillOptions, startFill, stopFill, tabFills } from "./fill.ts";
import { applyOptionClasses, youTubeOptions, type YouTubeOptions } from "./options.ts";

const isTopFrame = window.top === window;
let read: RawStorage = {};
let options: YouTubeOptions = youTubeOptions(read);
let autoplayTimer: ReturnType<typeof setInterval> | undefined;
let autoplayDeadline: ReturnType<typeof setTimeout> | undefined;

function stopAutoplay(): void {
  clearInterval(autoplayTimer);
  clearTimeout(autoplayDeadline);
  autoplayTimer = undefined;
  autoplayDeadline = undefined;
}

function turnOffAutoplay(): void {
  if (options.extensionDisabled || !options.disableAutoplay) {
    stopAutoplay();
    return;
  }
  const button = document.querySelector<HTMLElement>(".ytp-autonav-toggle-button");
  if (
    button &&
    (button.getAttribute("aria-checked") === "true" ||
      button.classList.contains("ytp-autonav-toggle-button-checked"))
  )
    button.click();
}

/** The player re-enables autoplay as it loads; keep switching it off for a while after renders. */
function scheduleAutoplayOff(): void {
  if (autoplayTimer !== undefined) return;
  turnOffAutoplay();
  autoplayTimer = setInterval(turnOffAutoplay, 800);
  autoplayDeadline = setTimeout(stopAutoplay, 120_000);
}

/** What decides the video's width. The player only re-measures when the window says to. */
let layoutOptions = "";

function tellPlayerIfLayoutChanged(): void {
  const next = options.extensionDisabled
    ? ""
    : [options.hideRelatedSidebar, options.hidePlaylistSidebar, options.hideLiveChat].join();
  if (next === layoutOptions || window.top !== window) {
    layoutOptions = next;
    return;
  }
  layoutOptions = next;
  requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
}

/** A channel's own pages: "/@handle/videos", "/channel/UC…", "/c/name". */
const CHANNEL_PAGE = /^\/(@[^/]+|(?:channel|c|user)\/[^/]+)/;

/**
 * Whose page this is, with the name and picture the page shows: the video's channel, the Short on
 * screen, or the channel whose own page it is.
 */
function channelOnPage(): Owner | null {
  if (location.pathname.startsWith("/shorts/")) {
    // Only the Short on screen has its channel bar drawn, but one scrolled past can linger.
    const bars = [...document.querySelectorAll("yt-reel-channel-bar-view-model")];
    const onScreen = bars.find((bar) => {
      const box = bar.getBoundingClientRect();
      return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight;
    });
    const bar = onScreen ?? bars[0];
    const link = bar?.querySelector("a[href]");
    return link ? { path: linkPath(link), avatar: imageOf(bar!.querySelector("img")) } : null;
  }
  const channel = CHANNEL_PAGE.exec(location.pathname)?.[0];
  if (channel) {
    const header = document.querySelector("yt-page-header-view-model, #page-header");
    return {
      path: channel,
      name: textOf(header?.querySelector("h1")),
      avatar: imageOf(header?.querySelector("yt-avatar-shape img")),
    };
  }
  const owner = document.querySelector("ytd-watch-metadata ytd-video-owner-renderer");
  const name = document.querySelector("ytd-watch-metadata ytd-channel-name a[href]");
  const link =
    owner?.querySelector(":scope > a[href]") ??
    document.querySelector("ytm-slim-owner-renderer a[href]") ??
    name;
  return link
    ? {
        path: linkPath(link),
        name: textOf(name),
        avatar: imageOf(owner?.querySelector("#avatar img")),
      }
    : null;
}

const owner = isTopFrame ? reportOwner(channelOnPage) : null;

runPageController({
  documentEvents: ["yt-navigate-finish"],
  render(raw, html) {
    if (raw !== read) options = youTubeOptions((read = raw));
    owner?.update(countsWho(raw));
    const fills = options.fillTheater || (isTopFrame && tabFills());
    applyOptionClasses(
      html,
      { ...options, fillTheater: fills },
      {
        isMobile: location.hostname === "m.youtube.com",
        isEmbed: location.pathname.startsWith("/embed/") || html.matches("html.embed"),
      },
    );
    tellPlayerIfLayoutChanged();
    if (isTopFrame)
      setFillOptions({ enabled: options.fillTheater, off: options.extensionDisabled });
    if (!options.extensionDisabled && options.disableAutoplay) scheduleAutoplayOff();
    else stopAutoplay();
  },
  stop() {
    stopAutoplay();
    stopFill();
  },
});

if (isTopFrame) startFill();

// A new video's player starts at the old width too.
document.addEventListener("yt-navigate-finish", () => {
  if (window.top === window && !options.extensionDisabled && options.hideRelatedSidebar)
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
});
