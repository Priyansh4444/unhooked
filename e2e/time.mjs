// The time tracker counting real tabs, and the page that shows what it counted.
import { BROWSER, createChecker, launch, sleep, stub } from "./lib.mjs";
import { dateKey } from "../src/time/tracker.ts";

const { browser, newPage, ext, close } = await launch();
const { check, finish } = createChecker();

const until = async (name, condition, ms = 6000) => {
  const start = Date.now();
  let ok = false;
  while (!ok && Date.now() - start < ms) {
    ok = await condition().catch(() => false);
    if (!ok) await sleep(100);
  }
  check(name, ok);
};
const spentOn = async (host) => {
  const days = await ext.timeDays();
  return days.reduce(
    (sum, day) =>
      sum + Object.values(day.hosts[host] ?? {}).reduce((total, seconds) => total + seconds, 0),
    0,
  );
};

// ---- counting -----------------------------------------------------------------------------------
await ext.timeSeed([]);
const page = "<!doctype html><title>a page</title><p>hello</p>";
const x = await newPage();
await stub(x, [["https://twitter.com/", page]]);
const other = await newPage();
await stub(other, [["https://www.example.org/", page]]);
await x.goto("https://twitter.com/home", { waitUntil: "load" });
await other.goto("https://www.example.org/", { waitUntil: "load" });

await x.bringToFront();
await ext.timeDays();
const behindAtSwitch = await spentOn("example.org"); // it was in front until a moment ago
await until("time on the front tab is counted", async () => (await spentOn("x.com")) >= 1);
check("under the site's one name, whichever address it's on", (await spentOn("twitter.com")) === 0);
check("a tab behind it isn't counted", (await spentOn("example.org")) - behindAtSwitch < 0.5);

await other.bringToFront();
await ext.timeDays();
const xAtSwitch = await spentOn("x.com");
await until("the new front tab takes over", async () => (await spentOn("example.org")) >= 1);
check("and the old one stops", (await spentOn("x.com")) - xAtSwitch < 0.5);

await ext.set({ "unhooked.time.ignored": ["example.org"] });
await sleep(200);
const skipped = await spentOn("example.org");
await sleep(1200);
check("a site left out stops counting", (await spentOn("example.org")) - skipped < 0.5);
await ext.set({ "unhooked.time.ignored": [] });

await ext.set({ "unhooked.time.enabled": false });
await sleep(200);
const before = await spentOn("example.org");
await sleep(1200);
check("turning it off stops counting", (await spentOn("example.org")) - before < 0.5);
await ext.set({ "unhooked.time.enabled": true });

// Accuracy: what's counted is what passed on the clock. Each read takes a moment, longer on a slow
// machine, so the clock is measured both ways around the two reads, and the count must fall between.
await ext.timeSeed([]);
await x.bringToFront();
const beforeFirstRead = Date.now();
const first = await spentOn("x.com");
const afterFirstRead = Date.now();
await sleep(3000);
const beforeSecondRead = Date.now();
const counted = (await spentOn("x.com")) - first;
const afterSecondRead = Date.now();
const least = (beforeSecondRead - afterFirstRead) / 1000;
const most = (afterSecondRead - beforeFirstRead) / 1000;
check(
  "the count matches the clock",
  counted >= least - 0.05 && counted <= most + 0.05,
  `counted ${counted}, clock between ${least} and ${most}`,
);
await sleep(3000);
const snapshot = await ext.timeSnapshot();
const live = snapshot.state.open["x.com"];
const total = snapshot.days.reduce(
  (sum, day) =>
    sum + Object.values(day.hosts["x.com"] ?? {}).reduce((all, seconds) => all + seconds, 0),
  0,
);
check("the visit in progress is being timed", live?.seconds >= 5, JSON.stringify(snapshot.state));
check(
  "and it agrees with the time counted",
  Math.abs(live.seconds - total) < 0.01,
  `session ${live?.seconds}, total ${total}`,
);
await other.bringToFront();
await ext.timeDays();
check("looking away doesn't end it", (await ext.timeState()).open["x.com"]?.start === live.start);

