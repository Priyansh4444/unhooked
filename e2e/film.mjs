// Film mode: frame a post at the center of the screen, and save clean screenshots.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BROWSER, closedShadowCenter, createChecker, launch, sleep, stub } from "./lib.mjs";

const { browser, newPage, ext, close } = await launch();
const { check, finish } = createChecker();

const until = async (name, condition, ms = 5000) => {
  const start = Date.now();
  let ok = false;
  while (!ok && Date.now() - start < ms) {
    ok = await condition().catch(() => false);
    if (!ok) await sleep(50);
  }
  check(name, ok);
};

// Posts in cells moved by a transform, as X's timeline does, so `position: fixed` wouldn't work.
const post = (
  id,
  y,
) => `<div data-testid="cellInnerDiv" style="position:absolute;width:600px;transform:translateY(${y}px)">
  <article data-testid="tweet" id="${id}" style="padding:12px;color:#fff;border-bottom:1px solid #2f3336">
    <a href="/post/${id}" id="${id}-link">A post worth keeping, ${id}</a>
    <button data-testid="caret" id="${id}-caret">…</button>
    <div data-testid="tweetText" id="${id}-text">Some words to select and keep</div>
    <div role="group" id="${id}-actions">
      <div><button data-testid="reply" id="${id}-reply" onclick="window.replied='${id}'">reply</button></div>
      <div><button data-testid="like" id="${id}-like" onclick="this.dataset.testid='unlike';this.textContent='liked';window.liked=(window.liked||0)+1">like</button></div>
    </div>
  </article></div>`;
const X_PAGE = `<!doctype html><html><body style="margin:0;background:rgb(0,0,0)"><main style="position:relative;margin-left:300px">
  ${post("one", 40)}${post("two", 200)}</main><a href="#elsewhere" id="elsewhere" style="position:fixed;left:10px;top:10px;color:#fff">elsewhere</a></body></html>`;

const page = await newPage({ width: 1200, height: 800 });
await stub(page, [["https://x.com/", X_PAGE]]);
await page.goto("https://x.com/home", { waitUntil: "load" });
await page.bringToFront();
await sleep(500);

const overlay = () => page.$("unhooked-overlay[data-film]");
const stage = () => page.$("#uh-film-stage");
const center = (selector) =>
  page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });

// The film button, in each post's row of actions.
const slots = (selector = "main") =>
  page.$$eval(`${selector} .uh-film-slot`, (found) => found.length);
await until("each post gets a film button", async () => (await slots()) === 2);
check(
  "in its row of actions",
  await page.$eval("#one-actions .uh-film-slot", (el) => el.parentElement.id === "one-actions"),
);
await page.click("#one-actions .uh-film-btn");
await until("the button frames that post", async () => (await stage()) !== null);
check("without opening it", page.url() === "https://x.com/home");
check(
  "the right post",
  (await page.$eval("#uh-film-stage article", (el) => el.textContent)).includes("keeping, one"),
);
check(
  "its copy doesn't show the button",
  await page.$eval("#uh-film-stage .uh-film-slot", (el) => getComputedStyle(el).display === "none"),
);
await page.keyboard.press("Escape");
await until("Esc goes back to the page", async () => (await stage()) === null);
await until(
  "and out of film mode, since it only started for this",
  async () => (await overlay()) === null,
);
await page.evaluate(() => {
  const row = document.querySelector("#two-actions");
  row.replaceWith(Object.assign(row.cloneNode(false), { textContent: "redrawn" }));
});
await until(
  "a post the site redraws gets its button back",
  async () => (await page.$("#two-actions .uh-film-slot")) !== null,
);
await sleep(600);
check("and only one", (await slots()) === 2);
await ext.set({ twitter_film_button: false });
await until("it can be turned off", async () => (await slots()) === 0);
await ext.set({ twitter_film_button: true });
await until("and on again", async () => (await slots()) === 2);
await ext.set({ "unhooked.paused": true });
await until("Pause all takes it away", async () => (await slots()) === 0);
await ext.set({ "unhooked.paused": false });
await until("Resume brings it back", async () => (await slots()) === 2);

await ext.inject("x.com", "sites/film/content.js");
await until("film mode starts on the page", async () => (await overlay()) !== null);

