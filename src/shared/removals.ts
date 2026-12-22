/** Wand removals as stored: read by every page script that applies, adds or previews one. */
import type { RawStorage } from "./switches.ts";

/** Something the wand removed: a selector found by clicking the page, and what it was called. */
export interface CustomRule {
  selector: string;
  label: string;
  at: number;
  /** What the wand called it, kept once the user renames it. */
  original?: string;
}

export const customKey = (siteId: string): string => `unhooked.custom.${siteId}`;

/** The site's wand removals, ignoring anything malformed in storage. `siteId` may be `web:<host>`. */
export function customRules(raw: RawStorage, siteId: string): CustomRule[] {
  const list = raw[customKey(siteId)];
  if (!Array.isArray(list)) return [];
  return list.filter(
    (rule): rule is CustomRule =>
      !!rule &&
      typeof rule.selector === "string" &&
      rule.selector.length > 0 &&
      rule.selector.length < 600,
  );
}
