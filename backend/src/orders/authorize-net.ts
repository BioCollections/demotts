import { Logger } from '@nestjs/common';
import { request as httpsRequest } from 'https';
import type { SiteId } from '../site/sites';
import type { Currency } from './catalogue';
import {
  PaymentGateway,
  PaymentUnconfirmedError,
  type BillingDetails,
  type BrowserPayment,
  type ChargeRequest,
  type ChargeResult,
  type PaymentMethod,
  type SaveCardRequest,
  type SaveCardResult,
  type StoredChargeRequest,
} from './payment';
import { describeError } from '../common/errors';

export type AuthorizeNetEnvironment = 'sandbox' | 'production';

/** One Authorize.net merchant account and the wallets set up on it. */
export interface AuthorizeNetAccount {
  apiLoginId: string;
  transactionKey: string;
  /** The account's Public Client Key, which Accept.js uses in the browser. */
  clientKey: string;
  /** Name on the wallet sheets. */
  merchantName: string;
  applePay?: {
    merchantId: string;
    /** The domain registered with Apple for this site. */
    domain: string;
    /** The Apple Pay merchant identity certificate, which proves to Apple who is asking. */
    identity: ApplePayIdentity;
  };
  googlePay?: {
    /** Authorize.net's Payment Gateway ID for the account. */
    gatewayMerchantId: string;
    /** Google's merchant id. Required in production. */
    merchantId?: string;
  };
}

/** A .p12 file with its password, or a PEM certificate with its key. */
export type ApplePayIdentity =
  { pfx: Buffer; passphrase: string } | { cert: string; key: string };

const ENDPOINTS: Record<AuthorizeNetEnvironment, string> = {
  sandbox: 'https://apitest.authorize.net/xml/v1/request.api',
  production: 'https://api.authorize.net/xml/v1/request.api',
};

/** How Authorize.net is told what kind of token it is being given. */
const DESCRIPTORS: Record<PaymentMethod, string> = {
  card: 'COMMON.ACCEPT.INAPP.PAYMENT',
  'apple-pay': 'COMMON.APPLE.INAPP.PAYMENT',
  'google-pay': 'COMMON.GOOGLE.INAPP.PAYMENT',
};

/** Card networks offered on the wallet sheets, in each wallet's own spelling. */
const APPLE_NETWORKS = ['visa', 'masterCard', 'amex', 'discover'];
const GOOGLE_NETWORKS = ['VISA', 'MASTERCARD', 'AMEX', 'DISCOVER'];

/** Apple's merchant validation servers. Nothing else is ever called. */
const APPLE_HOST = /^(cn-)?apple-pay-gateway(-[a-z0-9-]+)?\.apple\.com$/;

const TIMEOUT_MS = 30_000;

/** Reasons a payment was refused, in words for the customer. Keyed by Authorize.net's response reason code. */
const REFUSALS: Record<string, string> = {
  '2': 'The card was declined.',
  '3': 'The card was declined.',
  '4': 'The card was declined.',
  '6': 'The card number is not valid.',
  '7': 'The expiration date is not valid.',
  '8': 'The card has expired.',
  '11': 'A payment for the same amount was just made with this card. Please wait a few minutes before trying again.',
  '17': 'This type of card is not accepted.',
  '27': 'The billing ZIP code does not match the card.',
  '28': 'This type of card is not accepted.',
  '37': 'The card number is not valid.',
  '44': 'The security code does not match the card.',
  '45': 'The security code or billing ZIP code does not match the card.',
  '65': 'The security code does not match the card.',
  '78': 'The security code is not valid.',
  '153':
    'The wallet payment could not be read. Please try again or use a card.',
};
const REFUSED = 'The payment was not approved.';

interface TransactionResponse {
  responseCode?: string;
  authCode?: string;
  transId?: string;
  accountNumber?: string;
  accountType?: string;
  errors?: { errorCode?: string; errorText?: string }[];
  messages?: { code?: string; description?: string }[];
}

