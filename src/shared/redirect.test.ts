import { describe, expect, it } from "bun:test";
import { controlSiteById } from "../sites/registry.ts";
import { FEEDS } from "../sites/routes.ts";
import { resolveSettings } from "./preferences.ts";
import { redirectFor } from "./redirect.ts";

const on = (siteId: string, extra: Record<string, unknown> = {}) =>
  resolveSettings(
    { [`unhooked.site.${siteId}.redirect`]: true, ...extra },
    controlSiteById(siteId)!,
  );
const at = (siteId: string, path: string) =>
  new URL(`https://${controlSiteById(siteId)!.hosts[0]}${path}`);

describe("skip the feeds", () => {
  it("does nothing until it is turned on, or while paused or the site is off", () => {
    const x = controlSiteById("x")!;
    expect(redirectFor("x", at("x", "/home"), resolveSettings({}, x))).toBeNull();
    expect(redirectFor("x", at("x", "/home"), on("x", { "unhooked.paused": true }))).toBeNull();
    expect(
      redirectFor("x", at("x", "/home"), on("x", { "unhooked.site.x.enabled": false })),
    ).toBeNull();
  });

  it("leaves feed routes for the chosen page and nothing else", () => {
    expect(redirectFor("x", at("x", "/home"), on("x"))).toEqual({
      go: "https://x.com/notifications",
    });
    expect(redirectFor("x", at("x", "/explore/tabs/for-you"), on("x"))).not.toBeNull();
    for (const path of ["/someone", "/someone/status/1", "/search?q=a", "/messages"])
      expect(redirectFor("x", at("x", path), on("x"))).toBeNull();
  });

  it("uses the user's own path, but never into another feed (a loop)", () => {
    const to = (path: string) => on("youtube", { "unhooked.site.youtube.redirectTo": path });
    expect(redirectFor("youtube", at("youtube", "/"), to("/playlist?list=WL"))).toEqual({
      go: "https://www.youtube.com/playlist?list=WL",
    });
    expect(redirectFor("youtube", at("youtube", "/"), to("/feed/trending"))).toBeNull();
    // Another origin is not a path on the site: the default is used instead.
    expect(redirectFor("youtube", at("youtube", "/"), to("//evil.example/"))).toEqual({
      go: "https://www.youtube.com/feed/subscriptions",
    });
  });

  it("opens Shorts in the normal player", () => {
    expect(redirectFor("youtube", at("youtube", "/shorts/abc123"), on("youtube"))).toEqual({
      go: "https://www.youtube.com/watch?v=abc123",
    });
    expect(redirectFor("youtube", at("youtube", "/watch?v=abc123"), on("youtube"))).toBeNull();
  });

  it("waits for the signed-in account when the page names it", () => {
    const saved = on("instagram", { "unhooked.site.instagram.redirectTo": "/{user}/saved/" });
    expect(redirectFor("instagram", at("instagram", "/"), saved)).toEqual({ needsUser: true });
    expect(redirectFor("instagram", at("instagram", "/reels/"), saved, "pronsh")).toEqual({
      go: "https://instagram.com/pronsh/saved/",
    });
    expect(redirectFor("instagram", at("instagram", "/pronsh/saved/"), saved, "pronsh")).toBeNull();
  });

  it("offers only same-site paths that are not feeds themselves", () => {
    for (const id of [
      "youtube",
      "x",
      "reddit",
      "instagram",
      "tiktok",
      "facebook",
      "linkedin",
      "threads",
    ]) {
      const site = controlSiteById(id)!;
      // The default lives with the routes, away from the popup's labels, so the two must agree.
      expect(FEEDS[site.id].to).toBe(site.redirect.choices[0]!.path);
      for (const { path } of site.redirect.choices) {
        const target = at(id, path.replaceAll("{user}", "someone"));
        expect(site.redirect.routes, `${id} ${path}`).not.toContain(site.classify(target));
      }
    }
  });
});