// It keeps one place, even if the site draws the bookmark after everything else.
await page.evaluate(() => {
  const row = document.querySelector("#two-actions");
  for (const name of ["bookmark", "share"]) {
    const item = document.createElement("div");
    item.id = `two-${name}`;
    item.innerHTML =
      name === "bookmark" ? '<button data-testid="bookmark">b</button>' : "<button>s</button>";
    row.append(item);
  }
});
const beforeShare = () =>
  page.$eval("#two-share", (el) => el.previousElementSibling?.classList.contains("uh-film-slot"));
await until("the button moves to just left of Share when that appears", beforeShare);
await sleep(600);
check("and stays there", await beforeShare());
check("with one button still", (await slots()) === 2);

// Framing.
const [x, y] = await center("#one");
await page.mouse.move(x, y);
await page.mouse.click(x, y);
await until("clicking a post frames it", async () => (await stage()) !== null);
check("the click didn't follow the post's link", page.url() === "https://x.com/home");
const flight = await page.evaluate(() => {
  const card = document.querySelector("#uh-film-stage > div:last-child");
  const [animation] = card.getAnimations();
  if (!animation) return null;
  animation.pause();
  animation.currentTime = 0;
  const start = card.getBoundingClientRect();
  animation.finish();
  const post = document.querySelector("#one").getBoundingClientRect();
  return [start.left - post.left, start.top - post.top, start.width - post.width].map(Math.abs);
});
check(
  "it flies from exactly where the post was",
  flight === null || flight.every((gap) => gap < 2),
  JSON.stringify(flight),
);
await sleep(600);
const card = await page.$eval("#uh-film-stage > div:last-child", (el) => {
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  return {
    x: r.left + r.width / 2,
    y: r.top + r.height / 2,
    width: r.width,
    // Zoom scales the radius too; this is how round it looks.
    radius: parseFloat(s.borderRadius) * (el.currentCSSZoom ?? 1),
    transform: s.transform,
    images: el.querySelectorAll("img, canvas").length,
    article: el.querySelector("article")?.textContent,
  };
});
check(
  "it sits at the center of the screen",
  Math.abs(card.x - 600) < 2 && Math.abs(card.y - 400) < 2,
);
check("slightly rounded", Math.abs(card.radius - 16) < 0.5, String(card.radius));
check("enlarged", card.width > 650, String(card.width));
check(
  "it's real elements, not a picture of them",
  card.article?.includes("A post worth keeping") && card.images === 0,
);
if (BROWSER === "chrome")
  check(
    "enlarged by layout, so the browser draws it sharp rather than stretching it",
    card.transform === "none",
    card.transform,
  );
check(
  "it's a copy, with the real post left in the timeline",
  await page.evaluate(
    () =>
      document.querySelector('main [data-testid="cellInnerDiv"] #one') !== null &&
      document.querySelector("#uh-film-stage article") !== null,
  ),
);
check(
  "the card matches the page's theme",
  (await page.$eval(
    "#uh-film-stage > div:last-child",
    (el) => getComputedStyle(el).backgroundColor,
  )) === "rgb(0, 0, 0)",
);
check(
  "the post's menu is left out of the picture",
  await page.$eval(
    "#uh-film-stage [data-testid=caret]",
    (el) => getComputedStyle(el).display === "none",
  ),
);
// It's a real post to use, not a picture of one.
const copyBox = await page.$eval('#uh-film-stage [data-testid="tweetText"]', (el) => {
  const r = el.getBoundingClientRect();
  return [r.left, r.top, r.width, r.height];
});
await page.mouse.move(copyBox[0] + 2, copyBox[1] + copyBox[3] / 2);
await page.mouse.down();
await page.mouse.move(copyBox[0] + 400, copyBox[1] + copyBox[3] / 2, { steps: 6 });
await page.mouse.up();
await until("its text can be selected", () =>
  page.evaluate(() => getSelection().toString().includes("words")),
);
check("and selecting doesn't close the frame", (await stage()) !== null);
await page.evaluate(() => getSelection().removeAllRanges());

