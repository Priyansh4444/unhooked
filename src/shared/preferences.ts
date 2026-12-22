/**
 * Hide-control preferences: independent scalar storage keys, so unrelated writes can't overwrite
 * each other. Only the popup writes them.
 *
 * This brings the whole control registry with it, so page scripts and the background read
 * shared/switches.ts, shared/redirect.ts and shared/removals.ts instead.
 */
import { controlSiteById, type ControlSite } from "../sites/registry.ts";
import { mergeLegacyOptions, type YouTubeOptions } from "../sites/youtube/options.ts";
import { isSitePath, skipSettings, type SkipSettings } from "./redirect.ts";
import type { CustomRule } from "./removals.ts";
import { STORAGE_KEYS } from "./settings.ts";
import { bool, keyOf, type RawStorage } from "./switches.ts";

export { youTubeOptions } from "../sites/youtube/options.ts";
export { isSitePath } from "./redirect.ts";
export { customKey, customRules, type CustomRule } from "./removals.ts";

export { isPaused, mergeChanges, siteSwitchOn, siteSwitchPatch } from "./switches.ts";

export type { RawStorage } from "./switches.ts";
export type Preset = "balanced" | "hideAll" | "clear";
export const PRESETS: readonly Preset[] = ["balanced", "hideAll", "clear"];

export interface SiteSettings extends SkipSettings {
  features: Record<string, boolean>;
}

/** Keys that are about the whole site rather than one control. */
const SITE_KEYS = ["enabled", "redirect", "redirectTo"];

/** A preference's storage key, checked: writing one nothing reads would be lost silently. */
export function preferenceKey(siteId: string, featureId: string): string {
  const site = controlSiteById(siteId);
  if (!site || (!SITE_KEYS.includes(featureId) && !site.features.some((f) => f.id === featureId)))
    throw new Error(`Unknown preference ${siteId}.${featureId}`);
  return keyOf(siteId, featureId);
}

/** Missing YouTube keys fall back to the legacy `unhookedOptions` object; explicit values win. */
export function resolveSettings(raw: RawStorage, site: ControlSite): SiteSettings {
  const legacy = mergeLegacyOptions(raw[STORAGE_KEYS.LEGACY_YOUTUBE_OPTIONS]);
  const features: Record<string, boolean> = {};
  for (const f of site.features) {
    features[f.id] = bool(
      raw[keyOf(site.id, f.id)],
      site.id === "youtube" ? legacy[f.id as keyof YouTubeOptions] : false,
    );
  }
  return { ...skipSettings(raw, site.id), features };
}

export function featurePatch(siteId: string, featureId: string, value: boolean): RawStorage {
  if (typeof value !== "boolean") throw new TypeError("Preference must be boolean");
  return { [preferenceKey(siteId, featureId)]: value };
}

export function redirectToPatch(siteId: string, path: string): RawStorage {
  if (!isSitePath(path)) throw new TypeError("Redirect target must be a path on the same site");
  return { [preferenceKey(siteId, "redirectTo")]: path };
}

export function presetPatch(siteId: string, preset: Preset): RawStorage {
  const site = controlSiteById(siteId);
  if (!site || !PRESETS.includes(preset)) throw new Error(`Unknown preset ${siteId}.${preset}`);
  return Object.fromEntries(
    site.features
      .filter((f) => !f.layout)
      .map((f) => [
        preferenceKey(siteId, f.id),
        preset === "hideAll" || (preset === "balanced" && f.balanced),
      ]),
  );
}

/** The first preset whose patch matches the current choices (two can coincide on small sites). */
export function matchingPreset(siteId: string, state: SiteSettings): Preset | undefined {
  const site = controlSiteById(siteId)!;
  return PRESETS.find((preset) => {
    const patch = presetPatch(siteId, preset);
    return site.features.every(
      (f) => f.layout || patch[preferenceKey(siteId, f.id)] === state.features[f.id],
    );
  });
}

/** The removals with one renamed; an empty name goes back to what the wand called it. */
export function renameRule(rules: CustomRule[], selector: string, label: string): CustomRule[] {
  return rules.map((rule) =>
    rule.selector === selector
      ? {
          ...rule,
          label: label.trim().slice(0, 80) || rule.original || rule.label,
          original: rule.original ?? rule.label,
        }
      : rule,
  );
}