// The real step, with signals that can't be staged in a test: focus, idle, a sleeping computer.
const countedOn = async (host = "x.com") => {
  const { days } = await ext.timeRead();
  return days.reduce(
    (sum, day) =>
      sum + Object.values(day.hosts[host] ?? {}).reduce((all, seconds) => all + seconds, 0),
    0,
  );
};
const scene = async (signals, ms = 1000) => {
  await ext.timeSeed([]);
  await x.bringToFront();
  await ext.timeStep(signals);
  await sleep(ms);
  await ext.timeStep(signals);
  return countedOn();
};
const inUse = { focused: true, idle: "active", audible: false, incognito: false };

check("time passes while in use", (await scene(inUse)) >= 0.9);
check("none while another app has the focus", (await scene({ ...inUse, focused: false })) === 0);
check("none in a private window", (await scene({ ...inUse, incognito: true })) === 0);
check(
  "none with the screen locked",
  (await scene({ ...inUse, idle: "locked", audible: true })) === 0,
);
check("none once you've stepped away", (await scene({ ...inUse, idle: "idle" })) === 0);
check(
  "but a video playing keeps counting",
  (await scene({ ...inUse, idle: "idle", audible: true })) >= 0.9,
);

await scene(inUse);
const beforeAway = await countedOn();
check("about to step away, time has been counted", beforeAway >= 0.9, String(beforeAway));
// This is a record of where time goes, whatever the extension is hiding.
await ext.set({ "unhooked.paused": true, "unhooked.site.x.enabled": false });
check("Pause all and a site's switch don't stop it counting", (await scene(inUse)) >= 0.9);
await ext.set({ "unhooked.paused": false, "unhooked.site.x.enabled": true });
await scene(inUse);
await ext.timeStep({ ...inUse, idle: "idle" });
check(
  "stepping away takes back the idle stretch",
  (await countedOn()) < 0.01,
  String(await countedOn()),
);
check("and stops counting", (await ext.timeRead()).state.watch === null);

await scene(inUse);
const beforeSleep = await countedOn();
await ext.timeRewind(8 * 3_600_000);
await ext.timeStep(inUse);
check(
  "a night asleep adds nothing",
  (await countedOn()) === beforeSleep,
  String(await countedOn()),
);

// Its icon, kept so showing it never touches the network.
const dot =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const iconPage = await newPage();
await stub(iconPage, [
  ["https://icon.example/", `<!doctype html><link rel="icon" href="${dot}"><title>icon</title>`],
]);
await iconPage.goto("https://icon.example/", { waitUntil: "load" });
await iconPage.bringToFront();
await until(
  "a site's icon is kept",
  async () => (await ext.timeIcons())["icon.example"]?.src.startsWith("data:") === true,
  8000,
);
await iconPage.close();

// ---- who: channels, streamers and accounts -------------------------------------------------------
await ext.timeSeed([]);
const whoSpent = async (key) =>
  (await ext.timeDays()).reduce((sum, day) => sum + (day.who?.[key] ?? 0), 0);
const seenOf = async (key) =>
  (await ext.timeRead()).days.reduce((sum, day) => sum + (day.seen?.[key] ?? 0), 0);

const streams = await newPage();
await stub(streams, [["https://www.twitch.tv/", page]]);
await streams.goto("https://www.twitch.tv/SomeStreamer", { waitUntil: "load" });
await streams.bringToFront();
await until("a stream's site is counted", async () => (await spentOn("twitch.tv")) >= 1);
check(
  "but not whose stream it is, until channels are turned on",
  (await whoSpent("twitch.tv/somestreamer")) === 0 && !Object.keys(await ext.timeNames()).length,
);
await ext.set({ "unhooked.time.who": true });
await until(
  "time on a Twitch channel goes to the streamer",
  async () => (await whoSpent("twitch.tv/somestreamer")) >= 1,
);

// Twitch changes channel without loading a page: the link is the new one's before the name is.
const channel = (login, name) =>
  `<a id="link" href="/${login}"><h1 class="tw-title">${name}</h1></a>`;
