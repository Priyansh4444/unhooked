import { describe, expect, it } from "bun:test";
import { withoutLeftovers } from "./page.ts";
import { refiled } from "./store.ts";

describe("moving between channels without a page load", () => {
  const first = { path: "/first", name: "First", avatar: "https://a/1.png" };
  const second = { path: "/second", name: "Second", avatar: "https://a/2.png" };

  it("leaves out what's still the last channel's", () => {
    const settled = withoutLeftovers();
    expect(settled(first)).toEqual(first);
    expect(settled({ ...first, path: "/second" })).toEqual({ path: "/second" });
    expect(settled({ ...second, avatar: first.avatar })).toEqual({
      path: "/second",
      name: "Second",
    });
    expect(settled(second)).toEqual(second);
  });

  it("keeps saying so when asked again", () => {
    const settled = withoutLeftovers();
    settled(first);
    for (let i = 0; i < 3; i++)
      expect(settled({ ...first, path: "/second" })?.name).toBe(undefined);
  });

  it("passes on a page with no channel, and the way back", () => {
    const settled = withoutLeftovers();
    settled(first);
    expect(settled(null)).toBe(null);
    settled(second);
    expect(settled(first)).toEqual(first);
  });
});

describe("posts filed under the site X was left for", () => {
  it("go back to X, added to what's there", () => {
    expect(refiled({ "x.com/@jack": 2, "twitch.tv/jack": 1, "instagram.com/ann": 3 })).toEqual({
      "x.com/@jack": 3,
      "x.com/@ann": 3,
    });
  });

  it("change nothing when there are none", () => {
    expect(refiled({ "x.com/@jack": 2 })).toBe(null);
    expect(refiled(undefined)).toBe(null);
  });
});