const clickIn = async (selector) => {
  const [x, y] = await page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });
  await page.mouse.click(x, y);
};
await clickIn('#uh-film-stage [data-testid="like"]');
await until("Like works, on the real post", () => page.evaluate(() => window.liked === 1));
check("without closing the frame", (await stage()) !== null);
await until("and the frame shows the result", async () =>
  (await page.$eval('#uh-film-stage [role="group"]', (el) => el.textContent)).includes("liked"),
);
const linkOpens = browser.waitForTarget((t) => t.url().includes("/post/one"), { timeout: 5000 });
await clickIn("#uh-film-stage a");
const opened = await linkOpens;
check("a link opens in a new tab", Boolean(opened));
check(
  "leaving the frame up",
  page.url().startsWith("https://x.com/home") && (await stage()) !== null,
);
await (await opened.asPage().catch(() => null))?.close();
await page.bringToFront();
await page.mouse.click(30, 300);
await until("the backdrop closes it", async () => (await stage()) === null);
await page.evaluate(() => {
  window.replied = null;
});
await page.mouse.move(x, y);
await page.mouse.click(x, y);
await until("framed again", async () => (await stage()) !== null);
await sleep(600);
await clickIn('#uh-film-stage [data-testid="reply"]');
await until("Reply closes the frame for X's own box", async () => (await stage()) === null);
check("and reaches the real post", await page.evaluate(() => window.replied === "one"));
await page.mouse.move(x, y);
await page.mouse.click(x, y);
await until("framed once more", async () => (await stage()) !== null);
await sleep(600);

await page.keyboard.press("a");
check(
  "A hides its buttons",
  await page.$eval(
    '#uh-film-stage [role="group"]',
    (el) => getComputedStyle(el).display === "none",
  ),
);
await page.keyboard.press("a");

// A take stays clean: with nothing going on, the toolbar and pointer leave the frame.
await sleep(3000);
check(
  "the pointer leaves the frame when idle",
  await page.$eval("#uh-film-stage", (el) => el.style.cursor === "none"),
);
const bar = () => page.$eval("unhooked-overlay[data-film]", (el) => el.dataset.banner);
check("and so does the bar", (await bar()) === "off");
await page.mouse.move(20, 20);
await until("and comes back when you move", () =>
  page.$eval("#uh-film-stage", (el) => el.style.cursor === ""),
);
check("the bar stays away for a move anywhere", (await bar()) === "off");
await page.mouse.move(20, 790);
await until("and returns at the bottom edge", async () => (await bar()) === "on");
await page.mouse.move(20, 20);
await until("then leaves again", async () => (await bar()) === "off", 4000);

check(
  "the frame has no rule along its bottom",
  await page.$eval(
    "#uh-film-stage article",
    (el) => getComputedStyle(el).borderBottomWidth === "0px",
  ),
);
if (BROWSER !== "firefox") {
  await page.mouse.move(20, 790);
  await until("the bar is back to close it with", async () => (await bar()) === "on");
  const closeFrame = await closedShadowCenter(page, "close");
  await page.mouse.click(closeFrame.x, closeFrame.y);
  await until("its close button leaves the frame", async () => (await stage()) === null);
  check("and stays in film mode", (await overlay()) !== null);
  await page.click("#one-actions .uh-film-btn");
  await until("frames again", async () => (await stage()) !== null);
  await sleep(700);
}

await page.keyboard.press("Escape");
await until("Esc returns to the page", async () => (await stage()) === null);
check(
  "the post is visible again",
  await page.$eval("#one", (el) => getComputedStyle(el).visibility === "visible"),
);
check("film mode is still on", (await overlay()) !== null);

// The rest of the page keeps working.
await page.click("#elsewhere");
await until("links outside posts still work", async () => page.url().endsWith("#elsewhere"));