const hop = await newPage();
await stub(hop, [
  ["https://www.twitch.tv/", `<!doctype html><title>Twitch</title>${channel("first", "First")}`],
]);
await hop.goto("https://www.twitch.tv/first", { waitUntil: "load" });
await hop.bringToFront();
await until(
  "a streamer's name is kept",
  async () => (await ext.timeNames())["twitch.tv/first"] === "First",
  8000,
);
await hop.evaluate(() => {
  history.pushState({}, "", "/second");
  document.querySelector("#link").href = "/second";
  document.body.append(document.createElement("i"));
  setTimeout(() => (document.querySelector("h1").textContent = "Second"), 2000);
});
await sleep(1600);
check(
  "the last streamer's name isn't given to the next",
  (await ext.timeNames())["twitch.tv/second"] === undefined,
  (await ext.timeNames())["twitch.tv/second"],
);
await until(
  "who gets their own once it's drawn",
  async () => (await ext.timeNames())["twitch.tv/second"] === "Second",
  9000,
);
await hop.close();

// YouTube's watch page, as it's drawn: the address doesn't say whose the video is, the page does.
const video = (handle, name) =>
  `<!doctype html><title>a video</title><ytd-watch-metadata><div id="owner"><ytd-video-owner-renderer><a href="/@${handle}">.</a><yt-img-shadow id="avatar"><img src="https://yt3.ggpht.com/e2e-${handle}=s88"></yt-img-shadow></ytd-video-owner-renderer><ytd-channel-name id="channel-name"><a href="/@${handle}">${name}</a></ytd-channel-name></div></ytd-watch-metadata>`;
const tube = await newPage();
await stub(tube, [
  ["https://www.youtube.com/watch?v=one", video("SomeChannel", "Some Channel")],
  ["https://www.youtube.com/watch?v=two", video("OtherOne", "Other One")],
]);
await tube.goto("https://www.youtube.com/watch?v=one", { waitUntil: "load" });
await tube.bringToFront();
await until(
  "time on a video goes to its channel",
  async () => (await whoSpent("youtube.com/@somechannel")) >= 1,
  8000,
);
const streamerAtSwitch = await whoSpent("twitch.tv/somestreamer");
check("and not to the stream behind it", streamerAtSwitch < 30);
check(
  "under the name its page shows",
  (await ext.timeNames())["youtube.com/@somechannel"] === "Some Channel",
);
await tube.goto("https://www.youtube.com/watch?v=two", { waitUntil: "load" });
await tube.bringToFront();
await until(
  "the next video's channel takes over",
  async () => (await whoSpent("youtube.com/@otherone")) >= 1,
  8000,
);
const firstAtSwitch = await whoSpent("youtube.com/@somechannel");
await sleep(1200);
check(
  "and the last one's stops",
  (await whoSpent("youtube.com/@somechannel")) - firstAtSwitch < 0.5,
);
await ext.timeForgetPages();
const afterRestart = await whoSpent("youtube.com/@otherone");
await sleep(1200);
check(
  "a restarted background asks the page again",
  (await whoSpent("youtube.com/@otherone")) - afterRestart >= 0.9,
);
check(
  "the site's own time still counts as before",
  (await ext.timeDays()).some((day) => Object.keys(day.hosts["youtube.com"] ?? {}).length),
);

// Posts on X: each counts once it's been on screen for a second, under who posted it.
const post = (handle, id, name) =>
  `<article data-testid="tweet" style="height:120px"><div data-testid="User-Name"><a href="/${handle}">${name}</a> <a href="/${handle}">@${handle}</a> <a href="/${handle}/status/${id}"><time>1h</time></a></div></article>`;