interface ApiResponse {
  transactionResponse?: TransactionResponse;
  messages?: {
    resultCode?: string;
    message?: { code?: string; text?: string }[];
  };
  /** Customer profiles (stored cards). */
  customerProfileId?: string;
  customerPaymentProfileIdList?: string[] | string;
  customerPaymentProfileId?: string;
  paymentProfile?: {
    payment?: { creditCard?: { cardNumber?: string; cardType?: string } };
  };
}

/** A record that is already there: the profile, or the card on the profile. */
const DUPLICATE = 'E00039';

/**
 * The id Authorize.net names when it refuses a duplicate ("A duplicate record
 * with ID 123456 already exists."): the customer's profile when creating a
 * profile, the card's payment profile when adding a card.
 */
function duplicateId(answer: ApiResponse): string | null {
  for (const message of answer.messages?.message ?? []) {
    if (message.code !== DUPLICATE) continue;
    const id = /duplicate record with ID (\d+)/i.exec(message.text ?? '');
    if (id) return id[1];
  }
  return null;
}

/** Why a card could not be kept, in words for the customer. */
const CARD_NOT_KEPT: Record<string, string> = {
  E00027:
    'The card could not be validated. Check the card details and the billing address, or use another card.',
  E00114: 'The card details expired before they were sent. Please try again.',
  E00116: 'The card details expired before they were sent. Please try again.',
};

export type HttpPost = (url: string, body: string) => Promise<string>;

const fetchPost: HttpPost = async (url, body) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return response.text();
};

/** Posts JSON with a client certificate, which fetch cannot present. */
function postWithCertificate(
  url: URL,
  body: string,
  identity: ApplePayIdentity,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = httpsRequest(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method: 'POST',
        ...identity,
        timeout: TIMEOUT_MS,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (response.statusCode === 200) resolve(text);
          else reject(new Error(`Apple answered ${response.statusCode}`));
        });
      },
    );
    request.on('timeout', () => request.destroy(new Error('Apple timed out')));
    request.on('error', reject);
    request.end(body);
  });
}

/** Only the parts that were given, in the order Authorize.net reads them. */
function billTo(billing: BillingDetails): Record<string, string> {
  const fields: [string, string | undefined, number][] = [
    ['firstName', billing.firstName, 50],
    ['lastName', billing.lastName, 50],
    ['address', billing.address, 60],
    ['city', billing.city, 40],
    ['state', billing.state, 40],
    ['zip', billing.zip, 20],
    ['country', billing.country, 60],
    ['phoneNumber', billing.phone, 25],
  ];
  return Object.fromEntries(
    fields.flatMap(([name, value, length]) =>
      value?.trim() ? [[name, value.trim().slice(0, length)]] : [],
    ),
  );
}

/** The wallet's token must be JSON; anything else is not worth sending on. */
function walletToken(token: string): string | null {
  try {
    const parsed: unknown = JSON.parse(token);
    if (parsed === null || typeof parsed !== 'object') return null;
  } catch {
    return null;
  }
  return Buffer.from(token, 'utf8').toString('base64');
}

/**
 * PAYMENT_PROVIDER=authorizenet. Cards are tokenized in the browser by
 * Accept.js, and Apple Pay and Google Pay hand over their own encrypted
 * tokens, so this server never sees a card number. Each charge is an
 * authorize-and-capture, as on the classic sites.
 */
export class AuthorizeNetGateway extends PaymentGateway {
  readonly provider = 'authorizenet';
  readonly available = true;
  private readonly logger = new Logger('AuthorizeNet');

  constructor(
    private readonly environment: AuthorizeNetEnvironment,
    private readonly accounts: Partial<Record<SiteId, AuthorizeNetAccount>>,
    private readonly post: HttpPost = fetchPost,
    private readonly appleValidate = postWithCertificate,
  ) {
    super();
  }

