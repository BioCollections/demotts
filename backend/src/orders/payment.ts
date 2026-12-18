import { Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import type { SiteId } from '../site/sites';
import type { Currency } from './catalogue';

export const PAYMENT_METHODS = ['card', 'apple-pay', 'google-pay'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface ChargeRequest {
  site: SiteId;
  amountCents: number;
  currency: Currency;
  method: PaymentMethod;
  /**
   * What the browser got from the payment provider's own card fields or from
   * the wallet sheet: a one-time card token, or the wallet's encrypted payment
   * token as JSON text. Card numbers never reach this server; the classic
   * sites post them to requestproc.asp.
   */
  token: string;
  /**
   * Our invoice number for the charge, as staff see it on the provider's
   * transaction list. At most 20 characters.
   */
  reference: string;
  description: string;
  customer: { id: number; email: string };
  billing: BillingDetails;
  /** The customer's address on the internet, for the provider's fraud filters. */
  ip?: string;
}

/** Who is paying. The card's own details are never part of this. */
export interface BillingDetails {
  firstName: string;
  lastName: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  /** Two-letter country code. */
  country?: string;
  phone?: string;
}

export type ChargeResult =
  | {
      /** `held`: the provider took the payment but is reviewing it. */
      status: 'approved' | 'held';
      transactionId: string;
      cardBrand?: string;
      cardLast4?: string;
      /** What the provider said about a held payment, for the audit rows. */
      note?: string;
    }
  | { status: 'declined'; message: string };

/**
 * Where a card kept for later charges lives at the provider (Authorize.net:
 * the customer profile and its payment profile). With these two ids and the
 * merchant's keys the card can be charged, so they stay on the server: never
 * in a response, never in a log.
 */
export interface StoredCardRef {
  customerProfileId: string;
  paymentProfileId: string;
}

export interface SaveCardRequest {
  site: SiteId;
  /** The one-time card token from the provider's own fields in the browser. */
  token: string;
  customer: { id: number; email: string };
  billing: BillingDetails;
  /** The customer's profile at the provider, when they stored a card before. */
  customerProfileId?: string;
}

export type SaveCardResult =
  | (StoredCardRef & {
      status: 'saved';
      /** As the provider names it: Visa, MasterCard, AmericanExpress, Discover. */
      brand: string | null;
      last4: string | null;
    })
  | { status: 'refused'; message: string };

export interface StoredChargeRequest {
  site: SiteId;
  amountCents: number;
  /** Our invoice number, at most 20 characters. */
  reference: string;
  /** The provider's reference id, as the classic pages write it. */
  refId: string;
  description: string;
  card: StoredCardRef;
  ip?: string;
}

/**
 * The provider did not answer, so nobody knows whether the card was charged.
 * The customer must not be told "you have not been charged".
 */
export class PaymentUnconfirmedError extends Error {}

/**
 * What the order page needs to show the pay step. Everything here is sent to
 * the browser, so nothing in it is secret.
 */
export interface BrowserPayment {
  provider: string;
  available: boolean;
  /** Card fields tokenized in the browser by Authorize.net's Accept.js. */
  card?: {
    environment: 'sandbox' | 'production';
    apiLoginId: string;
    clientKey: string;
  };
  applePay?: {
    merchantName: string;
    countryCode: string;
    networks: string[];
  };
  googlePay?: {
    environment: 'TEST' | 'PRODUCTION';
    /** The payment provider's own id for the merchant, which Google passes on. */
    gatewayMerchantId: string;
    /** Google's id for the merchant. Not needed in Google's test environment. */
    merchantId?: string;
    merchantName: string;
    networks: string[];
  };
}

/**
 * Takes card and wallet payments. Drivers: Authorize.net for the US (the
 * classic provider; authorize-net.ts). Planned: SimplePay for Europe, which
 * redirects to a hosted page and so will also need a return route.
 */
export abstract class PaymentGateway {
  abstract readonly provider: string;
  abstract readonly available: boolean;
  /** Tells the browser which ways to pay to offer on a site. */
  abstract browser(site: SiteId, currency: Currency): BrowserPayment;
  abstract charge(request: ChargeRequest): Promise<ChargeResult>;
  /** Reverses a charge whose order could not be saved. */
  abstract void(site: SiteId, transactionId: string): Promise<void>;
  /**
   * Keeps a card at the provider for later charges (memberships). Nothing is
   * charged. Throws when the provider cannot be reached.
   */
  saveCard(request: SaveCardRequest): Promise<SaveCardResult> {
    void request;
    return Promise.reject(new Error('This payment provider keeps no cards'));
  }
  /**
   * Charges a card kept with saveCard(). Throws PaymentUnconfirmedError when
   * the provider did not answer, like charge().
   */
  chargeStored(request: StoredChargeRequest): Promise<ChargeResult> {
    void request;
    return Promise.reject(new Error('This payment provider keeps no cards'));
  }
  /**
   * Apple Pay asks the merchant's server to prove who it is before the sheet
   * opens. Returns Apple's session object for the browser, as is.
   */
  applePaySession(site: SiteId, validationUrl: string): Promise<unknown> {
    void site;
    void validationUrl;
    return Promise.reject(new Error('Apple Pay is not set up'));
  }
}

/** Tokens the fake gateway understands. The order page offers them as buttons. */
export const FAKE_TOKENS = {
  approve: 'fake-approve',
  decline: 'fake-decline',
  hold: 'fake-hold',
} as const;

/**
 * Cards the fake gateway keeps. The token says how the card behaves when it
 * is charged later; `refused` is a card the provider would not keep.
 */
export const FAKE_CARDS = {
  approves: 'fake-card-approves',
  held: 'fake-card-held',
  declines: 'fake-card-declines',
  refused: 'fake-card-refused',
} as const;

/** The stored-card id the fake gateway gives a kept card: its behaviour, then a number. */
export const fakeStoredCard = (
  accountId: number,
  behaviour: 'approves' | 'held' | 'declines',
  number: number,
): StoredCardRef => ({
  customerProfileId: `FAKE-CUSTOMER-${accountId}`,
  paymentProfileId: `FAKE-CARD-${behaviour}-${number}`,
});

/**
 * PAYMENT_PROVIDER=fake: no money moves. Approves, declines or holds
 * according to the token. Never used in production; OrdersModule refuses to.
 */
export class FakePaymentGateway extends PaymentGateway {
  readonly provider = 'fake';
  readonly available = true;
  private readonly logger = new Logger('FakePayment');
  readonly voided: string[] = [];

  browser(): BrowserPayment {
    return { provider: this.provider, available: true };
  }

  charge(request: ChargeRequest): Promise<ChargeResult> {
    if (request.token === FAKE_TOKENS.decline) {
      return Promise.resolve({
        status: 'declined',
        message: 'The card was declined.',
      });
    }
    if (
      request.token !== FAKE_TOKENS.approve &&
      request.token !== FAKE_TOKENS.hold
    ) {
      return Promise.resolve({
        status: 'declined',
        message: 'The payment details were not accepted.',
      });
    }
    const transactionId = `FAKE-${randomBytes(6).toString('hex').toUpperCase()}`;
    this.logger.log(
      `[no money moved] ${request.reference} ${request.currency} ${(request.amountCents / 100).toFixed(2)} -> ${transactionId}`,
    );
    return Promise.resolve({
      status: request.token === FAKE_TOKENS.hold ? 'held' : 'approved',
      transactionId,
      cardBrand: 'Test card',
      cardLast4: '0000',
    });
  }

  void(_site: SiteId, transactionId: string): Promise<void> {
    this.voided.push(transactionId);
    this.logger.log(`[no money moved] voided ${transactionId}`);
    return Promise.resolve();
  }

  private kept = 0;

  saveCard(request: SaveCardRequest): Promise<SaveCardResult> {
    const behaviour = (['approves', 'held', 'declines'] as const).find(
      (each) => FAKE_CARDS[each] === request.token,
    );
    if (!behaviour) {
      return Promise.resolve({
        status: 'refused',
        message: 'The card could not be validated.',
      });
    }
    this.kept += 1;
    const number = 4240 + this.kept;
    this.logger.log(
      `[no card kept] account ${request.customer.id}: a test card that ${behaviour}`,
    );
    return Promise.resolve({
      status: 'saved',
      ...fakeStoredCard(request.customer.id, behaviour, number),
      brand: 'Visa',
      last4: String(number).padStart(4, '0').slice(-4),
    });
  }

  chargeStored(request: StoredChargeRequest): Promise<ChargeResult> {
    const id = request.card.paymentProfileId;
    if (id.startsWith('FAKE-CARD-declines-')) {
      return Promise.resolve({
        status: 'declined',
        message: 'The card was declined.',
      });
    }
    const held = id.startsWith('FAKE-CARD-held-');
    if (!held && !id.startsWith('FAKE-CARD-approves-')) {
      return Promise.resolve({
        status: 'declined',
        message: 'The payment details were not accepted.',
      });
    }
    const transactionId = `FAKE-${randomBytes(6).toString('hex').toUpperCase()}`;
    this.logger.log(
      `[no money moved] ${request.reference} USD ${(request.amountCents / 100).toFixed(2)} on a kept card -> ${transactionId}`,
    );
    return Promise.resolve({
      status: held ? 'held' : 'approved',
      transactionId,
      ...(held ? { note: 'Held for review (test).' } : {}),
    });
  }
}

/** PAYMENT_PROVIDER=none: orders that need a payment cannot be placed. */
export class NoPaymentGateway extends PaymentGateway {
  readonly provider = 'none';
  readonly available = false;

  browser(): BrowserPayment {
    return { provider: this.provider, available: false };
  }

  charge(): Promise<ChargeResult> {
    return Promise.reject(new Error('No payment provider is configured'));
  }

  void(): Promise<void> {
    return Promise.resolve();
  }
}