const timeline = `<!doctype html><title>Home</title>${post("alice", 1, "Alice A")}${post("Alice", 2, "Alice A")}${post("bob", 3, "Bob")}<div style="height:4000px"></div>${post("carol", 4, "Carol")}`;
const feed = await newPage();
await stub(feed, [["https://x.com/", timeline]]);
await feed.goto("https://x.com/home", { waitUntil: "load" });
await feed.bringToFront();
await until(
  "posts on screen are counted by who posted them",
  async () => (await seenOf("x.com/@alice")) === 2,
  25_000,
);
check("each account separately", (await seenOf("x.com/@bob")) === 1);
check("a post never on screen isn't", (await seenOf("x.com/@carol")) === 0);
check("with the name it was shown under", (await ext.timeNames())["x.com/@alice"] === "Alice A");
await feed.evaluate(() => scrollTo(0, 10_000));
await until(
  "scrolling further counts what comes into view",
  async () => (await seenOf("x.com/@carol")) === 1,
  25_000,
);
await feed.evaluate(() => scrollTo(0, 0));
// Leaving X for another site in the same tab, before the next batch is due.
const leaving = await newPage();
await stub(leaving, [
  ["https://x.com/", `<!doctype html><title>Home</title>${post("dave", 9, "Dave")}`],
  ["https://www.twitch.tv/", page],
]);
await leaving.goto("https://x.com/home", { waitUntil: "load" });
await leaving.bringToFront();
await sleep(3000);
await leaving.goto("https://www.twitch.tv/SomeStreamer", { waitUntil: "load" });
await until(
  "posts seen just before leaving X count",
  async () => (await seenOf("x.com/@dave")) === 1,
  8000,
);
check("and not for the site gone to", (await seenOf("twitch.tv/dave")) === 0);
await leaving.close();
await feed.bringToFront();
await sleep(17_000);
check("and what's seen again isn't counted twice", (await seenOf("x.com/@alice")) === 2);
await ext.set({ "unhooked.time.ignored": ["x.com"] });
await feed.goto("https://x.com/home", { waitUntil: "load" });
await sleep(17_000);
check("a site left out counts no posts", (await seenOf("x.com/@alice")) === 2);
await ext.set({ "unhooked.time.ignored": [] });

// Channels and posts switched off: the sites still count, whose they were doesn't.
await ext.set({ "unhooked.time.who": false });
await feed.goto("https://x.com/home", { waitUntil: "load" });
await feed.bringToFront();
await sleep(17_000);
check("with channels off, no posts are counted", (await seenOf("x.com/@alice")) === 2);
const channelBefore = await whoSpent("youtube.com/@otherone");
const siteBefore = await spentOn("youtube.com");
await tube.bringToFront();
await sleep(2500);
await ext.timeDays();
check("nor time on a channel", (await whoSpent("youtube.com/@otherone")) === channelBefore);
check("while the site's time still counts", (await spentOn("youtube.com")) > siteBefore);
await ext.set({ "unhooked.time.who": true });
for (const tab of [streams, tube, feed]) await tab.close();

// A page reading everything mustn't be handed a year of browsing.
const keys = await other.evaluate(() => Object.keys(localStorage));
check("nothing is left in the page", keys.length === 0);
check(
  "nothing reaches extension storage that content scripts read",
  Object.keys(await ext.get(null)).every((key) => !/^\d{4}-/.test(key) && !key.includes("days")),
);

// ---- the page (Chrome only: Firefox will not let automation open extension pages) ---------------
if (BROWSER !== "chrome") {
  await close();
  finish();
}

const hours = (from, to, seconds) =>
  Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, seconds]));
const record = (daysAgo, hosts) => ({ date: dateKey(Date.now() - daysAgo * 86_400_000), hosts });
await ext.set({ "unhooked.time.enabled": false }); // keep the numbers still while testing them
const session = (host, daysAgo, seconds) => {
  const start = Date.now() - daysAgo * 86_400_000 - 600_000;
  return { host, start, end: start + seconds * 1000, seconds };
};
const withSessions = (entry, sessions) => ({ ...entry, sessions });
await ext.timeSeed([
  record(13, {}),
  {
    ...withSessions(record(0, { "x.com": hours(8, 10, 1800), "example.org": hours(9, 10, 900) }), [
      session("x.com", 0, 3600),
      session("example.org", 0.2, 900),
    ]),
    who: { "x.com/@alice": 1200, "youtube.com/@somechannel": 600, "twitch.tv/xqc": 2400 },
    seen: { "x.com/@alice": 9, "x.com/@bob": 1 },
  },
  withSessions(record(1, { "x.com": hours(20, 22, 3600), "youtube.com": hours(21, 22, 1800) }), [
    session("x.com", 1, 300),
    session("x.com", 1.2, 45),
    session("youtube.com", 1.4, 1800),
  ]),
  record(3, { "<b>weird</b>.example": hours(10, 11, 600), "example.org": hours(10, 11, 1200) }),
  record(10, { "x.com": hours(9, 11, 3600) }),
]);

