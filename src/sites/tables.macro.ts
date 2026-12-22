/**
 * Runs while building, not in the extension: what page scripts need from the control registry and
 * YouTube's stylesheet, worked out once and written into the bundle as plain data. Import it only
 * `with { type: "macro" }` (sites/tables.ts and sites/preview do).
 */
import { readFileSync } from "node:fs";
import { CONTROL_SITES } from "./registry.ts";
import type { ControlSiteId, Route } from "./routes.ts";
import { OPTION_CLASSES, YOUTUBE_OPTION_KEYS } from "./youtube/options.ts";
import { parseOptionSelectors } from "./youtube/selectors.ts";

/** Every site's control ids. */
export const featureIds = (): Record<ControlSiteId, string[]> =>
  Object.fromEntries(
    CONTROL_SITES.map((site) => [site.id, site.features.map((f) => f.id)]),
  ) as Record<ControlSiteId, string[]>;

/** What a control hides, and when: the routes it's for, or the <html> classes it needs. */
export interface Covers {
  routes?: readonly Route[];
  needs?: string[];
  selectors: readonly string[];
}

/** For the hover preview: site, then control, to what it covers. */
export function coverage(): Record<string, Record<string, Covers[]>> {
  const css = readFileSync(new URL("./youtube/controls.css", import.meta.url), "utf8");
  const parsed = parseOptionSelectors(css);
  return Object.fromEntries(
    CONTROL_SITES.map((site) => [
      site.id,
      site.id === "youtube"
        ? Object.fromEntries(
            YOUTUBE_OPTION_KEYS.map((key) => [
              key,
              (parsed.get(OPTION_CLASSES[key]) ?? []).map(({ requires, selector }) => ({
                ...(requires.length && { needs: requires }),
                selectors: [selector],
              })),
            ]),
          )
        : Object.fromEntries(site.features.map((f) => [f.id, f.rules])),
    ]),
  );
}
