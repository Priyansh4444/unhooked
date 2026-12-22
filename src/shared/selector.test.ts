import { describe, expect, it } from "bun:test";
import { attr, isStableToken } from "./selector.ts";

describe("attribute selectors", () => {
  it("keeps a label's quotes and line breaks inside its string", () => {
    expect(attr("aria-label", 'Say "hi"\nnow')).toBe('[aria-label="Say \\"hi\\"\\a now"]');
  });
});

describe("stable selector tokens", () => {
  it.each([
    ["primaryColumn"],
    ["ytd-rich-shelf-renderer"],
    ["sidebarColumn"],
    ["right-sidebar-container"],
    ["feed-video"],
    ["post"],
  ])("keeps %s", (token) => expect(isStableToken(token)).toBe(true));

  it.each([
    ["css-1dbjc4n"],
    ["tiktok-1fm4cl2"],
    ["eqg5fwt3"],
    ["sc-bdVaJa"],
    ["_aoqh"],
    ["x1lliihq"],
    ["a8f3c91e"],
    ["video-4471234"],
    [""],
  ])("drops generated %s", (token) => expect(isStableToken(token)).toBe(false));
});