// Screenshots: Firefox's automation can't grant the capture, so Chrome checks the file itself.
if (BROWSER === "chrome") {
  const folder = mkdtempSync(join(tmpdir(), "unhooked-film-"));
  const session = await browser.target().createCDPSession();
  await session.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: folder });
  const pngSize = (file) => {
    const data = readFileSync(join(folder, file));
    return {
      signature: data.toString("latin1", 1, 4),
      width: data.readUInt32BE(16),
      height: data.readUInt32BE(20),
    };
  };
  const newest = async (count) => {
    await until(
      `screenshot ${count} is saved`,
      async () => readdirSync(folder).filter((f) => f.endsWith(".png")).length >= count,
      8000,
    );
    return readdirSync(folder)
      .filter((f) => f.endsWith(".png"))
      .sort()
      .at(-1);
  };
  await browser
    .defaultBrowserContext()
    .overridePermissions("https://x.com", [
      "clipboard-read",
      "clipboard-write",
      "clipboard-sanitized-write",
    ]);
  const shots = () =>
    page.$eval("unhooked-overlay[data-film]", (el) => Number(el.dataset.shots ?? 0));
  await page.bringToFront();
  // Opening and closing a tab above can drop the emulated window size pictures are measured by.
  await page.setViewport({ width: 1200, height: 800 });
  await sleep(300);
  await page.keyboard.press("s");
  await until("S takes the picture", async () => (await shots()) === 1, 8000);
  check(
    "and copies it",
    (await page.$eval("unhooked-overlay[data-film]", (el) => el.dataset.copied)) === "true",
  );
  const clipboard = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const blob = await item.getType("image/png");
    return { types: item.types, size: blob.size };
  });
  check(
    "what's on the clipboard is the picture",
    clipboard.types.includes("image/png") && clipboard.size > 1000,
    JSON.stringify(clipboard),
  );
  check(
    "with no file saved as well",
    readdirSync(folder).filter((f) => f.endsWith(".png")).length === 0,
  );
  await sleep(1100);
  const saveFile = async () => {
    await page.keyboard.down("Shift");
    await page.keyboard.press("s");
    await page.keyboard.up("Shift");
  };
  await saveFile();
  const whole = await newest(1);
  check("the file is named for the site", whole?.startsWith("x.com-"), whole);
  const wholeSize = pngSize(whole);
  check("Shift+S saves a PNG", wholeSize.signature === "PNG");
  check(
    "of the whole window",
    wholeSize.width === 1200 && wholeSize.height === 800,
    JSON.stringify(wholeSize),
  );
  const pixelsHidden = await page.$eval(
    "unhooked-overlay[data-film]",
    (el) => el.style.display === "",
  );
  check("the overlay comes back after the shot", pixelsHidden);

  await sleep(1100); // browsers allow a couple of captures a second, and file names are by the second
  const [a, b] = await center("#two");
  await page.mouse.move(a, b);
  await page.mouse.click(a, b);
  await until("a second post frames", async () => (await stage()) !== null);
  await sleep(600);
  await saveFile();
  const framed = await newest(2);
  const framedSize = pngSize(framed);
  check(
    "a framed post is cropped to its card and backdrop",
    framedSize.width < 1200 && framedSize.height < 800 && framedSize.width > 600,
    JSON.stringify(framedSize),
  );
  await page.keyboard.press("Escape");
  await until("back to the page", async () => (await stage()) === null);
}

// Injecting again turns it off, leaving nothing behind.
await page.keyboard.press("Escape");
await until("Esc leaves film mode", async () => (await overlay()) === null);
await ext.inject("x.com", "sites/film/content.js");
await until("it can start again", async () => (await overlay()) !== null);
await ext.inject("x.com", "sites/film/content.js");
await until("starting it twice turns it off", async () => (await overlay()) === null);

// Any other site: screenshots only, and posts aren't touched.
const other = await newPage({ width: 1000, height: 600 });
await stub(other, [
  [
    "https://example.org/",
    `<!doctype html><article data-testid="tweet" id="lookalike">not X</article>`,
  ],
]);
await other.goto("https://example.org/", { waitUntil: "load" });
await other.bringToFront();
await ext.inject("example.org", "sites/film/content.js");
await until(
  "film mode starts on any site",
  async () => (await other.$("unhooked-overlay[data-film]")) !== null,
);
const look = await other.$eval("#lookalike", (el) => {
  const r = el.getBoundingClientRect();
  return [r.left + 5, r.top + 5];
});
await other.mouse.click(look[0], look[1]);
await sleep(300);
check("only X's posts are framed", (await other.$("#uh-film-stage")) === null);

await close();
finish();
