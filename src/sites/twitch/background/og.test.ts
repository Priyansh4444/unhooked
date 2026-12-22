import { describe, expect, it } from "bun:test";
import { parseOpenGraph } from "./og.ts";

const BASE = "https://example.com/post";

describe("reading a page's tags", () => {
  it("takes the first of each, wherever they are, and resolves its picture", () => {
    const og = parseOpenGraph(
      `<head><TITLE lang="en">Page &amp; title</TITLE><meta name="description" content='Plain'></head>
       <body><meta property="og:title" content="A &quot;post&quot;"><meta property="og:title" content="Later">
       <meta property="og:image" content="/a.png"></body>`,
      BASE,
    );
    expect(og.title).toBe('A "post"');
    expect(og.description).toBe("Plain");
    expect(og.image).toBe("https://example.com/a.png");
    expect(parseOpenGraph("<title>Only &lt;this&gt;</title>", BASE).title).toBe("Only <this>");
  });

  it("isn't held up by a page of tags that never end", () => {
    for (const junk of ["<meta ", "<title>", "<title "]) {
      const started = performance.now();
      parseOpenGraph(junk.repeat(2_000_000 / junk.length), BASE);
      expect(performance.now() - started, junk).toBeLessThan(1000);
    }
  });
});
