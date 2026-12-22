/**
 * X's Layout switches: centering and text size, and the film button on posts. The look lives in
 * style.css, gated on classes set here on <html>; the things X's other switches hide come from the
 * control registry.
 */
import { ext } from "../../shared/ext-api.ts";
import { FILM_START } from "../film/protocol.ts";
import { runPageController } from "../../shared/page-runtime.ts";
import { isPaused, siteSwitchOn } from "../../shared/switches.ts";
import { DEFAULTS, STORAGE_KEYS, countsWho } from "../../shared/settings.ts";
import { countSeenPosts, watchPosts } from "./seen.ts";

const numberOr = (value: unknown, fallback: number): number =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;

/** Only writes a change, because the runtime re-renders after changes to <html>. */
function setVariable(html: HTMLElement, name: string, value: string | null): void {
  if (html.style.getPropertyValue(name) === (value ?? "")) return;
  if (value === null) html.style.removeProperty(name);
  else html.style.setProperty(name, value);
}

// ---- the film button, in each post's row of actions -------------------------------------------

const SLOT = "uh-film-slot";
const CHECK_EVERY_MS = 250;
// Drawn on X's own 24-unit grid and stroke, and sized from the icons beside it when it's placed.
const FILM_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 8.5h15.6c.7 0 1.2.5 1.2 1.2v9.1c0 .7-.5 1.2-1.2 1.2H4.2c-.7 0-1.2-.5-1.2-1.2V9.7c0-.7.5-1.2 1.2-1.2z"/><path d="M3.4 8.4 19.6 4l.9 3.4M8.4 7l1.4 1.5M13.4 5.7l1.4 1.5"/></svg>';

const film = globalThis as {
  __unhookedFilm?: { frame(post: HTMLElement, alone: boolean): void };
};

/** Film mode is only loaded when it's wanted, not on every visit to X. */
async function framePost(post: HTMLElement): Promise<void> {
  if (!film.__unhookedFilm) await ext.runtime.sendMessage({ action: FILM_START });
  film.__unhookedFilm?.frame(post, true);
}

/**
 * Every button is a copy of this one, and one listener answers for them all. It's on the document,
 * after the window's, so film mode and the wand still get the click first while they're on.
 */
const slotTemplate = document.createElement("div");
slotTemplate.className = SLOT;
slotTemplate.innerHTML = `<button type="button" class="uh-film-btn" title="Frame this post" aria-label="Frame this post in film mode">${FILM_ICON}</button>`;

function onFilmClick(event: MouseEvent): void {
  const post = (event.target as Element).closest?.(`.${SLOT} button`)?.closest("article");
  if (!post) return;
  // A click anywhere else on a post opens it.
  event.preventDefault();
  event.stopPropagation();
  void framePost(post);
}

const POST = 'article[data-testid="tweet"]';

/**
 * Directly left of the last action, Share, on every post and every layout, so the rest of the row
 * keeps X's own rhythm. X can draw actions after the rest, so this is checked again every time.
 */
function addFilmButtons(): void {
  const moves: { row: Element; slot: HTMLElement; width?: number; color?: string }[] = [];
  for (const row of document.querySelectorAll(`${POST} [role="group"]`)) {
    const last = row.lastElementChild;
    if (last?.previousElementSibling?.className === SLOT) continue;
    const slot = row.querySelector<HTMLElement>(`:scope > .${SLOT}`);
    // X's icons change size between the timeline and a post's own page, so copy them, not a number.
    const icon = (last === slot ? last?.previousElementSibling : last)?.querySelector("svg");
    const neighbour = icon ?? row.querySelector(`:scope > :not(.${SLOT}) svg`);
    moves.push({
      row,
      slot: slot ?? (slotTemplate.cloneNode(true) as HTMLElement),
      width: neighbour?.getBoundingClientRect().width,
      color: neighbour ? getComputedStyle(neighbour).color : undefined,
    });
  }
  // Every measurement first: a change between two of them would have the browser lay X out again
  // for each post.
  for (const { row, slot, width, color } of moves) {
    if (width !== undefined) slot.style.setProperty("--uh-film-size", `${width}px`);
    if (color) slot.style.color = color;
    const last = row.lastElementChild;
    row.insertBefore(slot, last === slot ? slot.previousElementSibling : last);
  }
}

// One watch on the page for both the film buttons and counting posts seen: X changes its page
// constantly, and each watch on all of it is woken by every change.
let buttonsOn = false;
let counting = false;
let checking: ReturnType<typeof setTimeout> | undefined;

function checkPosts(): void {
  clearTimeout(checking);
  checking = undefined;
  if (counting) watchPosts(document.querySelectorAll(POST));
  if (buttonsOn) addFilmButtons();
}

const postWatcher = new MutationObserver(() => {
  checking ??= setTimeout(checkPosts, CHECK_EVERY_MS);
});

function watchPostsFor(buttons: boolean, count: boolean): void {
  const was = buttonsOn || counting;
  if (buttonsOn && !buttons) {
    document.removeEventListener("click", onFilmClick, true);
    for (const slot of document.querySelectorAll(`.${SLOT}`)) slot.remove();
  } else if (buttons && !buttonsOn) document.addEventListener("click", onFilmClick, true);
  const changed = buttons !== buttonsOn || count !== counting;
  buttonsOn = buttons;
  counting = countSeenPosts(count);
  if (!changed) return;
  if (buttonsOn || counting) {
    checkPosts();
    if (!was) postWatcher.observe(document.documentElement, { subtree: true, childList: true });
    return;
  }
  postWatcher.disconnect();
  clearTimeout(checking);
  checking = undefined;
}

runPageController({
  render(raw, html) {
    const on = !isPaused(raw) && siteSwitchOn(raw, "x");
    // Counting is the time page's, so it follows that switch, not X's.
    watchPostsFor(on && raw[STORAGE_KEYS.TWITTER_FILM_BUTTON] !== false, countsWho(raw));
    html.classList.toggle("uh-x-center", on && raw[STORAGE_KEYS.TWITTER_CENTER_TIMELINE] === true);
    const width = numberOr(raw[STORAGE_KEYS.TWITTER_WIDTH], DEFAULTS.TWITTER_WIDTH);
    setVariable(html, "--twitter-width", `${width}%`);

    const customFont = on && raw[STORAGE_KEYS.TWITTER_USE_DEFAULT_FONT] === false;
    html.classList.toggle("uh-x-font", customFont);
    const size = numberOr(raw[STORAGE_KEYS.TWITTER_FONT_SIZE], DEFAULTS.TWITTER_FONT_SIZE);
    setVariable(html, "--twitter-font-size", customFont ? `${size}px` : null);
    setVariable(
      html,
      "--twitter-icon-scale",
      customFont ? String(1 + (size / 15 - 1) * 0.5) : null,
    );
  },
});
