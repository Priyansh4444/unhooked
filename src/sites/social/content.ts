/**
 * Hide controls for X, Reddit, Instagram, TikTok, Facebook, LinkedIn and Threads. The rules are a
 * stylesheet per site, made from the control registry at build time and attached by the manifest,
 * so they're ready before the page is. This only sets the state on <html> that turns them on:
 * newly rendered posts are covered by CSS, and turning a control off touches no nodes.
 */
import { runPageController } from "../../shared/page-runtime.ts";
import { isPaused, keyOf, siteSwitchOn, type RawStorage } from "../../shared/switches.ts";
import { siteForHost } from "../hosts.ts";
import { classify, featureClass, isControlSite } from "../routes.ts";
import { FEATURE_IDS } from "../tables.ts";

const site = siteForHost(location.hostname);

if (site && isControlSite(site)) {
  const setAttribute = (html: HTMLElement, name: string, value: string): void => {
    if (html.getAttribute(name) !== value) html.setAttribute(name, value);
  };

  // CSS hides a video but doesn't stop it, and a hidden Reel keeps talking. Videos that play
  // while hidden, or are playing when their part of the page is hidden, are paused.
  const pauseHidden = (video: Element) => {
    if (video instanceof HTMLVideoElement && !video.paused && !video.checkVisibility())
      video.pause();
  };
  addEventListener("play", (event) => pauseHidden(event.target as Element), true);

  const controls = FEATURE_IDS[site].map(
    (id) => [featureClass(site, id), keyOf(site, id)] as const,
  );
  let read: RawStorage | undefined;
  let on = false;

  runPageController({
    render(raw, html) {
      if (raw !== read) {
        read = raw;
        on = !isPaused(raw) && siteSwitchOn(raw, site);
      }
      setAttribute(html, "data-uh-site", site);
      setAttribute(html, "data-uh-route", classify(site, new URL(location.href)));
      for (const [name, key] of controls) html.classList.toggle(name, on && raw[key] === true);
      for (const video of document.getElementsByTagName("video")) pauseHidden(video);
    },
  });
}
