import { isBrandId, type BrandId } from "./ids";
import { ikms } from "./ikms";
import { tts } from "./tts";
import type { Brand } from "./types";

const brands: Record<BrandId, Brand> = { tts, ikms };

// Written out in full so `next build` inlines the value: the brand is frozen
// into the build, and next.config.ts refuses to start without a valid one.
const id = process.env.NEXT_PUBLIC_BRAND;
if (!isBrandId(id)) {
  throw new Error(`NEXT_PUBLIC_BRAND must be "tts" or "ikms", got "${id}".`);
}

/** The site this build serves. */
export const brand: Brand = brands[id];

export type { Brand, BrandId };
