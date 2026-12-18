/*
 * Paying online. The payment provider's own scripts run in the browser and
 * hand back a one-time token; that token, never a card number, is what
 * /api/order receives. Keep in step with backend/src/orders/payment.ts.
 */

import type { Currency } from "./order-types";

export type PaymentMethod = "card" | "apple-pay" | "google-pay";

export type BrowserPayment = {
  provider: string;
  available: boolean;
  card?: { environment: "sandbox" | "production"; apiLoginId: string; clientKey: string };
  applePay?: { merchantName: string; countryCode: string; networks: string[] };
  googlePay?: {
    environment: "TEST" | "PRODUCTION";
    gatewayMerchantId: string;
    merchantId?: string;
    merchantName: string;
    networks: string[];
  };
};

/** Who is paying. Sent with the order; holds no card details. */
export type Billing = {
  firstName: string;
  lastName: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
  phone?: string;
};

export type PaymentDetails = { method: PaymentMethod; token: string; billing?: Billing };

/** A problem the customer can fix, optionally tied to one card field. */
export class PaymentError extends Error {
  constructor(
    message: string,
    readonly field?: keyof CardEntry,
  ) {
    super(message);
  }
}

const scripts = new Map<string, Promise<void>>();

/** Adds a provider's script to the page once. */
export function loadScript(src: string): Promise<void> {
  let loading = scripts.get(src);
  if (!loading) {
    loading = new Promise<void>((resolve, reject) => {
      // A hot reload in development forgets this module, not the page's scripts.
      let script = [...document.scripts].find((each) => each.src === src);
      if (script?.dataset.loaded) return resolve();
      if (!script) {
        script = document.createElement("script");
        script.src = src;
        script.async = true;
        document.head.append(script);
      }
      const added = script;
      added.addEventListener("load", () => {
        added.dataset.loaded = "true";
        resolve();
      });
      added.addEventListener("error", () => {
        scripts.delete(src);
        added.remove();
        reject(new Error(`Could not load ${src}`));
      });
    });
    scripts.set(src, loading);
  }
  return loading;
}

/** "Ana María Pérez" is billed as Ana María / Pérez. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { firstName: words[0] ?? "", lastName: "" };
  return { firstName: words.slice(0, -1).join(" "), lastName: words[words.length - 1] };
}

/* ------------------------------------------------------------------ cards */

/** What the customer types. It stays in this page and goes only to Authorize.net. */
export type CardEntry = {
  name: string;
  number: string;
  expiry: string;
  code: string;
  address: string;
  zip: string;
  country: string;
};

export const EMPTY_CARD: CardEntry = {
  name: "",
  number: "",
  expiry: "",
  code: "",
  address: "",
  zip: "",
  country: "US",
};

/** The countries the classic sites take cards from. */
export const BILLING_COUNTRIES = [
  { code: "US", name: "United States" },
  { code: "CA", name: "Canada" },
  { code: "MX", name: "Mexico" },
  { code: "CO", name: "Colombia" },
];

const digits = (value: string) => value.replace(/\D/g, "");

