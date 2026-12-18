import {
  AuthorizeNetGateway,
  type AuthorizeNetAccount,
  type HttpPost,
} from './authorize-net';
import { PaymentUnconfirmedError, type ChargeRequest } from './payment';

const ACCOUNT: AuthorizeNetAccount = {
  apiLoginId: 'login-id',
  transactionKey: 'transaction-key',
  clientKey: 'client-key',
  merchantName: 'Talent Testing Service, Inc.',
  applePay: {
    merchantId: 'merchant.example',
    domain: 'www.example.test',
    identity: { cert: 'CERT', key: 'KEY' },
  },
  googlePay: { gatewayMerchantId: '123456', merchantId: 'G-1' },
};

const charge = (overrides: Partial<ChargeRequest> = {}): ChargeRequest => ({
  site: 'tts',
  amountCents: 23000,
  currency: 'USD',
  method: 'card',
  token: 'nonce-from-accept-js',
  reference: '0261216153000123456',
  description: 'Blood Drawing and Processing Fee (Talent ID # 123456)',
  customer: { id: 123456, email: 'talent@example.test' },
  billing: {
    firstName: 'Ana',
    lastName: 'Pérez',
    address: '12 Ocean Dr',
    zip: '33139',
  },
  ip: '203.0.113.9',
  ...overrides,
});

/** The request as Authorize.net receives it. */
interface SentBody {
  createTransactionRequest: {
    merchantAuthentication: unknown;
    refId?: string;
    transactionRequest: {
      payment?: { opaqueData: unknown };
      [part: string]: unknown;
    };
  };
}

/** Authorize.net starts every answer with a byte-order mark. */
const answer = (body: unknown) =>
  String.fromCharCode(0xfeff) + JSON.stringify(body);

function gateway(
  reply: string | Error,
  account: AuthorizeNetAccount = ACCOUNT,
  environment: 'sandbox' | 'production' = 'sandbox',
) {
  const sent: { url: string; body: SentBody }[] = [];
  const post: HttpPost = (url, body) => {
    sent.push({ url, body: JSON.parse(body) as SentBody });
    return reply instanceof Error
      ? Promise.reject(reply)
      : Promise.resolve(reply);
  };
  const apple: { url: string; body: unknown; identity: unknown }[] = [];
  const net = new AuthorizeNetGateway(
    environment,
    { tts: account, ikms: { ...account, merchantName: 'I Know My Status' } },
    post,
    (url, body, identity) => {
      apple.push({
        url: url.href,
        body: JSON.parse(body) as unknown,
        identity,
      });
      return Promise.resolve('{"merchantSessionIdentifier":"abc"}');
    },
  );
  return { net, sent, apple };
}

const APPROVED = answer({
  transactionResponse: {
    responseCode: '1',
    authCode: 'A1B2C3',
    transId: '60012345678',
    accountNumber: 'XXXX1111',
    accountType: 'Visa',
  },
  messages: { resultCode: 'Ok', message: [{ code: 'I00001' }] },
});