const worker = await browser.waitForTarget((t) => t.type() === "service_worker");
const url = `chrome-extension://${new URL(worker.url()).host}/ui/time/index.html`;
const app = await newPage({ width: 1280, height: 900 });
const errors = [];
app.on("pageerror", (error) => errors.push(String(error)));
// Everything it shows is the extension's own: not a single request leaves the browser.
const outside = [];
app.on("request", (request) => {
  if (!/^(chrome-extension|data|blob):/.test(request.url())) outside.push(request.url());
});
await app.goto(url, { waitUntil: "load" });
await app.bringToFront();

const text = (selector) => app.$eval(selector, (el) => el.textContent);
const rows = () => app.$$eval("#sites li", (items) => items.map((li) => li.dataset.host));

await until(
  "the total counts up to its real value",
  async () => (await text("#hero")) === "4h 15m",
);
check("it says what the number is", (await text("#heroNote")) === "online in the last 7 days");
check(
  "it compares with the time before",
  (await text("#heroCompare")) === "2h 15m more than the 7 days before",
);
check(
  "sites are ranked",
  (await rows()).join() === "x.com,example.org,youtube.com,<b>weird</b>.example",
);
check(
  "a site's name is shown as text, never as markup",
  await app.$eval("#sites li:last-child .site-name", (el) => el.children.length === 0),
);
check("the tiles agree", (await text("#tileSites")) === "4");
check(
  "a site with no icon yet shows its first letter",
  (await app.$eval('#sites li[data-host="example.org"] .site-icon', (el) => el.textContent)) ===
    "E",
);
await ext.timeSetNames({ "youtube.com/@somechannel": "Some Channel", "twitch.tv/xqc": "xQc" });
await ext.timeSetAvatar("twitch.tv/xqc", dot);
await ext.timeSetAvatar("x.com/@alice", "https://pbs.twimg.com/profile_images/1/a_normal.jpg");
await app.reload({ waitUntil: "load" });
await until("the total is back after a reload", async () => (await text("#hero")) === "4h 15m");
const whoRows = (list) =>
  app.$$eval(`#${list} li`, (items) =>
    items.map((li) =>
      [
        li.querySelector(".site-name").textContent,
        li.querySelector(".who-handle")?.textContent ?? "",
        li.querySelector(".site-time").textContent,
      ].join("|"),
    ),
  );
check(
  "channels and accounts are ranked by time, named as their pages show them",
  (await whoRows("who")).join() ===
    "xQc||40m · 57%,@alice||20m · 29%,Some Channel|@somechannel|10m · 14%",
  (await whoRows("who")).join(),
);
const pictured = () =>
  app.$$eval("#who li", (items) =>
    items.map((li) => li.querySelector(".who-avatar img")?.getAttribute("src")?.slice(0, 5) ?? "-"),
  );
await until(
  "a channel with a kept picture shows it, an address never",
  async () => (await pictured()).join() === "data:,-,-",
);
check(
  "with its site in the corner",
  await app.$eval(
    '#who li[data-key="twitch.tv/xqc"]',
    (li) => !!li.querySelector(".who-avatar .who-site"),
  ),
);
check(
  "accounts are ranked by posts seen",
  (await whoRows("seen")).join() === "@alice||9 posts,@bob||1 post",
  (await whoRows("seen")).join(),
);
await app.click('#sites li[data-host="example.org"] button');
await until("picking a site narrows them to it", async () => (await whoRows("who")).length === 0);
check(
  "and leaves out posts where a site counts none",
  await app.$eval("#seenSection", (el) => el.hidden),
);
await app.click('#sites li[data-host="x.com"] button');
await until("another site shows its own", async () =>
  (await whoRows("who")).join().startsWith("@alice"),
);
check("posts show again for X", !(await app.$eval("#seenSection", (el) => el.hidden)));
await app.click("#clearSite");
await ext.timeSetIcon("x.com", dot);
await until("and its icon once there is one", () =>
  app.$eval('#sites li[data-host="x.com"] .site-icon img', (el) => el.src.startsWith("data:")),
);

