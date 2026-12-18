import type { IsoDate } from '../common/dates';
import type { Region } from '../facilities/facility';
import type { SiteId } from '../site/sites';
import type { ItemId } from './catalogue';

/* Everything an order needs to know that lives in the database or in V2. */

/** What ordering needs to know about the signed-in person (classic dp, vmhq2r, vct). */
export interface OrderProfile {
  accountId: number;
  /** The account was activated with its code (classic dp.accactivated 1 or 2). */
  activated: boolean;
  /** An unexpired Medical History Questionnaire is on file (classic vmhq2r). */
  mhqValid: boolean;
  /** A government ID that has not expired is on file (classic dp.id1expdate). */
  governmentIdValid: boolean;
  hbsagReactive: boolean;
  hcvReactive: boolean;
  /** Active Clear ID (classic passkitstatus 1 or 3). */
  clearId: boolean;
  /** Has an order that was not deleted or refunded. */
  hasOrderedBefore: boolean;
  /**
   * Items a membership will not pay for right now: retests within 8 days of
   * a positive result (classic request.asp 328-362).
   */
  retestItems: ItemId[];
  /** Days before results expire to send a reminder (classic dp.ttsreminder). */
  reminderDays: number;
  /** Agent allowed to see results (classic dp.ttsagent). */
  agentId: number | null;
  lastFacilityId: number | null;
  /**
   * The referral code of the ambassador who referred this person, when the
   * ambassador can still be credited (classic dp.ttsambassador, referralcode.asp).
   */
  referralCode: string | null;
}

export interface Agent {
  id: number;
  name: string;
}

export abstract class OrderProfiles {
  abstract get(site: SiteId, accountId: number): Promise<OrderProfile | null>;
  /** Drops anything remembered about this person: it has just changed. */
  abstract forget(accountId: number): void;
  /** Agencies a customer can share results with (classic vctaccept, type 1). */
  abstract agents(site: SiteId): Promise<Agent[]>;
  abstract savePreferences(
    site: SiteId,
    accountId: number,
    preferences: {
      reminderDays: number;
      agentId: number | null;
      lastFacilityId: number;
    },
  ): Promise<void>;
}

/** A discount code (classic ttscoupon). */
export interface Coupon {
  code: string;
  /** One of percent or fixedCents. */
  percent?: number;
  fixedCents?: number;
  appliesTo: 'tests' | 'shipping' | 'both';
  /** Items it discounts; null for all (classic service_scope). */
  items: ItemId[] | null;
  /** The discount on items only counts when one of these is ordered (classic scope 5). */
  itemsNeedOneOf?: ItemId[];
  startsOn?: IsoDate;
  expiresOn?: IsoDate;
  region: Region;
  /** Limited to one site; null for both (classic site). */
  site: SiteId | null;
  /** Can be used on the website (classic onlineuse). */
  onlineUse: boolean;
  /** Only at company-owned facilities (classic alladf = 0). */
  ownedFacilitiesOnly: boolean;
  /** Only for this person (classic iddp). */
  accountId: number | null;
  newCustomersOnly: boolean;
  maxRedemptions: number | null;
  redemptions: number;
  /** Classic type: 0 and 2 once per person, 1 once in total, 3 unlimited for its person. */
  usage: 'once-per-person' | 'once' | 'unlimited';
}

export abstract class CouponBook {
  abstract find(code: string): Promise<Coupon | null>;
  abstract usedBy(code: string, accountId: number): Promise<boolean>;
  abstract redeem(
    code: string,
    accountId: number,
    orderId: number,
  ): Promise<void>;
}

/**
 * A prepaid, single-use code a producer buys and hands to a talent (classic
 * ttspc, "Producer Credit Code"). It pays for a fixed set of tests plus
 * next-business-day shipping, and nothing else can be added to the order.
 */
export interface ProducerCode {
  code: string;
  /** What the code pays for (classic paneltype). */
  itemIds: ItemId[];
  /** What the producer paid, recorded as the order's value. */
  valueCents: number;
  used: boolean;
  /** Not expired and allowed on the website. */
  redeemable: boolean;
}

export abstract class ProducerCodes {
  abstract find(code: string): Promise<ProducerCode | null>;
  /** Takes the code for an order being placed. False when someone else has it. */
  abstract claim(code: string): Promise<boolean>;
  /** Gives a claimed code back after a failed order. */
  abstract release(code: string): Promise<void>;
  /** Marks a claimed code as spent on an order. */
  abstract burn(code: string, orderId: number): Promise<void>;
}

/**
 * Membership as V2 reports it (GET membership/status/:iddp). V2 owns the
 * rules for who is covered: paid period, order cap, previous order resolved.
 */
export interface MembershipStatus {
  hasMembership: boolean;
  /** V2's eligibleForCtPurchase, ignoring a pending cancellation. */
  covered: boolean;
  /** V2's ineligibilityReasons, e.g. ct_cap_reached, unresolved_ct, past_due. */
  reasons: string[];
  /** The renewal payment failed and is being retried (V2's isInRetryPeriod). */
  inRetryPeriod?: boolean;
  planName?: string;
  shippingIncluded?: boolean;
  period?: {
    id: number;
    start: IsoDate;
    /** Exclusive. */
    end: IsoDate;
  };
  /**
   * Orders counted against the current period, and how many the plan allows
   * in one (V2's ctsUsed and ctsPerPeriod; null is unlimited).
   */
  orders?: { used: number; limit: number | null };
  /**
   * The member canceled: benefits last until this date, which is the end of
   * the paid period (V2's membership.endDate while pending_cancel).
   */
  endsOn?: IsoDate;
}

export abstract class Memberships {
  /** Throws when the membership service cannot be reached. */
  abstract status(accountId: number): Promise<MembershipStatus>;
  /** Counts an order against a membership period (classic membership_period_cts). */
  abstract recordOrder(periodId: number, orderId: number): Promise<void>;
}

/**
 * A discount applied without a code, for a promotion window. The classic
 * sites hard-code one at a time in request.asp (the 10% event promotion for
 * Clear ID holders ordering panel, swabs and MGEN together).
 */
export interface AutomaticDiscount {
  id: string;
  /** Shown on the order and the receipt. */
  label: string;
  site: SiteId | null;
  region: Region;
  /** Order dates it runs, both inclusive. */
  from: IsoDate;
  to: IsoDate;
  /** Percent off the tests at their standard price. Shipping is never discounted. */
  percent: number;
  requiresClearId: boolean;
  /** The order must be exactly these items. */
  itemsExactly?: ItemId[];
}

export abstract class DiscountRules {
  abstract active(
    site: SiteId,
    region: Region,
    on: IsoDate,
  ): Promise<AutomaticDiscount[]>;
}