function luhn(number: string): boolean {
  let sum = 0;
  for (let index = 0; index < number.length; index += 1) {
    let digit = Number(number[number.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/** "0827" or "08/27" or "08/2027" as month and four-digit year. */
function parseExpiry(expiry: string): { month: string; year: string } | null {
  const match = /^\s*(\d{1,2})\s*\/?\s*(\d{2}|\d{4})\s*$/.exec(expiry);
  if (!match) return null;
  const month = Number(match[1]);
  if (month < 1 || month > 12) return null;
  const year = match[2].length === 2 ? `20${match[2]}` : match[2];
  return { month: String(month).padStart(2, "0"), year };
}

export type CardErrors = Partial<Record<keyof CardEntry, string>>;

/** Checked before anything is sent, so a typo never costs a declined charge. */
export function cardErrors(card: CardEntry, today = new Date()): CardErrors {
  const errors: CardErrors = {};
  const { firstName, lastName } = splitName(card.name);
  if (!firstName || !lastName) errors.name = "Enter the first and last name on the card.";
  const number = digits(card.number);
  if (number.length < 13 || number.length > 16 || !luhn(number)) {
    errors.number = "Enter a valid card number.";
  }
  const expiry = parseExpiry(card.expiry);
  if (!expiry) {
    errors.expiry = "Enter the date as MM/YY.";
  } else if (
    Number(expiry.year) < today.getFullYear() ||
    (Number(expiry.year) === today.getFullYear() && Number(expiry.month) < today.getMonth() + 1)
  ) {
    errors.expiry = "This card has expired.";
  }
  if (!/^\d{3,4}$/.test(card.code.trim())) errors.code = "Enter the 3 or 4 digit code.";
  if (!card.address.trim()) errors.address = "Enter the card's billing address.";
  if (!card.zip.trim()) errors.zip = "Enter the billing ZIP or postal code.";
  return errors;
}

type AcceptResponse = {
  opaqueData?: { dataDescriptor: string; dataValue: string };
  messages: { resultCode: "Ok" | "Error"; message: { code: string; text: string }[] };
};

type AcceptJs = {
  dispatchData(
    data: {
      authData: { clientKey: string; apiLoginID: string };
      cardData: {
        cardNumber: string;
        month: string;
        year: string;
        cardCode: string;
        zip?: string;
        fullName?: string;
      };
    },
    handler: (response: AcceptResponse) => void,
  ): void;
};

const ACCEPT_JS = {
  sandbox: "https://jstest.authorize.net/v1/Accept.js",
  production: "https://js.authorize.net/v1/Accept.js",
};

/** Authorize.net's reasons for refusing card details, by field. */
const ACCEPT_ERRORS: Record<string, { field: keyof CardEntry; message: string }> = {
  E_WC_05: { field: "number", message: "Enter a valid card number." },
  E_WC_06: { field: "expiry", message: "Enter a valid expiration month." },
  E_WC_07: { field: "expiry", message: "Enter a valid expiration year." },
  E_WC_08: { field: "expiry", message: "This card has expired." },
  E_WC_15: { field: "code", message: "Enter the 3 or 4 digit code." },
  E_WC_16: { field: "zip", message: "Enter a valid ZIP or postal code." },
  E_WC_17: { field: "name", message: "Enter the name on the card." },
};

/**
 * Accept.js takes card details only on a page served over https. A visitor to
 * the real site never meets this; someone running the site locally on plain
 * http does, and should be told why rather than asked to try again.
 */
const ACCEPT_NEEDS_HTTPS = "E_WC_02";

const ACCEPT_READY_MS = 15_000;

/**
 * Gets the Authorize.net script ready ahead of the click on "Place order".
 * Accept.js is on the page before it can be used: it fetches a second script,
 * and says it is ready with a "handshake" event on the body. Asking for a
 * token before that fails (its error E_WC_03).
 */
export function prepareCard(config: NonNullable<BrowserPayment["card"]>): Promise<void> {
  // Kept on the window so a hot reload in development does not load it twice.
  const page = window as unknown as { acceptJsReady?: Promise<void> };
  page.acceptJsReady ??= new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      document.body.removeEventListener("handshake", onReady);
      clearTimeout(timer);
      if (!error) return resolve();
      page.acceptJsReady = undefined;
      reject(error);
    };
    const onReady = () => finish();
    document.body.addEventListener("handshake", onReady);
    const timer = setTimeout(
      () => finish(new Error("Accept.js did not become ready")),
      ACCEPT_READY_MS,
    );
    loadScript(ACCEPT_JS[config.environment]).catch(finish);
  });
  return page.acceptJsReady;
}

/**
 * Swaps the card details for a one-time token, in the browser, with
 * Authorize.net directly. The token is good for 15 minutes and one charge.
 */
export async function tokenizeCard(
  config: NonNullable<BrowserPayment["card"]>,
  card: CardEntry,
): Promise<PaymentDetails> {
  const expiry = parseExpiry(card.expiry);
  if (!expiry) throw new PaymentError("Enter the date as MM/YY.", "expiry");
  try {
    await prepareCard(config);
  } catch {
    throw new PaymentError(
      "We could not reach the card processor. Check your connection and try again. You have not been charged.",
    );
  }
  const accept = (window as unknown as { Accept?: AcceptJs }).Accept;
  if (!accept) {
    throw new PaymentError("The card processor did not load. Reload the page and try again.");
  }
  const response = await new Promise<AcceptResponse>((resolve) =>
    accept.dispatchData(
      {
        authData: { clientKey: config.clientKey, apiLoginID: config.apiLoginId },
        cardData: {
          cardNumber: digits(card.number),
          month: expiry.month,
          year: expiry.year,
          cardCode: card.code.trim(),
          zip: card.zip.trim().slice(0, 20),
          fullName: card.name.trim().slice(0, 64),
        },
      },
      resolve,
    ),
  );
  if (response.messages.resultCode !== "Ok" || !response.opaqueData) {
    const known = response.messages.message
      .map((each) => ACCEPT_ERRORS[each.code])
      .find(Boolean);
    if (known) throw new PaymentError(known.message, known.field);
    if (response.messages.message.some((each) => each.code === ACCEPT_NEEDS_HTTPS)) {
      throw new PaymentError(
        "The card processor only takes cards from a secure (https) page, and this page is not one. Nothing was sent and you have not been charged.",
      );
    }
    console.error(
      "Accept.js",
      response.messages.message.map((each) => `${each.code} ${each.text}`).join("; "),
    );
    throw new PaymentError(
      "The card details could not be checked. You have not been charged. Please try again.",
    );
  }
  return {
    method: "card",
    token: response.opaqueData.dataValue,
    billing: {
      ...splitName(card.name),
      address: card.address.trim(),
      zip: card.zip.trim(),
      country: card.country,
    },
  };
}

/* -------------------------------------------------------------- Apple Pay */

type ApplePayContact = {
  givenName?: string;
  familyName?: string;
  addressLines?: string[];
  locality?: string;
  administrativeArea?: string;
  postalCode?: string;
  countryCode?: string;
};

type ApplePaySessionInstance = {
  onvalidatemerchant: ((event: { validationURL: string }) => void) | null;
  onpaymentauthorized:
    | ((event: {
        payment: { token: { paymentData: unknown }; billingContact?: ApplePayContact };
      }) => void)
    | null;
  oncancel: (() => void) | null;
  completeMerchantValidation(session: unknown): void;
  completePayment(status: number): void;
  begin(): void;
  abort(): void;
};

type ApplePaySessionClass = {
  new (version: number, request: unknown): ApplePaySessionInstance;
  canMakePayments(): boolean;
  supportsVersion(version: number): boolean;
  STATUS_SUCCESS: number;
  STATUS_FAILURE: number;
};

const APPLE_PAY_SDK = "https://applepay.cdn-apple.com/jsapi/1.latest/apple-pay-sdk.js";
const APPLE_PAY_VERSION = 3;

const applePaySession = () =>
  (window as unknown as { ApplePaySession?: ApplePaySessionClass }).ApplePaySession;

/** True when this browser can show the Apple Pay sheet (or its code to scan). */
export async function applePayReady(): Promise<boolean> {
  try {
    // Apple's script draws the button, and brings Apple Pay to other browsers.
    await loadScript(APPLE_PAY_SDK);
    const Session = applePaySession();
    return !!Session && Session.supportsVersion(APPLE_PAY_VERSION) && Session.canMakePayments();
  } catch {
    return false;
  }
}

/**
 * Opens the Apple Pay sheet. Must be called straight from the click.
 * `validate` fetches Apple's merchant session from our server; `place` places
 * the order with the payment and decides whether the sheet shows success.
 * Resolves false when the customer closes the sheet.
 */
export function payWithApplePay(
  config: NonNullable<BrowserPayment["applePay"]>,
  totalCents: number,
  currency: Currency,
  validate: (validationUrl: string) => Promise<unknown>,
  place: (payment: PaymentDetails) => Promise<void>,
): Promise<boolean> {
  const Session = applePaySession();
  if (!Session) return Promise.reject(new PaymentError("Apple Pay is not available here."));
  const session = new Session(APPLE_PAY_VERSION, {
    countryCode: config.countryCode,
    currencyCode: currency,
    supportedNetworks: config.networks,
    merchantCapabilities: ["supports3DS"],
    requiredBillingContactFields: ["postalAddress", "name"],
    total: { label: config.merchantName, amount: (totalCents / 100).toFixed(2), type: "final" },
  });
  return new Promise<boolean>((resolve, reject) => {
    session.onvalidatemerchant = (event) => {
      validate(event.validationURL).then(
        (merchantSession) => session.completeMerchantValidation(merchantSession),
        (error: unknown) => {
          session.abort();
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    };
    session.onpaymentauthorized = (event) => {
      const contact = event.payment.billingContact ?? {};
      place({
        method: "apple-pay",
        token: JSON.stringify(event.payment.token.paymentData),
        billing: {
          firstName: contact.givenName ?? "",
          lastName: contact.familyName ?? "",
          address: contact.addressLines?.join(" "),
          city: contact.locality,
          state: contact.administrativeArea,
          zip: contact.postalCode,
          country: contact.countryCode?.slice(0, 2),
        },
      }).then(
        () => {
          session.completePayment(Session.STATUS_SUCCESS);
          resolve(true);
        },
        (error: unknown) => {
          session.completePayment(Session.STATUS_FAILURE);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    };
    session.oncancel = () => resolve(false);
    session.begin();
  });
}

/* ------------------------------------------------------------- Google Pay */

type GooglePaymentData = {
  paymentMethodData: {
    tokenizationData: { token: string };
    info?: {
      billingAddress?: {
        name?: string;
        address1?: string;
        address2?: string;
        address3?: string;
        locality?: string;
        administrativeArea?: string;
        postalCode?: string;
        countryCode?: string;
        phoneNumber?: string;
      };
    };
  };
};

export type GooglePayClient = {
  isReadyToPay(request: unknown): Promise<{ result: boolean }>;
  loadPaymentData(request: unknown): Promise<GooglePaymentData>;
  createButton(options: {
    onClick: () => void;
    buttonType?: string;
    buttonColor?: string;
    buttonSizeMode?: string;
    buttonRadius?: number;
    allowedPaymentMethods: unknown[];
  }): HTMLElement;
};

const GOOGLE_PAY_JS = "https://pay.google.com/gp/p/js/pay.js";
const GOOGLE_API = { apiVersion: 2, apiVersionMinor: 0 };

const googleCard = (config: NonNullable<BrowserPayment["googlePay"]>) => ({
  type: "CARD",
  parameters: {
    allowedAuthMethods: ["PAN_ONLY", "CRYPTOGRAM_3DS"],
    allowedCardNetworks: config.networks,
    billingAddressRequired: true,
    billingAddressParameters: { format: "FULL" },
  },
});

export const googleAllowedMethods = (config: NonNullable<BrowserPayment["googlePay"]>) => [
  googleCard(config),
];

/** Google's client when this browser can pay with Google Pay, else null. */
export async function googlePayReady(
  config: NonNullable<BrowserPayment["googlePay"]>,
): Promise<GooglePayClient | null> {
  try {
    await loadScript(GOOGLE_PAY_JS);
    const api = (
      window as unknown as {
        google?: {
          payments?: {
            api?: { PaymentsClient: new (options: { environment: string }) => GooglePayClient };
          };
        };
      }
    ).google?.payments?.api;
    if (!api) return null;
    const client = new api.PaymentsClient({ environment: config.environment });
    const ready = await client.isReadyToPay({
      ...GOOGLE_API,
      allowedPaymentMethods: googleAllowedMethods(config),
    });
    return ready.result ? client : null;
  } catch {
    return null;
  }
}

/**
 * Opens the Google Pay sheet. Must be called straight from the click.
 * Resolves null when the customer closes the sheet.
 */
export async function payWithGooglePay(
  client: GooglePayClient,
  config: NonNullable<BrowserPayment["googlePay"]>,
  totalCents: number,
  currency: Currency,
): Promise<PaymentDetails | null> {
  let data: GooglePaymentData;
  try {
    data = await client.loadPaymentData({
      ...GOOGLE_API,
      allowedPaymentMethods: [
        {
          ...googleCard(config),
          tokenizationSpecification: {
            type: "PAYMENT_GATEWAY",
            parameters: {
              gateway: "authorizenet",
              gatewayMerchantId: config.gatewayMerchantId,
            },
          },
        },
      ],
      merchantInfo: {
        ...(config.merchantId ? { merchantId: config.merchantId } : {}),
        merchantName: config.merchantName,
      },
      transactionInfo: {
        countryCode: "US",
        currencyCode: currency,
        totalPriceStatus: "FINAL",
        totalPrice: (totalCents / 100).toFixed(2),
      },
    });
  } catch (error) {
    if ((error as { statusCode?: string }).statusCode === "CANCELED") return null;
    console.error("Google Pay", error);
    throw new PaymentError(
      "Google Pay could not be opened. You have not been charged. Please pay another way.",
    );
  }
  const address = data.paymentMethodData.info?.billingAddress ?? {};
  return {
    method: "google-pay",
    token: data.paymentMethodData.tokenizationData.token,
    billing: {
      ...splitName(address.name ?? ""),
      address: [address.address1, address.address2, address.address3].filter(Boolean).join(" "),
      city: address.locality,
      state: address.administrativeArea,
      zip: address.postalCode,
      country: address.countryCode?.slice(0, 2),
      phone: address.phoneNumber,
    },
  };
}