// Sessions, worked out by hand from what was seeded: 3600, 900, 300, 45 and 1800 seconds.
await until("sessions are counted", async () => (await text("#sessionCount")) === "5");
await until("with their average", async () => (await text("#sessionAverage")) === "22m");
check("and median", (await text("#sessionMedian")) === "median 15m");
await until("the longest", async () => (await text("#sessionLongest")) === "1h");
await until("the shortest", async () => (await text("#sessionShortest")) === "45s");
await until("and time in long stretches", async () => (await text("#sessionLong")) === "1h 45m");
check("as a share", (await text("#sessionLongNote")).startsWith("95%"));
check("the longest says what and when", (await text("#sessionLongestNote")).startsWith("x.com · "));
await app.click("#openRecap");
await until("the recap opens", () => app.$eval("#recapDialog", (el) => el.open));
check("it starts with the year's total", /\d/.test(await text(".recap-big")));
for (const step of [1, 2, 3, 4]) {
  await app.click("#recapNext");
  await until(`to screen ${step + 1}`, async () =>
    (await text("#recapStep")).startsWith(`${step + 1} of`),
  );
}
await until("it ends on a card with marks on it", () =>
  app.$eval("#recapCard", (canvas) => {
    const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let marks = 0;
    for (let i = 0; i < data.length; i += 4 * 97) if (data[i] > 180 && data[i + 1] < 110) marks++;
    return marks > 20;
  }),
);
await app.click("#closeRecap");
await until("and closes", () => app.$eval("#recapDialog", (el) => !el.open));
check("with the site's icon", (await app.$("#sessionLongestNote .site-icon img")) !== null);
check(
  "and the longest sessions are listed with their icons",
  await app.$$eval("#longSessions li", (rows) => {
    const first = rows[0];
    return (
      rows.length > 0 &&
      rows.length <= 5 &&
      first.textContent.includes("x.com") &&
      first.querySelector(".site-icon img") !== null
    );
  }),
);
await until(
  "lengths are sorted into groups",
  async () =>
    (await app.$$eval("#buckets .count", (counts) => counts.map((c) => c.textContent))).join() ===
    "1,,1,1,1,1",
);
check(
  "every site has its numbers",
  (
    await app.$$eval("#siteNumbers tr:first-child td", (cells) => cells.map((c) => c.textContent))
  ).join() === "x.com,3h,3,21m,45s,1h",
);
check(
  "a site with no sessions yet says so rather than showing zero",
  (await app.$$eval("#siteNumbers tr:last-child td", (cells) => cells[2].textContent)) === "–",
);
const chart = "#timeline";
check("a week has seven points", (await app.$eval(chart, (el) => el.dataset.count)) === "7");
await until(
  "the line is drawn, with its gradient under it",
  () =>
    app.$eval(chart, (el) => {
      const line = el.querySelector(".line-stroke").getAttribute("d");
      const area = el.querySelector(".line-area").getAttribute("d");
      return line.startsWith("M") && line.includes("C") && area.endsWith("Z");
    }),
  3000,
);
const fill = await app.$eval(`${chart} .line-area`, (el) => {
  const gradient = document.querySelector(el.getAttribute("fill").slice(4, -1));
  return [...gradient.children].map((stop) => getComputedStyle(stop).stopColor);
});
check(
  "the gradient stays on the scheme's colour",
  fill.every((color) => color === "rgb(255, 61, 34)"),
  fill.join(),
);
check(
  "today, not over yet, is the one point in red",
  await app.$eval(`${chart} .line-end`, (el) => getComputedStyle(el).fill === "rgb(227, 23, 12)"),
);
await until(
  "nothing is left animating out of place",
  () =>
    app.$eval(chart, (el) => {
      const box = el.getBoundingClientRect();
      const line = el.querySelector(".line-stroke").getBoundingClientRect();
      return line.bottom <= box.bottom && line.top >= box.top;
    }),
  3000,
);

// Hover and keyboard read the same values, and the pointer only has to find the x.
const pointX = async (index, of = 7) =>
  app.$eval(
    chart,
    (el, [index, of]) => {
      const box = el.getBoundingClientRect();
      const left = box.left + 40;
      return [left + ((box.width - 54) * index) / (of - 1), box.top + 8];
    },
    [index, of],
  );
