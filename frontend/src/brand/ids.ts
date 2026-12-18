// The sites this codebase builds. One build serves exactly one of them.
// Kept free of imports: next.config.ts loads this file too.
export const BRAND_IDS = ["tts", "ikms"] as const;

export type BrandId = (typeof BRAND_IDS)[number];

export function isBrandId(value: unknown): value is BrandId {
  return (BRAND_IDS as readonly unknown[]).includes(value);
}
