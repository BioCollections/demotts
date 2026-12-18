import { weekday } from '../common/dates';
import type {
  DayAvailability,
  ShippingMethod,
} from '../facilities/availability';
import type { Facility } from '../facilities/facility';
import type {
  CatalogueItem,
  Currency,
  ItemId,
  RegionCatalogue,
} from './catalogue';
import type {
  AutomaticDiscount,
  Coupon,
  MembershipStatus,
  OrderProfile,
  ProducerCode,
} from './sources';

/*
 * The one place an order is priced. The classic pages price in the browser
 * and the server charges whatever total is posted; here the browser only
 * shows what this function returns, and the order is priced again with the
 * same function when it is placed.
 *
 * Order of operations:
 *   1. List price: each test at this customer's price, plus shipping.
 *   2. A producer code pays for its own tests and shipping. Nothing else applies.
 *   3. Otherwise a membership pays for what it covers. No coupon on top.
 *   4. Otherwise one discount: the automatic promotion or the coupon,
 *      whichever is larger.
 */

export type ProblemField =
  | 'facility'
  | 'date'
  | 'items'
  | 'shipping'
  | 'coupon'
  | 'producerCode'
  | 'payment';

/** Something the customer has to change before the order can be placed. */
export interface Problem {
  field: ProblemField;
  code: string;
  message: string;
}

export interface QuoteLine {
  kind: 'item' | 'adjustment' | 'shipping' | 'discount';
  /** Item id, shipping method, or the discount's kind. */
  id: string;
  label: string;
  amountCents: number;
  note?: string;
}

export interface ShippingOption {
  method: ShippingMethod;
  label: string;
  priceCents: number;
  note?: string;
}

/** How the order is settled. Classic ct.servicefop: 2 card, 6 code, 12 membership. */
export type Settlement = 'card' | 'producer-code' | 'membership' | 'none';

export interface Quote {
  currency: Currency;
  /** The tests on the order. A producer code sets these. */
  itemIds: ItemId[];
  /** The shipping method priced, when samples ship. */
  shippingMethod: ShippingMethod | null;
  shippingOptions: ShippingOption[];
  lines: QuoteLine[];
  /** Tests and shipping before discounts. */
  listCents: number;
  discountCents: number;
  totalCents: number;
  settlement: Settlement;
  applied: {
    coupon?: { code: string; amountCents: number };
    producerCode?: { last4: string };
    membership?: { planName: string; periodId: number; amountCents: number };
    automatic?: { id: string; label: string; amountCents: number };
  };
  /** Things worth telling the customer that do not block the order. */
  notices: string[];
  problems: Problem[];
  /** Fee the facility itself charges at the visit. Not part of the total. */
  drawFeeCents: number;
}

export interface PricingInput {
  siteName: string;
  catalogue: RegionCatalogue;
  facility: Facility;
  /** The chosen visit day; null until a date is chosen. */
  day: DayAvailability | null;
  profile: OrderProfile;
  itemIds: ItemId[];
  shippingMethod?: ShippingMethod;
  /** Already checked against the person: exists, in date, not used up. */
  coupon?: Coupon;
  /** Already checked: exists, unused, redeemable. */
  producerCode?: ProducerCode;
  /** Null when the catalogue has no membership or the status is unknown. */
  membership: MembershipStatus | null;
  discounts: AutomaticDiscount[];
}

/** One whole currency unit. Discounts are whole units, as on the classic sites. */
const UNIT = 100;
/** Classic coupon rounding: Math.round(percent x eligible / 100) in whole dollars. */
const percentRounded = (percent: number, cents: number) =>
  Math.round((percent * cents) / 100 / UNIT) * UNIT;
/** The classic total is floored to whole dollars, so an automatic discount rounds up. */
const percentRoundedUp = (percent: number, cents: number) =>
  Math.ceil((percent * cents) / 100 / UNIT - 1e-9) * UNIT;

const SHIPPING_LABELS: Record<ShippingMethod, string> = {
  'next-business-day': 'Next Business Day',
  'saturday-delivery': 'Saturday Delivery',
};

const MEMBERSHIP_REASONS: Record<string, string> = {
  past_due:
    'Your membership payment is past due, so it does not cover this order.',
  period_not_paid:
    'Your current membership period has not been paid, so it does not cover this order.',
  no_current_period:
    'Your membership has no active period, so it does not cover this order.',
  unresolved_ct:
    'Your previous membership order is still open, so your membership does not cover a new one yet.',
  ct_cap_reached:
    'You have used every order your membership includes for this period.',
  // A payment held for review by the processor (classic request.asp 238, 1875).
  payment_pending:
    'Your membership payment is under review, so regular pricing applies to this order.',
  pending_payment:
    'Your membership payment is under review, so regular pricing applies to this order.',
};