const [yesterdayX, nearTop] = await pointX(5);
await app.mouse.move(yesterdayX, nearTop);
await until("pointing above a day still finds it", async () =>
  (await text("#tipValue")).startsWith("2h 30m"),
);
check(
  "the tooltip is visible",
  await app.$eval("#tip", (el) => !el.hidden && !el.classList.contains("is-away")),
);
check(
  "with a line marking the day",
  await app.$eval(`${chart} .line-hair`, (el) => el.style.opacity === "1"),
);
await app.mouse.move(5, 5);
await until("and leaves with the pointer", () =>
  app.$eval("#tip", (el) => el.classList.contains("is-away")),
);
await app.focus(chart);
await until("focus lands on the latest point", async () =>
  (await text("#tipLabel")).endsWith("so far"),
);
await app.keyboard.press("ArrowLeft");
await until("arrow keys walk the line", async () => (await text("#tipValue")).startsWith("2h 30m"));
check(
  "with one tab stop for the whole chart",
  await app.$eval(
    chart,
    (el) => el.tabIndex === 0 && el.querySelectorAll("[tabindex]").length === 0,
  ),
);
check(
  "and a description for a screen reader",
  (await app.$eval(chart, (el) => el.getAttribute("aria-label"))).includes("2h 30m"),
);
await app.keyboard.press("Tab");
await app.mouse.move(5, 5);

// The heat grid.
check("the grid has every hour of the week", (await app.$$("#heat .cell")).length === 168);
check(
  "hours with time stand out",
  (await app.$$("#heat .cell.has-time")).length === 5,
  String((await app.$$("#heat .cell.has-time")).length),
);

// Ranges reuse the marks.
await app.click('[data-range="30"]');
await until(
  "a longer range adds what's further back",
  async () => (await text("#hero")) === "6h 15m",
);
await app.click('[data-range="today"]');
await until("today shows today", async () => (await text("#hero")) === "1h 15m");
check("drawn by the hour", (await app.$eval(chart, (el) => el.dataset.count)) === "24");
check(
  "with no line into hours that haven't happened",
  Number(await app.$eval(chart, (el) => el.dataset.plotted)) === new Date().getHours() + 1,
);
await app.click('[data-range="7"]');
await until("back to the week", async () => (await text("#hero")) === "4h 15m");
const markLeft = await app.$eval("#rangesMark", (el) => el.getBoundingClientRect().left);
const pressedLeft = await app.$eval('[data-range="7"]', (el) => el.getBoundingClientRect().left);
await sleep(400);
check(
  "the range's underline follows",
  Math.abs(
    (await app.$eval("#rangesMark", (el) => el.getBoundingClientRect().left)) - pressedLeft,
  ) < 2,
  String(markLeft),
);

// One site.
await app.click('#sites li[data-host="x.com"] button');
await until("choosing a site narrows everything", async () => (await text("#hero")) === "3h");
check("the list stays, to choose another", (await rows()).length === 4);
check("it's named", (await text("#heroNote")) === "on x.com in the last 7 days");
await until("sessions narrow with it", async () => (await text("#sessionCount")) === "3");
await until("to that site's", async () => (await text("#sessionAverage")) === "21m");
await app.click("#clearSite");
await until("and it can be cleared", async () => (await text("#hero")) === "4h 15m");

// Sharing.
await app.click("#openShare");
await until("Share opens its dialog", () => app.$eval("#shareDialog", (el) => el.open));
const size = await app.$eval("#card", (el) => [el.width, el.height]);
check("the card is 16:9, at twice the size", size.join() === "2400,1350");
const drawn = await app.$eval("#card", (el) => {
  const { data } = el.getContext("2d").getImageData(0, 0, el.width, el.height);
  let bright = 0;
  let marks = 0;
  for (let i = 0; i < data.length; i += 400) {
    if (data[i] > 200 && data[i + 1] > 200) bright++;
    if (data[i] > 180 && data[i + 1] < 110 && data[i + 2] < 90) marks++;
  }
  return { bright, marks };
});
check("it has text and marks on it", drawn.bright > 50 && drawn.marks > 50, JSON.stringify(drawn));
const picture = () => app.$eval("#card", (el) => el.toDataURL("image/png").length);
const withNames = await picture();
await app.click("#shareDialog .share-actions .foot-switch");
await sleep(100);
check("site names can be left out", (await picture()) !== withNames);
await app.evaluate(() => {
  navigator.clipboard.write = async () => {
    window.copiedImage = true;
  };
});
const intent = browser.waitForTarget((t) => t.url().includes("x.com/intent/post"), {
  timeout: 5000,
});
await app.click("#postX");
const compose = await intent;
await until("Post on X copies the picture first", () =>
  app.evaluate(() => window.copiedImage === true),
);
const said = decodeURIComponent(compose.url());
check("and opens a post with the words in", said.includes("4h 15m online in the last 7 days"));
check(
  "without naming sites when they're left out",
  !said.includes("x.com took") && !said.includes("% of it"),
);
await (await compose.page())?.close();
await app.bringToFront();
await until("it says to paste", async () => (await text("#shareStatus")).includes("Paste"));
await app.click("#closeShare");
await until("the dialog closes", () => app.$eval("#shareDialog", (el) => !el.open));