  browser(site: SiteId, currency: Currency): BrowserPayment {
    const account = this.accounts[site];
    // The account settles in dollars. Europe pays another way.
    if (!account || currency !== 'USD') {
      return { provider: this.provider, available: false };
    }
    return {
      provider: this.provider,
      available: true,
      card: {
        environment: this.environment,
        apiLoginId: account.apiLoginId,
        clientKey: account.clientKey,
      },
      ...(account.applePay
        ? {
            applePay: {
              merchantName: account.merchantName,
              countryCode: 'US',
              networks: APPLE_NETWORKS,
            },
          }
        : {}),
      ...(account.googlePay
        ? {
            googlePay: {
              environment:
                this.environment === 'production' ? 'PRODUCTION' : 'TEST',
              gatewayMerchantId: account.googlePay.gatewayMerchantId,
              ...(account.googlePay.merchantId
                ? { merchantId: account.googlePay.merchantId }
                : {}),
              merchantName: account.merchantName,
              networks: GOOGLE_NETWORKS,
            },
          }
        : {}),
    };
  }

  async charge(request: ChargeRequest): Promise<ChargeResult> {
    const account = this.account(request.site);
    if (request.currency !== 'USD') {
      throw new Error('Authorize.net is only set up for US dollars');
    }
    if (request.method === 'apple-pay' && !account.applePay) {
      return { status: 'declined', message: 'Apple Pay is not available.' };
    }
    if (request.method === 'google-pay' && !account.googlePay) {
      return { status: 'declined', message: 'Google Pay is not available.' };
    }
    const dataValue =
      request.method === 'card' ? request.token : walletToken(request.token);
    if (!dataValue) {
      return {
        status: 'declined',
        message: 'The payment details were not accepted.',
      };
    }

    // Authorize.net reads these in this order and refuses any other.
    const body = {
      createTransactionRequest: {
        merchantAuthentication: {
          name: account.apiLoginId,
          transactionKey: account.transactionKey,
        },
        // As the classic pages number it: TTS or IKMS, then the invoice number.
        refId: `${request.site.toUpperCase()}${request.reference}`.slice(0, 20),
        transactionRequest: {
          transactionType: 'authCaptureTransaction',
          amount: (request.amountCents / 100).toFixed(2),
          payment: {
            opaqueData: {
              dataDescriptor: DESCRIPTORS[request.method],
              dataValue,
            },
          },
          order: {
            invoiceNumber: request.reference.slice(0, 20),
            description: request.description.slice(0, 255),
          },
          customer: {
            id: String(request.customer.id).slice(0, 20),
            email: request.customer.email.slice(0, 255),
          },
          billTo: billTo(request.billing),
          ...(request.ip ? { customerIP: request.ip.slice(0, 45) } : {}),
        },
      },
    };

    return this.transact(
      body,
      request.reference,
      `${request.method}, account ${request.customer.id}`,
    );
  }

  /** Sends a charge and reads what became of it. */
  private async transact(
    body: unknown,
    reference: string,
    what: string,
  ): Promise<ChargeResult> {
    let answer: ApiResponse;
    try {
      answer = await this.send(body);
    } catch (error) {
      this.logger.error(
        `No answer for ${reference} (${what}): ${describeError(error)}`,
      );
      throw new PaymentUnconfirmedError('Authorize.net did not answer');
    }

    const result = answer.transactionResponse;
    const reason = result?.errors?.[0];
    if (result?.responseCode === '1' || result?.responseCode === '4') {
      if (!result.transId || result.transId === '0') {
        // Only an account in test mode answers without a transaction.
        throw new Error('Authorize.net approved without a transaction id');
      }
      const note = result.messages?.[0]?.description;
      return {
        status: result.responseCode === '1' ? 'approved' : 'held',
        transactionId: result.transId,
        cardBrand: result.accountType,
        cardLast4: result.accountNumber?.slice(-4),
        ...(result.responseCode === '4' && note ? { note } : {}),
      };
    }
    if (result?.responseCode === '2' || result?.responseCode === '3') {
      this.logger.warn(
        `Refused ${reference} (${what}): ${reason?.errorCode ?? '?'} ${reason?.errorText ?? ''}`,
      );
      return {
        status: 'declined',
        message: REFUSALS[reason?.errorCode ?? ''] ?? REFUSED,
      };
    }
    // No transaction at all: the request itself was refused (bad key, bad
    // request), which is ours to fix, not the customer's.
    const fault = answer.messages?.message?.[0];
    throw new Error(
      `Authorize.net refused the request: ${fault?.code ?? '?'} ${fault?.text ?? ''}`,
    );
  }

