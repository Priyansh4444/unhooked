/** The control registry's ids alone, for scripts that only need to know which controls exist. */
import { featureIds } from "./tables.macro.ts" with { type: "macro" };

export const FEATURE_IDS = featureIds();
