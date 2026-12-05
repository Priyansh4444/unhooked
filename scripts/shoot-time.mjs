// CHROME_PATH=… bun scripts/shoot-time.mjs [out.png]   the time page, filled with made-up data
// A throwaway profile, so nothing of yours is read or shown.
import { launch, sleep } from "../e2e/lib.mjs";
import { dateKey } from "../src/time/tracker.ts";

const out = process.argv[2] ?? "time-page.png";
const { browser, newPage, ext, close } = await launch();
const hours = (from, to, seconds) =>
  Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, seconds]));
const day = (daysAgo, hosts, who = {}, seen = {}) => ({
  date: dateKey(Date.now() - daysAgo * 86_400_000),
  hosts,
  who,
  seen,
});

await ext.set({ "unhooked.time.enabled": false });
await ext.timeSeed([
  day(
    0,
    {
      "youtube.com": hours(19, 22, 2400),
      "x.com": hours(9, 11, 1500),
      "twitch.tv": hours(21, 23, 1800),
      "reddit.com": hours(13, 14, 900),
    },
    {
      "youtube.com/@veritasium": 3000,
      "youtube.com/@mkbhd": 2400,
      "youtube.com/@tomscottgo": 1800,
      "twitch.tv/xqc": 2600,
      "twitch.tv/theprimeagen": 1000,
      "x.com/@theo": 1200,
      "reddit.com/r/rust": 700,
    },
    { "x.com/@theo": 42, "x.com/@dhh": 17, "x.com/@rauchg": 11, "x.com/@karpathy": 6 },
  ),
  day(
    1,
    { "youtube.com": hours(20, 23, 3000), "x.com": hours(8, 10, 1200) },
    { "youtube.com/@veritasium": 2000, "youtube.com/@mkbhd": 3200, "x.com/@dhh": 800 },
    { "x.com/@theo": 20, "x.com/@dhh": 25 },
  ),
  day(
    3,
    { "twitch.tv": hours(20, 23, 3000), "reddit.com": hours(12, 13, 1800) },
    {
      "twitch.tv/xqc": 6000,
      "reddit.com/r/rust": 1500,
    },
  ),
  day(5, { "youtube.com": hours(18, 20, 2400), "x.com": hours(9, 10, 1800) }),
]);
await ext.timeSetNames({
  "youtube.com/@veritasium": "Veritasium",
  "youtube.com/@mkbhd": "Marques Brownlee",
  "youtube.com/@tomscottgo": "Tom Scott",
  "twitch.tv/xqc": "xQc",
  "twitch.tv/theprimeagen": "ThePrimeagen",
  "x.com/@theo": "Theo",
  "x.com/@dhh": "DHH",
  "x.com/@rauchg": "Guillermo Rauch",
  "x.com/@karpathy": "Andrej Karpathy",
});

const worker = await browser.waitForTarget((t) => t.type() === "service_worker");
const app = await newPage({ width: 1280, height: 900 });
await app.goto(`chrome-extension://${new URL(worker.url()).host}/ui/time/index.html`, {
  waitUntil: "load",
});
await app.bringToFront();
await sleep(2500); // the numbers count up
await app.screenshot({ path: out, fullPage: true });
await close();
console.log(out);