// Forgetting a site, and changing your mind.
await app.click('#sites li[data-host="youtube.com"] button');
await until("a site is chosen", async () => (await text("#clearSite")) === "youtube.com");
await app.click("#forgetSite");
await until("Forget removes its history", async () => !(await rows()).includes("youtube.com"));
check(
  "and stops counting it",
  (await ext.get("unhooked.time.ignored"))["unhooked.time.ignored"].includes("youtube.com"),
);
check("the page says where to bring it back", (await text("#ignored")).includes("youtube.com"));
await app.click("#status button");
await until("Undo brings both back", async () => (await rows()).includes("youtube.com"));
check(
  "counting it again",
  ((await ext.get("unhooked.time.ignored"))["unhooked.time.ignored"] ?? []).length === 0,
);

await ext.set({ "unhooked.time.enabled": true }); // the page is in front, which never counts
await sleep(200);
// If the background doesn't answer, say so rather than quietly showing nothing.
await app.evaluate(() => {
  window.realSend = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = async () => undefined;
});
await until(
  "a background that isn't counting is reported",
  async () => (await text("#notice")).includes("out of date"),
  8000,
);
check("with a way to fix it", (await app.$("#restartTracker")) !== null);
await app.evaluate(() => {
  chrome.runtime.sendMessage = window.realSend;
});
await until(
  "and the report goes once it answers",
  async () => !(await app.$("#restartTracker")),
  8000,
);

await app.click("#eraseAll");
await until("Erase everything empties it", async () => (await rows()).length === 0);
check("and explains the empty page", (await text("#notice")).startsWith("Nothing yet"));
await until("the number comes down to nothing", async () => (await text("#hero")) === "0s");
await app.click("#status button");
await until("Undo puts it back too", async () => (await rows()).length === 4);

// Reduced motion: every number lands at once.
await app.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
await app.click('[data-range="30"]');
check("with reduced motion, numbers land at once", (await text("#hero")) === "6h 15m");
await app.emulateMediaFeatures([]);

// Narrow windows.
await app.setViewport({ width: 390, height: 800 });
await sleep(300);
check(
  "no sideways scrolling on a phone-sized window",
  await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
);
await app.setViewport({ width: 1280, height: 900 });
const whoSwitch = () => app.$eval("#whoSwitch", (el) => [el.checked, el.disabled].join());
await ext.set({ "unhooked.time.enabled": false, "unhooked.time.who": false });
await until(
  "channels can't be counted while time isn't",
  async () => (await whoSwitch()) === "false,true",
);
await ext.set({ "unhooked.time.enabled": true });
await until(
  "with time on, channels stay off until chosen",
  async () => (await whoSwitch()) === "false,false",
);
// A site with no channels, so the lists are empty and say why.
await app.click('#sites li[data-host="example.org"] button');
const emptySays = () =>
  app.$eval("#whoEmpty", (el) =>
    el.hidden
      ? "hidden"
      : [...el.querySelectorAll("[data-when]")]
          .filter((part) => !part.hidden)
          .map((part) => part.dataset.when)
          .join(),
  );
await until(
  "an empty list says how to turn channels on",
  async () => (await emptySays()) === "off",
);
await app.$eval("#whoSwitch", (el) => el.click());
await until(
  "and can be turned on",
  async () => (await ext.get("unhooked.time.who"))["unhooked.time.who"] === true,
);
await until("after which it no longer asks for that", async () => (await emptySays()) === "on");
await app.click("#clearSite");
await ext.set({ "unhooked.time.enabled": false });
check("no errors on the page", errors.length === 0, errors.join("; "));
check("nothing on the page reached the network", outside.length === 0, outside.join(", "));

await close();
finish();
