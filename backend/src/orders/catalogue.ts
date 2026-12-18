import type { Region } from '../facilities/facility';
import type { SiteId } from '../site/sites';

export type ItemId = string;
export type Currency = 'USD' | 'EUR';

/** A result on file that changes what the lab has to run. */
export type MedicalFlag = 'hcv-reactive' | 'hbsag-reactive';

/**
 * Extra testing the lab must add for a customer because of an earlier result.
 * The customer cannot opt out of it, and a membership does not pay for it.
 */
export interface MedicalAdjustment {
  when: MedicalFlag;
  extraCents: number;
  /** Shown to the customer to explain the price. */
  note: string;
  /** Replaces the item's name (a modified panel). Without it, the extra is its own line. */
  rename?: string;
  /** Line label when there is no rename. */
  label?: string;
}

export interface CatalogueItem {
  id: ItemId;
  name: string;
  /** One line under the name. */
  description?: string;
  kind: 'panel' | 'test';
  /** Standard price in minor units. A facility can override it. */
  priceCents: number;
  /** Needs a facility that collects throat and rectal swabs. */
  requiresSwabs?: boolean;
  /** Items that cannot be on the same order. Listed on both sides. */
  conflicts?: ItemId[];
  adjustments?: MedicalAdjustment[];
}

/** A ready-made selection offered as one choice. Priced as the sum of its items. */
export interface Bundle {
  id: string;
  name: string;
  description: string;
  itemIds: ItemId[];
}

/** What one site sells in one region, and how it may be paid for. */
export interface RegionCatalogue {
  site: SiteId;
  region: Region;
  currency: Currency;
  items: CatalogueItem[];
  bundles: Bundle[];
  /** Producer credit codes can be redeemed. */
  producerCodes: boolean;
  /** The order records the referral code of the customer's ambassador (classic IKMS). */
  referralCodes: boolean;
  /** Memberships can pay for orders. */
  membership: boolean;
  /** Coupons need an active Clear ID (classic passkitstatus 1 or 3). */
  couponsRequireClearId: boolean;
  /** The payment provider refuses smaller charges. A total of zero is fine. */
  minimumChargeCents?: number;
}

/**
 * The classic sites have no price table: prices are literals in request.asp,
 * datevisit.asp and their European copies. StaticCatalogue (catalogues.ts)
 * holds those same prices. Swap this for a database source if prices move
 * into tables.
 */
export abstract class CatalogueSource {
  abstract get(site: SiteId, region: Region): RegionCatalogue | null;
}