  /**
   * Keeps a card in a customer profile, as the classic membership page does
   * (membership.asp 584-667), except that the card arrives as an Accept.js
   * token and never as a number. One profile per customer, one payment
   * profile per card. Authorize.net validates the card before keeping it
   * (validationMode liveMode, like classic): a zero-amount authorization.
   */
  async saveCard(request: SaveCardRequest): Promise<SaveCardResult> {
    const account = this.account(request.site);
    const merchantAuthentication = {
      name: account.apiLoginId,
      transactionKey: account.transactionKey,
    };
    // Authorize.net reads these in this order and refuses any other.
    const paymentProfile = {
      customerType: 'individual',
      billTo: billTo(request.billing),
      payment: {
        opaqueData: {
          dataDescriptor: DESCRIPTORS.card,
          dataValue: request.token,
        },
      },
    };
    const refused = (answer: ApiResponse): SaveCardResult => {
      const fault = answer.messages?.message?.[0];
      this.logger.warn(
        `Card not kept for account ${request.customer.id}: ${fault?.code ?? '?'} ${fault?.text ?? ''}`,
      );
      return {
        status: 'refused',
        // An answer with no words of its own carries the processor's code, so
        // whoever is asked for help can tell a typo from a setup fault.
        message:
          CARD_NOT_KEPT[fault?.code ?? ''] ??
          `The card could not be saved. Check the card details or use another card.${
            fault?.code ? ` (Code ${fault.code})` : ''
          }`,
      };
    };

    let customerProfileId = request.customerProfileId ?? null;
    let paymentProfileId: string | null = null;
    if (!customerProfileId) {
      const created = await this.send({
        createCustomerProfileRequest: {
          merchantAuthentication,
          profile: {
            merchantCustomerId: String(request.customer.id).slice(0, 20),
            email: request.customer.email.slice(0, 255),
            paymentProfiles: paymentProfile,
          },
          validationMode: 'liveMode',
        },
      });
      if (created.messages?.resultCode === 'Ok') {
        customerProfileId = created.customerProfileId
          ? String(created.customerProfileId)
          : null;
        const list = created.customerPaymentProfileIdList;
        const first = Array.isArray(list) ? list[0] : list;
        paymentProfileId = first ? String(first) : null;
      } else {
        // The customer has a profile from before (staff added a card in V2,
        // or the row here was lost): the card goes on that one.
        customerProfileId = duplicateId(created);
        if (!customerProfileId) return refused(created);
      }
    }
    if (!customerProfileId) {
      throw new Error('Authorize.net kept the card without a profile id');
    }
    if (!paymentProfileId) {
      const added = await this.send({
        createCustomerPaymentProfileRequest: {
          merchantAuthentication,
          customerProfileId,
          paymentProfile: { ...paymentProfile, defaultPaymentProfile: false },
          validationMode: 'liveMode',
        },
      });
      if (added.messages?.resultCode === 'Ok') {
        paymentProfileId = added.customerPaymentProfileId
          ? String(added.customerPaymentProfileId)
          : null;
      } else {
        // The same card is on the profile already: that payment profile is it.
        paymentProfileId = duplicateId(added);
        if (!paymentProfileId) return refused(added);
      }
    }
    if (!paymentProfileId) {
      throw new Error('Authorize.net kept the card without a payment profile');
    }

    // Neither answer says which card it was, so it is read back (masked).
    let brand: string | null = null;
    let last4: string | null = null;
    try {
      const read = await this.send({
        getCustomerPaymentProfileRequest: {
          merchantAuthentication,
          customerProfileId,
          customerPaymentProfileId: paymentProfileId,
        },
      });
      const card = read.paymentProfile?.payment?.creditCard;
      brand = card?.cardType?.trim() || null;
      const digits = /(\d{4})$/.exec(card?.cardNumber ?? '');
      last4 = digits ? digits[1] : null;
    } catch (error) {
      this.logger.warn(`Kept card not read back: ${String(error)}`);
    }
    return {
      status: 'saved',
      customerProfileId,
      paymentProfileId,
      brand,
      last4,
    };
  }

