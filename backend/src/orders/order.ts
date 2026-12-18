import type { IsoDate } from '../common/dates';
import type { ShippingMethod } from '../facilities/availability';
import type { SiteId } from '../site/sites';
import type { Currency, ItemId } from './catalogue';
import type { PaymentMethod } from './payment';
import type { QuoteLine, Settlement } from './pricing';

/**
 * A placed order (classic table ct, with ctadd for the price lines).
 * `held` is classic status 4: the payment is under review, and nothing is
 * sent to the facility until it clears.
 */
export interface Order {
  id: number;
  site: SiteId;
  accountId: number;
  placedAt: string;
  status: 'confirmed' | 'held';
  facility: {
    id: number;
    name: string;
    addressLines: string[];
    city: string;
    state: string;
    postalCode: string;
    country: string;
    phone: string;
    hours?: string;
    drawFeeCents: number;
    appointment?: { note: string; url?: string };
  };
  visitDate: IsoDate;
  itemIds: ItemId[];
  shippingMethod: ShippingMethod | null;
  currency: Currency;
  /** The priced lines as the customer saw them (classic ctadd rows). */
  lines: QuoteLine[];
  listCents: number;
  totalCents: number;
  settlement: Settlement;
  payment?: {
    transactionId: string;
    method?: PaymentMethod;
    cardBrand?: string;
    cardLast4?: string;
    /** Our invoice number on the provider's side. */
    reference?: string;
    /** The name on the card or wallet (classic ct.authfname, ct.authlname). */
    payerFirstName?: string;
    payerLastName?: string;
  };
  couponCode?: string;
  /** The whole code; only its last four digits are shown again. */
  producerCode?: string;
  /** What the producer paid for the code (classic ct.serviceamount on a code order). */
  producerCodeValueCents?: number;
  /** The ambassador's referral code credited with this order (classic ct.ikmsrefperc). */
  referralCode?: string;
  membershipPeriodId?: number;
  automaticDiscountId?: string;
  /** When the customer accepted the consent for testing (classic ctacceptlog). */
  consentAt: string;
  reminderDays: number;
  agentId: number | null;
  /** Chosen by the browser, so a repeated submit returns the same order. */
  idempotencyKey: string;
}

export type NewOrder = Omit<Order, 'id'>;

export abstract class OrderStore {
  abstract create(order: NewOrder): Promise<Order>;
  abstract findByKey(
    site: SiteId,
    accountId: number,
    idempotencyKey: string,
  ): Promise<Order | null>;
  abstract get(
    site: SiteId,
    accountId: number,
    id: number,
  ): Promise<Order | null>;
  /** Newest first. */
  abstract list(site: SiteId, accountId: number): Promise<Order[]>;
}