const REVIEW_REASONS = ['payment_pending', 'pending_payment'];

interface PricedItem {
  item: CatalogueItem;
  label: string;
  /** What a membership pays for. */
  standardCents: number;
  /** Extra testing required by earlier results. */
  extras: { label: string; cents: number; note: string; merged: boolean }[];
  note?: string;
}

const hasFlag = (profile: OrderProfile, flag: string) =>
  (flag === 'hcv-reactive' && profile.hcvReactive) ||
  (flag === 'hbsag-reactive' && profile.hbsagReactive);

function priceItem(
  item: CatalogueItem,
  facility: Facility,
  profile: OrderProfile,
): PricedItem {
  const priced: PricedItem = {
    item,
    label: item.name,
    standardCents: facility.prices?.[item.id] ?? item.priceCents,
    extras: [],
  };
  for (const adjustment of item.adjustments ?? []) {
    if (!hasFlag(profile, adjustment.when)) continue;
    if (adjustment.rename) {
      priced.label = adjustment.rename;
      priced.note = adjustment.note;
    }
    priced.extras.push({
      label: adjustment.label ?? adjustment.rename ?? item.name,
      cents: adjustment.extraCents,
      note: adjustment.note,
      merged: !!adjustment.rename,
    });
  }
  return priced;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const extraCents = (priced: PricedItem) =>
  sum(priced.extras.map((extra) => extra.cents));
const fullCents = (priced: PricedItem) =>
  priced.standardCents + extraCents(priced);

export function price(input: PricingInput): Quote {
  const { catalogue, facility, profile, day } = input;
  const problems: Problem[] = [];
  const notices: string[] = [];
  const catalogueItem = new Map(catalogue.items.map((item) => [item.id, item]));

  // A producer code only counts when it can be used on this order at all.
  let code = input.producerCode ?? null;
  if (code) {
    const refuse = (codeName: string, message: string) => {
      problems.push({ field: 'producerCode', code: codeName, message });
      code = null;
    };
    const needsSwabs = code.itemIds.some(
      (id) => catalogueItem.get(id)?.requiresSwabs,
    );
    if (!catalogue.producerCodes) {
      refuse('CODE_NOT_ACCEPTED', 'Producer codes cannot be used here.');
    } else if (!['US', 'PR'].includes(facility.country)) {
      refuse('CODE_US_ONLY', "Producer Code can't be used outside US.");
    } else if (needsSwabs && !facility.collectsSwabs) {
      refuse(
        'CODE_NEEDS_SWABS',
        'This site does not collect swabs. Producer code cannot be used.',
      );
    } else if (profile.hbsagReactive || profile.hcvReactive) {
      // Classic promocode.asp: these orders need extra tests a code does not pay for.
      refuse(
        'CODE_NOT_FOR_ACCOUNT',
        `This code cannot be applied to your account. Please contact ${input.siteName}.`,
      );
    } else if (code.itemIds.some((id) => !catalogueItem.has(id))) {
      refuse('CODE_NOT_ACCEPTED', 'This code cannot be used on the website.');
    }
  }

  const itemIds = [...new Set(code ? code.itemIds : input.itemIds)];
  const priced: PricedItem[] = [];
  for (const id of itemIds) {
    const item = catalogueItem.get(id);
    if (!item) {
      problems.push({
        field: 'items',
        code: 'UNKNOWN_ITEM',
        message: 'One of the selected tests is no longer offered.',
      });
      continue;
    }
    if (item.requiresSwabs && !facility.collectsSwabs) {
      problems.push({
        field: 'items',
        code: 'SWABS_NOT_COLLECTED',
        message: `${item.name} is not collected at this facility.`,
      });
    }
    priced.push(priceItem(item, facility, profile));
  }
  for (const [index, a] of priced.entries()) {
    for (const b of priced.slice(index + 1)) {
      if (
        a.item.conflicts?.includes(b.item.id) ||
        b.item.conflicts?.includes(a.item.id)
      ) {
        problems.push({
          field: 'items',
          code: 'ITEMS_CONFLICT',
          message: `${a.item.name} and ${b.item.name} cannot be ordered together.`,
        });
      }
    }
  }
  if (priced.length === 0) {
    problems.push({
      field: 'items',
      code: 'NO_ITEMS',
      message: 'Choose at least one test.',
    });
  }

  // Shipping: samples from a facility that is not ours travel to the lab.
  const friday = !!day && weekday(day.date) === 5;
  const shippingOptions: ShippingOption[] = (day?.open ? day.shipping : []).map(
    (method) => ({
      method,
      label: SHIPPING_LABELS[method],
      priceCents:
        method === 'saturday-delivery'
          ? (facility.shipping?.saturdayDeliveryCents ?? 0)
          : (facility.shipping?.nextBusinessDayCents ?? 0),
      ...(friday
        ? {
            note:
              method === 'saturday-delivery'
                ? 'Samples collected on Friday are received and tested on Saturday.'
                : 'Samples collected on Friday are received and tested on Monday.',
          }
        : {}),
    }),
  );
  if (!day) {
    problems.push({
      field: 'date',
      code: 'NO_DATE',
      message: 'Choose a date of visit.',
    });
  } else if (!day.open) {
    problems.push({
      field: 'date',
      code: 'DATE_CLOSED',
      message: `${day.reason ?? 'This facility is closed that day'}. Choose another date.`,
    });
  }
  // A code pays for next-business-day shipping only. Otherwise the customer's
  // choice, or the cheapest option when they have not chosen.
  const shipping =
    (code
      ? shippingOptions.find((option) => option.method === 'next-business-day')
      : shippingOptions.find(
          (option) => option.method === input.shippingMethod,
        )) ??
    [...shippingOptions].sort((a, b) => a.priceCents - b.priceCents)[0] ??
    null;
  if (
    input.shippingMethod &&
    shippingOptions.length > 0 &&
    !code &&
    shipping?.method !== input.shippingMethod
  ) {
    problems.push({
      field: 'shipping',
      code: 'SHIPPING_NOT_OFFERED',
      message: `${SHIPPING_LABELS[input.shippingMethod]} is not offered for this date.`,
    });
  }

  const lines: QuoteLine[] = [];
  for (const entry of priced) {
    const merged = entry.extras.filter((extra) => extra.merged);
    lines.push({
      kind: 'item',
      id: entry.item.id,
      label: entry.label,
      amountCents:
        entry.standardCents + sum(merged.map((extra) => extra.cents)),
      ...(entry.note ? { note: entry.note } : {}),
    });
    for (const extra of entry.extras.filter((each) => !each.merged)) {
      lines.push({
        kind: 'adjustment',
        id: entry.item.id,
        label: extra.label,
        amountCents: extra.cents,
        note: extra.note,
      });
    }
  }
  if (shipping) {
    lines.push({
      kind: 'shipping',
      id: shipping.method,
      label: `Shipping to the lab: ${shipping.label}`,
      amountCents: shipping.priceCents,
    });
  }

  const testsCents = sum(priced.map(fullCents));
  const shippingCents = shipping?.priceCents ?? 0;
  const listCents = testsCents + shippingCents;
  const applied: Quote['applied'] = {};
  let settlement: Settlement = 'card';
  let discountCents = 0;
  const discount = (id: string, label: string, cents: number) => {
    discountCents += cents;
    lines.push({ kind: 'discount', id, label, amountCents: -cents });
  };

  const membership = catalogue.membership ? input.membership : null;
  if (code) {
    const last4 = code.code.slice(-4);
    settlement = 'producer-code';
    applied.producerCode = { last4 };
    discount('producer-code', `Producer code ending ${last4}`, listCents);
    if (input.coupon) {
      problems.push({
        field: 'coupon',
        code: 'COUPON_NOT_COMBINABLE',
        message: 'A coupon cannot be combined with a producer code.',
      });
    }
  } else if (membership?.covered && membership.period) {
    // The membership pays the standard price of each test. The member pays
    // for retests and for extra testing their earlier results require.
    const covered = sum(
      priced.map((entry) =>
        profile.retestItems.includes(entry.item.id) ? 0 : entry.standardCents,
      ),
    );
    const amount = covered + (membership.shippingIncluded ? shippingCents : 0);
    const planName = membership.planName ?? 'Membership';
    if (amount > 0) {
      settlement = 'membership';
      applied.membership = {
        planName,
        periodId: membership.period.id,
        amountCents: amount,
      };
      discount('membership', `${planName} membership`, amount);
    }
    for (const entry of priced) {
      if (profile.retestItems.includes(entry.item.id)) {
        notices.push(
          `${entry.label} is a retest after a recent result, which your membership does not cover.`,
        );
      }
    }
    if (shipping && shippingCents > 0 && !membership.shippingIncluded) {
      notices.push('Your membership plan does not include shipping.');
    }
    if (
      day &&
      (day.date < membership.period.start || day.date >= membership.period.end)
    ) {
      notices.push(
        'Your date of visit is outside your current membership period.',
      );
    }
    if (input.coupon) {
      problems.push({
        field: 'coupon',
        code: 'COUPON_NOT_COMBINABLE',
        message: 'A coupon cannot be combined with a membership.',
      });
    }
  } else {
    if (membership?.hasMembership) {
      // A payment under review explains the rest, so it is said first
      // (classic request.asp 264: "pending" before every other case).
      const reason =
        membership.reasons.find((r) => REVIEW_REASONS.includes(r)) ??
        membership.reasons.find((r) => MEMBERSHIP_REASONS[r]);
      notices.push(
        reason
          ? MEMBERSHIP_REASONS[reason]
          : 'Your membership does not cover this order right now.',
      );
    }

    // Automatic promotion: percent off the tests at standard price.
    const standardCents = sum(priced.map((entry) => entry.standardCents));
    const selected = priced.map((entry) => entry.item.id).sort();
    const automatic = input.discounts
      .filter(
        (rule) =>
          (!rule.requiresClearId || profile.clearId) &&
          (!rule.itemsExactly ||
            [...rule.itemsExactly].sort().join() === selected.join()),
      )
      .map((rule) => ({
        rule,
        cents: percentRoundedUp(rule.percent, standardCents),
      }))
      .sort((a, b) => b.cents - a.cents)[0];

    let couponCents = 0;
    const coupon = input.coupon;
    if (coupon) {
      const scopeMet =
        !coupon.itemsNeedOneOf ||
        priced.some((entry) => coupon.itemsNeedOneOf?.includes(entry.item.id));
      const eligibleTests =
        coupon.appliesTo === 'shipping' || !scopeMet
          ? 0
          : sum(
              priced
                .filter(
                  (entry) =>
                    !coupon.items || coupon.items.includes(entry.item.id),
                )
                .map(fullCents),
            );
      const eligible =
        eligibleTests + (coupon.appliesTo === 'tests' ? 0 : shippingCents);
      if (coupon.ownedFacilitiesOnly && !facility.owned) {
        problems.push({
          field: 'coupon',
          code: 'COUPON_OWNED_FACILITIES_ONLY',
          message: `This coupon can only be used at ${input.siteName} locations.`,
        });
      } else if (priced.length > 0 && eligible === 0) {
        problems.push({
          field: 'coupon',
          code: 'COUPON_NOT_APPLICABLE',
          message:
            coupon.appliesTo === 'shipping'
              ? 'This coupon is for shipping, and this order has none.'
              : 'Coupon not applicable for selected test(s).',
        });
      } else {
        couponCents =
          coupon.fixedCents !== undefined
            ? Math.min(coupon.fixedCents, eligible)
            : percentRounded(coupon.percent ?? 0, eligible);
      }
    }

    if (automatic && automatic.cents > 0 && automatic.cents >= couponCents) {
      applied.automatic = {
        id: automatic.rule.id,
        label: automatic.rule.label,
        amountCents: automatic.cents,
      };
      discount('automatic', automatic.rule.label, automatic.cents);
      if (coupon && couponCents > 0) {
        problems.push({
          field: 'coupon',
          code: 'COUPON_NOT_COMBINABLE',
          message: `This order already has a larger discount (${automatic.rule.label}). Keep your coupon for another order.`,
        });
      }
    } else if (coupon && couponCents > 0) {
      applied.coupon = { code: coupon.code, amountCents: couponCents };
      discount('coupon', `Coupon ${coupon.code}`, couponCents);
    }
  }

  const totalCents = Math.max(0, listCents - discountCents);
  if (totalCents === 0 && settlement === 'card') settlement = 'none';
  if (
    catalogue.minimumChargeCents &&
    totalCents > 0 &&
    totalCents < catalogue.minimumChargeCents
  ) {
    problems.push({
      field: 'payment',
      code: 'BELOW_MINIMUM',
      message: 'The total is below the smallest amount that can be charged.',
    });
  }

  return {
    currency: catalogue.currency,
    itemIds: priced.map((entry) => entry.item.id),
    shippingMethod: shipping?.method ?? null,
    shippingOptions,
    lines,
    listCents,
    discountCents: Math.min(discountCents, listCents),
    totalCents,
    settlement,
    applied,
    notices,
    problems,
    drawFeeCents: facility.drawFeeCents,
  };
}