describe('AuthorizeNetGateway', () => {
  it('charges a card token as an authorize-and-capture', async () => {
    const { net, sent } = gateway(APPROVED);
    await expect(net.charge(charge())).resolves.toEqual({
      status: 'approved',
      transactionId: '60012345678',
      cardBrand: 'Visa',
      cardLast4: '1111',
    });
    expect(sent[0].url).toBe(
      'https://apitest.authorize.net/xml/v1/request.api',
    );
    const request = sent[0].body.createTransactionRequest;
    expect(request.merchantAuthentication).toEqual({
      name: 'login-id',
      transactionKey: 'transaction-key',
    });
    expect(request.refId).toBe('TTS02612161530001234');
    expect(request.transactionRequest).toEqual({
      transactionType: 'authCaptureTransaction',
      amount: '230.00',
      payment: {
        opaqueData: {
          dataDescriptor: 'COMMON.ACCEPT.INAPP.PAYMENT',
          dataValue: 'nonce-from-accept-js',
        },
      },
      order: {
        invoiceNumber: '0261216153000123456',
        description: 'Blood Drawing and Processing Fee (Talent ID # 123456)',
      },
      customer: { id: '123456', email: 'talent@example.test' },
      billTo: {
        firstName: 'Ana',
        lastName: 'Pérez',
        address: '12 Ocean Dr',
        zip: '33139',
      },
      customerIP: '203.0.113.9',
    });
    // Authorize.net refuses a request whose parts are out of order.
    expect(Object.keys(request)).toEqual([
      'merchantAuthentication',
      'refId',
      'transactionRequest',
    ]);
    expect(Object.keys(request.transactionRequest)).toEqual([
      'transactionType',
      'amount',
      'payment',
      'order',
      'customer',
      'billTo',
      'customerIP',
    ]);
  });

  it('uses the live endpoint in production', async () => {
    const { net, sent } = gateway(APPROVED, ACCOUNT, 'production');
    await net.charge(charge());
    expect(sent[0].url).toBe('https://api.authorize.net/xml/v1/request.api');
  });

  it('sends a wallet token base64-encoded under the wallet descriptor', async () => {
    const token = JSON.stringify({ version: 'EC_v1', data: 'abc' });
    for (const [method, descriptor] of [
      ['apple-pay', 'COMMON.APPLE.INAPP.PAYMENT'],
      ['google-pay', 'COMMON.GOOGLE.INAPP.PAYMENT'],
    ] as const) {
      const { net, sent } = gateway(APPROVED);
      await net.charge(charge({ method, token }));
      expect(
        sent[0].body.createTransactionRequest.transactionRequest.payment
          ?.opaqueData,
      ).toEqual({
        dataDescriptor: descriptor,
        dataValue: Buffer.from(token).toString('base64'),
      });
    }
  });

  it('refuses a wallet token that is not JSON without calling Authorize.net', async () => {
    const { net, sent } = gateway(APPROVED);
    await expect(
      net.charge(charge({ method: 'google-pay', token: 'not json' })),
    ).resolves.toMatchObject({ status: 'declined' });
    expect(sent).toHaveLength(0);
  });

  it('refuses a wallet that is not set up', async () => {
    const { net, sent } = gateway(APPROVED, {
      ...ACCOUNT,
      applePay: undefined,
    });
    await expect(
      net.charge(charge({ method: 'apple-pay', token: '{}' })),
    ).resolves.toEqual({
      status: 'declined',
      message: 'Apple Pay is not available.',
    });
    expect(sent).toHaveLength(0);
  });

  it('reports a payment held for review', async () => {
    const { net } = gateway(
      answer({
        transactionResponse: {
          responseCode: '4',
          transId: '60012345679',
          accountNumber: 'XXXX0002',
          accountType: 'Mastercard',
        },
      }),
    );
    await expect(net.charge(charge())).resolves.toEqual({
      status: 'held',
      transactionId: '60012345679',
      cardBrand: 'Mastercard',
      cardLast4: '0002',
    });
  });

  it('turns a decline into words for the customer, never the raw text', async () => {
    const declined = (errorCode: string) =>
      gateway(
        answer({
          transactionResponse: {
            responseCode: errorCode === '2' ? '2' : '3',
            transId: '0',
            errors: [{ errorCode, errorText: 'RAW GATEWAY TEXT' }],
          },
          messages: { resultCode: 'Error' },
        }),
      ).net.charge(charge());
    await expect(declined('2')).resolves.toEqual({
      status: 'declined',
      message: 'The card was declined.',
    });
    await expect(declined('8')).resolves.toEqual({
      status: 'declined',
      message: 'The card has expired.',
    });
    await expect(declined('999')).resolves.toEqual({
      status: 'declined',
      message: 'The payment was not approved.',
    });
  });

  it('says the payment is unconfirmed when there is no answer', async () => {
    const { net } = gateway(new Error('timeout'));
    await expect(net.charge(charge())).rejects.toBeInstanceOf(
      PaymentUnconfirmedError,
    );
  });

  it('fails, without a decline, when the request itself is refused', async () => {
    const { net } = gateway(
      answer({
        messages: {
          resultCode: 'Error',
          message: [{ code: 'E00007', text: 'User authentication failed.' }],
        },
      }),
    );
    await expect(net.charge(charge())).rejects.toThrow('E00007');
  });

  it('voids a transaction', async () => {
    const { net, sent } = gateway(
      answer({ transactionResponse: { responseCode: '1' } }),
    );
    await net.void('tts', '60012345678');
    expect(sent[0].body.createTransactionRequest.transactionRequest).toEqual({
      transactionType: 'voidTransaction',
      refTransId: '60012345678',
    });
  });

  it('fails when a void is refused', async () => {
    const { net } = gateway(
      answer({
        transactionResponse: {
          responseCode: '3',
          errors: [{ errorCode: '16', errorText: 'Not found' }],
        },
      }),
    );
    await expect(net.void('tts', '1')).rejects.toThrow('16');
  });

  describe('what the browser is told', () => {
    it('gives the public keys and wallets, never the transaction key', () => {
      const { net } = gateway(APPROVED);
      const browser = net.browser('ikms', 'USD');
      expect(browser).toEqual({
        provider: 'authorizenet',
        available: true,
        card: {
          environment: 'sandbox',
          apiLoginId: 'login-id',
          clientKey: 'client-key',
        },
        applePay: {
          merchantName: 'I Know My Status',
          countryCode: 'US',
          networks: ['visa', 'masterCard', 'amex', 'discover'],
        },
        googlePay: {
          environment: 'TEST',
          gatewayMerchantId: '123456',
          merchantId: 'G-1',
          merchantName: 'I Know My Status',
          networks: ['VISA', 'MASTERCARD', 'AMEX', 'DISCOVER'],
        },
      });
      expect(JSON.stringify(browser)).not.toContain('transaction-key');
    });

    it('offers nothing for euros', () => {
      const { net } = gateway(APPROVED);
      expect(net.browser('tts', 'EUR')).toEqual({
        provider: 'authorizenet',
        available: false,
      });
    });
  });

  describe('Apple Pay merchant validation', () => {
    it('asks Apple with the merchant identity and the site domain', async () => {
      const { net, apple } = gateway(APPROVED);
      await expect(
        net.applePaySession(
          'tts',
          'https://apple-pay-gateway.apple.com/paymentservices/startSession',
        ),
      ).resolves.toEqual({ merchantSessionIdentifier: 'abc' });
      expect(apple[0]).toEqual({
        url: 'https://apple-pay-gateway.apple.com/paymentservices/startSession',
        body: {
          merchantIdentifier: 'merchant.example',
          displayName: 'Talent Testing Service, Inc.',
          initiative: 'web',
          initiativeContext: 'www.example.test',
        },
        identity: { cert: 'CERT', key: 'KEY' },
      });
    });

    it('only ever calls Apple', async () => {
      const { net, apple } = gateway(APPROVED);
      for (const url of [
        'https://evil.example/paymentservices/startSession',
        'https://apple-pay-gateway.apple.com.evil.example/x',
        'http://apple-pay-gateway.apple.com/x',
        'https://10.0.0.1/x',
        'not a url',
      ]) {
        await expect(net.applePaySession('tts', url)).rejects.toThrow();
      }
      expect(apple).toHaveLength(0);
    });
  });
});

