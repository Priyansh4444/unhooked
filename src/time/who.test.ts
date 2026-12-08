import { describe, expect, it } from "bun:test";
import { computeView } from "./stats.ts";
import type { DayRecord } from "./store.ts";
import { EMPTY_STATE, advance, dateKey } from "./tracker.ts";
import {
  avatarUrl,
  pageKnowsWho,
  samePage,
  whoFromUrl,
  whoHandle,
  whoKeyFromPath,
  whoSite,
} from "./who.ts";

const at = (y: number, mo: number, d: number, h = 0, mi = 0) =>
  new Date(y, mo - 1, d, h, mi).getTime();

describe("whose page it is, from its address", () => {
  it.each([
    ["https://www.youtube.com/@MKBHD", "youtube.com/@mkbhd"],
    ["https://www.youtube.com/@mkbhd/videos", "youtube.com/@mkbhd"],
    ["https://m.youtube.com/@mkbhd", "youtube.com/@mkbhd"],
    [
      "https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ",
      "youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ",
    ],
    ["https://www.youtube.com/c/Veritasium", "youtube.com/c/veritasium"],
    ["https://x.com/Jack", "x.com/@jack"],
    ["https://twitter.com/jack/status/20", "x.com/@jack"],
    ["https://x.com/jack/with_replies", "x.com/@jack"],
    ["https://www.twitch.tv/xQc", "twitch.tv/xqc"],
    ["https://www.twitch.tv/xqc/videos", "twitch.tv/xqc"],
    ["https://www.twitch.tv/popout/xqc/chat", "twitch.tv/xqc"],
    ["https://www.twitch.tv/moderator/xqc", "twitch.tv/xqc"],
    ["https://www.reddit.com/r/Rust/comments/abc/title/", "reddit.com/r/rust"],
    ["https://old.reddit.com/r/rust", "reddit.com/r/rust"],
    ["https://www.reddit.com/user/spez", "reddit.com/u/spez"],
    ["https://www.reddit.com/u/spez/", "reddit.com/u/spez"],
    ["https://www.tiktok.com/@khaby.lame/video/1", "tiktok.com/@khaby.lame"],
    ["https://www.instagram.com/natgeo/", "instagram.com/natgeo"],
    ["https://www.instagram.com/stories/natgeo/123/", "instagram.com/natgeo"],
    ["https://www.threads.net/@zuck/post/abc", "threads.com/@zuck"],
    ["https://www.linkedin.com/in/someone/", "linkedin.com/in/someone"],
  ])("%s is %s", (url, key) => {
    expect(whoFromUrl(url)).toBe(key);
  });

  it.each([
    "https://www.youtube.com/",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/feed/subscriptions",
    "https://www.youtube.com/results?search_query=x",
    "https://x.com/home",
    "https://x.com/explore",
    "https://x.com/i/bookmarks",
    "https://x.com/settings/account",
    "https://x.com/search?q=x",
    "https://www.twitch.tv/",
    "https://www.twitch.tv/directory/category/just-chatting",
    "https://www.twitch.tv/videos/2947296751",
    "https://www.twitch.tv/settings/profile",
    "https://www.reddit.com/",
    "https://www.reddit.com/r/popular",
    "https://www.reddit.com/r/all/top",
    "https://www.tiktok.com/foryou",
    "https://www.instagram.com/",
    "https://www.instagram.com/reels/",
    "https://www.instagram.com/p/abc/",
    "https://www.instagram.com/explore/",
    "https://www.facebook.com/someone",
    "https://www.example.org/@someone",
    "not a url",
    undefined,
  ])("%s names no one", (url) => {
    expect(whoFromUrl(url)).toBeNull();
  });

  it("knows which pages only the page can name", () => {
    expect(pageKnowsWho("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(pageKnowsWho("https://www.youtube.com/shorts/abc")).toBe(true);
    expect(pageKnowsWho("https://www.twitch.tv/videos/2947296751")).toBe(true);
    expect(pageKnowsWho("https://www.youtube.com/@mkbhd")).toBe(false);
    expect(pageKnowsWho("https://www.example.org/watch")).toBe(false);
  });

  it("reads a key as its site and its handle", () => {
    expect(whoSite("youtube.com/@mkbhd")).toBe("youtube.com");
    expect(whoHandle("youtube.com/@mkbhd")).toBe("@mkbhd");
    expect(whoHandle("reddit.com/r/rust")).toBe("r/rust");
  });
});

describe("what a page reports", () => {
  it("is only an account on the page's own site", () => {
    const video = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    expect(whoKeyFromPath(video, "/@RickAstleyYT")).toBe("youtube.com/@rickastleyyt");
    expect(whoKeyFromPath(video, "/@Douglass1900/shorts")).toBe("youtube.com/@douglass1900");
    expect(whoKeyFromPath(video, "https://evil.example/@x")).toBeNull();
    expect(whoKeyFromPath(video, "/watch?v=other")).toBeNull();
    expect(whoKeyFromPath("https://x.com/home", "/jack")).toBe("x.com/@jack");
    expect(whoKeyFromPath("https://x.com/home", "/home")).toBeNull();
  });

  it("is about the same video, not the one before", () => {
    const one = "https://www.youtube.com/watch?v=one";
    expect(samePage(one, "https://www.youtube.com/watch?v=one&t=30s")).toBe(true);
    expect(samePage(one, "https://www.youtube.com/watch?v=two")).toBe(false);
    expect(samePage("https://www.twitch.tv/videos/1", "https://www.twitch.tv/videos/1/")).toBe(
      true,
    );
    expect(samePage(one, undefined)).toBe(false);
  });
});

describe("time by who", () => {
  it("goes to whoever was in front while it passed", () => {
    const start = at(2026, 3, 10, 9);
    const first = advance(EMPTY_STATE, start, "youtube.com", false, "youtube.com/@a");
    expect(first.state.watch?.who).toBe("youtube.com/@a");
    const second = advance(first.state, start + 30_000, "youtube.com", false, "youtube.com/@b");
    expect(second.slices).toEqual([
      { date: "2026-03-10", hour: 9, host: "youtube.com", seconds: 30, who: "youtube.com/@a" },
    ]);
    const third = advance(second.state, start + 50_000, "youtube.com", false, null);
    expect(third.slices[0]?.who).toBe("youtube.com/@b");
    const fourth = advance(third.state, start + 60_000, null);
    expect(fourth.slices[0]?.who).toBeUndefined();
  });

  it("keeps one visit to the site across channels", () => {
    const start = at(2026, 3, 10, 9);
    const first = advance(EMPTY_STATE, start, "youtube.com", false, "youtube.com/@a");
    const second = advance(first.state, start + 30_000, "youtube.com", false, "youtube.com/@b");
    expect(Object.keys(second.state.open)).toEqual(["youtube.com"]);
    expect(second.state.watch?.stretch).toBe(start);
  });

  it("takes back idle time from whoever had it", () => {
    const start = at(2026, 3, 10, 9);
    const first = advance(EMPTY_STATE, start, "twitch.tv", false, "twitch.tv/xqc");
    const idle = advance(
      first.state,
      start + 200_000 - 60_000,
      "twitch.tv",
      false,
      "twitch.tv/xqc",
    );
    const gone = advance(idle.state, start + 200_000, null, true);
    const back = gone.slices.filter((slice) => slice.seconds < 0);
    expect(back.length).toBeGreaterThan(0);
    expect(back.every((slice) => slice.who === "twitch.tv/xqc")).toBe(true);
  });
});

describe("the view of who", () => {
  const NOW = at(2026, 3, 10, 15);
  const today = dateKey(NOW);
  const yesterday = dateKey(NOW - 86_400_000);
  const long_ago = dateKey(NOW - 40 * 86_400_000);
  const days: DayRecord[] = [
    {
      date: today,
      hosts: { "youtube.com": { 14: 900 }, "x.com": { 14: 300 } },
      who: { "youtube.com/@a": 600, "youtube.com/@b": 200, "x.com/@jack": 100 },
      seen: { "x.com/@jack": 12, "x.com/@sam": 3 },
    },
    {
      date: yesterday,
      hosts: { "youtube.com": { 10: 400 } },
      who: { "youtube.com/@b": 500 },
      seen: { "x.com/@sam": 20 },
    },
    { date: long_ago, hosts: {}, who: { "youtube.com/@old": 9000 } },
  ];

  it("ranks channels by time across the period", () => {
    const view = computeView(days, "7", null, NOW);
    expect(view.who.map((row) => [row.key, row.value])).toEqual([
      ["youtube.com/@b", 700],
      ["youtube.com/@a", 600],
      ["x.com/@jack", 100],
    ]);
    expect(view.who[0]?.site).toBe("youtube.com");
    expect(view.who.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1);
  });

  it("ranks accounts by posts seen", () => {
    expect(computeView(days, "today", null, NOW).seen.map((row) => row.key)).toEqual([
      "x.com/@jack",
      "x.com/@sam",
    ]);
    expect(computeView(days, "7", null, NOW).seen.map((row) => row.key)).toEqual([
      "x.com/@sam",
      "x.com/@jack",
    ]);
  });

  it("follows the site picked", () => {
    const view = computeView(days, "7", "x.com", NOW);
    expect(view.who.map((row) => row.key)).toEqual(["x.com/@jack"]);
    expect(computeView(days, "7", "youtube.com", NOW).seen).toEqual([]);
  });

  it("is empty for days before it was counted", () => {
    const view = computeView([{ date: today, hosts: { "x.com": { 1: 60 } } }], "7", null, NOW);
    expect(view.who).toEqual([]);
    expect(view.seen).toEqual([]);
  });
});

describe("an account's picture", () => {
  it.each([
    "https://yt3.ggpht.com/abc=s88-c-k-c0x00ffffff-no-rj",
    "https://yt3.googleusercontent.com/abc=s160",
    "https://pbs.twimg.com/profile_images/1/abc_normal.jpg",
    "https://static-cdn.jtvnw.net/jtv_user_pictures/abc-profile_image-70x70.png",
  ])("is fetched from the site's own image server: %s", (url) => {
    expect(avatarUrl(url)).toBe(url);
  });

  it.each([
    "http://yt3.ggpht.com/abc",
    "https://pbs.twimg.com/media/abc.jpg",
    "https://static-cdn.jtvnw.net/previews-ttv/abc.jpg",
    "https://evil.example/profile_images/abc.jpg",
    "https://user:pass@yt3.ggpht.com/abc",
    "https://yt3.ggpht.com:8443/abc",
    "data:image/png;base64,AAAA",
    "not a url",
    42,
    undefined,
  ])("and from nowhere else: %s", (url) => {
    expect(avatarUrl(url)).toBeNull();
  });
});