  /** Charges a kept card (membership.asp 749-766 and 1004-1021). */
  chargeStored(request: StoredChargeRequest): Promise<ChargeResult> {
    const account = this.account(request.site);
    // Authorize.net reads these in this order and refuses any other.
    const body = {
      createTransactionRequest: {
        merchantAuthentication: {
          name: account.apiLoginId,
          transactionKey: account.transactionKey,
        },
        refId: request.refId.slice(0, 20),
        transactionRequest: {
          transactionType: 'authCaptureTransaction',
          amount: (request.amountCents / 100).toFixed(2),
          profile: {
            customerProfileId: request.card.customerProfileId,
            paymentProfile: {
              paymentProfileId: request.card.paymentProfileId,
            },
          },
          order: {
            invoiceNumber: request.reference.slice(0, 20),
            description: request.description.slice(0, 255),
          },
          ...(request.ip ? { customerIP: request.ip.slice(0, 45) } : {}),
        },
      },
    };
    return this.transact(body, request.reference, 'kept card');
  }

  async void(site: SiteId, transactionId: string): Promise<void> {
    const account = this.account(site);
    const answer = await this.send({
      createTransactionRequest: {
        merchantAuthentication: {
          name: account.apiLoginId,
          transactionKey: account.transactionKey,
        },
        transactionRequest: {
          transactionType: 'voidTransaction',
          refTransId: transactionId,
        },
      },
    });
    if (answer.transactionResponse?.responseCode !== '1') {
      const reason = answer.transactionResponse?.errors?.[0];
      const fault = answer.messages?.message?.[0];
      throw new Error(
        `Void refused: ${reason?.errorCode ?? fault?.code ?? '?'} ${reason?.errorText ?? fault?.text ?? ''}`,
      );
    }
  }

  async applePaySession(site: SiteId, validationUrl: string): Promise<unknown> {
    const apple = this.account(site).applePay;
    if (!apple) throw new Error('Apple Pay is not set up');
    let url: URL;
    try {
      url = new URL(validationUrl);
    } catch {
      throw new Error('Apple Pay validation URL is not a URL');
    }
    // The URL comes from the browser, so it is only followed to Apple.
    if (url.protocol !== 'https:' || !APPLE_HOST.test(url.hostname)) {
      throw new Error(`Apple Pay validation URL is not Apple's: ${url.host}`);
    }
    const text = await this.appleValidate(
      url,
      JSON.stringify({
        merchantIdentifier: apple.merchantId,
        displayName: this.account(site).merchantName,
        initiative: 'web',
        initiativeContext: apple.domain,
      }),
      apple.identity,
    );
    return JSON.parse(text) as unknown;
  }

  private account(site: SiteId): AuthorizeNetAccount {
    const account = this.accounts[site];
    if (!account) throw new Error(`No Authorize.net account for ${site}`);
    return account;
  }

  private async send(body: unknown): Promise<ApiResponse> {
    const text = await this.post(
      ENDPOINTS[this.environment],
      JSON.stringify(body),
    );
    // The answer starts with a byte-order mark, which JSON.parse refuses.
    return JSON.parse(
      text.charCodeAt(0) === 0xfeff ? text.slice(1) : text,
    ) as ApiResponse;
  }
}