describe('Authorize.net stored cards (memberships)', () => {
  /** Answers in turn, and what was sent for each. */
  function stored(...replies: unknown[]) {
    const sent: Record<string, Record<string, unknown>>[] = [];
    const queue = [...replies];
    const post: HttpPost = (_url, body) => {
      sent.push(JSON.parse(body) as (typeof sent)[number]);
      const reply = queue.shift();
      return reply instanceof Error
        ? Promise.reject(reply)
        : Promise.resolve(answer(reply));
    };
    const net = new AuthorizeNetGateway(
      'sandbox',
      { tts: ACCOUNT, ikms: ACCOUNT },
      post,
      () => Promise.reject(new Error('not used')),
    );
    return { net, sent };
  }

  const OK = { messages: { resultCode: 'Ok', message: [{ code: 'I00001' }] } };
  const duplicate = (id: string) => ({
    messages: {
      resultCode: 'Error',
      message: [
        {
          code: 'E00039',
          text: `A duplicate record with ID ${id} already exists.`,
        },
      ],
    },
  });
  const MASKED = {
    ...OK,
    paymentProfile: {
      payment: { creditCard: { cardNumber: 'XXXX1111', cardType: 'Visa' } },
    },
  };
  const card = {
    site: 'tts' as const,
    token: 'nonce-from-accept-js',
    customer: { id: 123456, email: 'talent@example.test' },
    billing: {
      firstName: 'Ana',
      lastName: 'Perez',
      address: '12 Ocean Dr',
      city: 'Miami',
      state: 'FL',
      zip: '33139',
      country: 'US',
      phone: '3055550100',
    },
  };

  it('keeps a first card in a new customer profile, from the token only', async () => {
    const { net, sent } = stored(
      {
        ...OK,
        customerProfileId: '9001',
        customerPaymentProfileIdList: ['7001'],
      },
      MASKED,
    );
    await expect(net.saveCard(card)).resolves.toEqual({
      status: 'saved',
      customerProfileId: '9001',
      paymentProfileId: '7001',
      brand: 'Visa',
      last4: '1111',
    });
    const request = sent[0].createCustomerProfileRequest;
    expect(request.merchantAuthentication).toEqual({
      name: 'login-id',
      transactionKey: 'transaction-key',
    });
    expect(request.validationMode).toBe('liveMode');
    expect(request.profile).toMatchObject({
      merchantCustomerId: '123456',
      email: 'talent@example.test',
      paymentProfiles: {
        customerType: 'individual',
        billTo: { firstName: 'Ana', zip: '33139', phoneNumber: '3055550100' },
        payment: {
          opaqueData: {
            dataDescriptor: 'COMMON.ACCEPT.INAPP.PAYMENT',
            dataValue: 'nonce-from-accept-js',
          },
        },
      },
    });
    // No card number is ever sent from here.
    expect(JSON.stringify(sent)).not.toContain('cardNumber');
    expect(Object.keys(sent[1])).toEqual(['getCustomerPaymentProfileRequest']);
  });

  it('adds a second card to the profile the customer has', async () => {
    const { net, sent } = stored(
      { ...OK, customerPaymentProfileId: '7002' },
      MASKED,
    );
    const result = await net.saveCard({ ...card, customerProfileId: '9001' });
    expect(result).toMatchObject({
      status: 'saved',
      customerProfileId: '9001',
      paymentProfileId: '7002',
    });
    expect(sent[0].createCustomerPaymentProfileRequest).toMatchObject({
      customerProfileId: '9001',
      validationMode: 'liveMode',
      paymentProfile: { defaultPaymentProfile: false },
    });
  });

  it('uses the profile and the card Authorize.net already has', async () => {
    // A profile from before (E00039), then the same card on it (E00039 again).
    const { net, sent } = stored(duplicate('9001'), duplicate('7001'), MASKED);
    await expect(net.saveCard(card)).resolves.toMatchObject({
      status: 'saved',
      customerProfileId: '9001',
      paymentProfileId: '7001',
    });
    expect(sent.map((body) => Object.keys(body)[0])).toEqual([
      'createCustomerProfileRequest',
      'createCustomerPaymentProfileRequest',
      'getCustomerPaymentProfileRequest',
    ]);
  });

  it('says so when the card does not validate', async () => {
    const { net } = stored({
      messages: {
        resultCode: 'Error',
        message: [
          { code: 'E00027', text: 'The transaction was unsuccessful.' },
        ],
      },
    });
    await expect(
      net.saveCard({ ...card, customerProfileId: '9001' }),
    ).resolves.toMatchObject({
      status: 'refused',
      message: expect.stringContaining('could not be validated') as string,
    });
  });

  it('gives the processor’s code when it has no words of its own for the refusal', async () => {
    const { net } = stored({
      messages: {
        resultCode: 'Error',
        message: [
          {
            code: 'E00044',
            text: 'Customer Information Manager is not enabled.',
          },
        ],
      },
    });
    await expect(net.saveCard(card)).resolves.toEqual({
      status: 'refused',
      message:
        'The card could not be saved. Check the card details or use another card. (Code E00044)',
    });
  });
  it('keeps the card even when it cannot be read back', async () => {
    const { net } = stored(
      { ...OK, customerPaymentProfileId: '7002' },
      new Error('socket hang up'),
    );
    await expect(
      net.saveCard({ ...card, customerProfileId: '9001' }),
    ).resolves.toEqual({
      status: 'saved',
      customerProfileId: '9001',
      paymentProfileId: '7002',
      brand: null,
      last4: null,
    });
  });

  const renewal = {
    site: 'tts' as const,
    amountCents: 13900,
    reference: '0261217100000123456',
    refId: 'IKMSM0261217100000123456',
    description: 'TTS Membership - TTS Monthly Pass (Customer ID # 123456)',
    card: { customerProfileId: '9001', paymentProfileId: '7001' },
    ip: '203.0.113.9',
  };

  it('charges a kept card by its profile', async () => {
    const { net, sent } = stored({
      transactionResponse: {
        responseCode: '1',
        transId: '60012345',
        accountNumber: 'XXXX1111',
        accountType: 'Visa',
      },
      ...OK,
    });
    await expect(net.chargeStored(renewal)).resolves.toMatchObject({
      status: 'approved',
      transactionId: '60012345',
    });
    const request = sent[0].createTransactionRequest;
    expect(request.refId).toBe('IKMSM026121710000012');
    expect(request.transactionRequest).toEqual({
      transactionType: 'authCaptureTransaction',
      amount: '139.00',
      profile: {
        customerProfileId: '9001',
        paymentProfile: { paymentProfileId: '7001' },
      },
      order: {
        invoiceNumber: '0261217100000123456',
        description: 'TTS Membership - TTS Monthly Pass (Customer ID # 123456)',
      },
      customerIP: '203.0.113.9',
    });
  });

  it('reports a held charge with what the processor said', async () => {
    const { net } = stored({
      transactionResponse: {
        responseCode: '4',
        transId: '60012346',
        messages: [{ code: '253', description: 'Held for review.' }],
      },
      ...OK,
    });
    await expect(net.chargeStored(renewal)).resolves.toMatchObject({
      status: 'held',
      transactionId: '60012346',
      note: 'Held for review.',
    });
  });

  it('reports a decline, and no answer as unconfirmed', async () => {
    const declined = stored({
      transactionResponse: {
        responseCode: '2',
        errors: [
          { errorCode: '2', errorText: 'This transaction has been declined.' },
        ],
      },
      ...OK,
    });
    await expect(declined.net.chargeStored(renewal)).resolves.toMatchObject({
      status: 'declined',
    });
    const silent = stored(new Error('timeout'));
    await expect(silent.net.chargeStored(renewal)).rejects.toBeInstanceOf(
      PaymentUnconfirmedError,
    );
  });
});
