import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'fs';
import { BookingNotices } from '../adf/booking-notices';
import { AttemptLimiter } from '../auth/attempt-limiter';
import { SampleState } from '../common/sample-state';
import { Database } from '../db/database';
import { PRODUCTION_DATABASE } from '../db/database.module';
import { DbFacilities, DbHolidays } from '../facilities/db-facilities';
import { FacilityDirectory, HolidayCalendar } from '../facilities/facility';
import { MailModule } from '../mail/mail.module';
import { Sites, type SiteId } from '../site/sites';
import {
  AuthorizeNetGateway,
  type ApplePayIdentity,
  type AuthorizeNetAccount,
} from './authorize-net';
import { CatalogueSource } from './catalogue';
import { StaticCatalogue } from './catalogues';
import {
  DbCoupons,
  DbProducerCodes,
  DbProfiles,
  StaticDiscounts,
} from './db-order-data';
import { DbOrders } from './db-orders';
import {
  EMPTY_SEED,
  loadOrderSeed,
  MemoryCoupons,
  MemoryDiscounts,
  MemoryFacilities,
  MemoryHolidays,
  MemoryMemberships,
  MemoryOrders,
  MemoryProducerCodes,
  MemoryProfiles,
} from './memory-order-data';
import { OrderStore } from './order';
import { OrdersController } from './orders.controller';
import { ORDERING_AVAILABLE, OrdersService } from './orders.service';
import {
  FakePaymentGateway,
  NoPaymentGateway,
  PaymentGateway,
} from './payment';
import {
  CouponBook,
  DiscountRules,
  Memberships,
  OrderProfiles,
  ProducerCodes,
} from './sources';
import { NoMemberships, V2Memberships } from './v2-memberships';

const ORDER_SOURCES = 'ORDER_SOURCES';
const production = () => process.env.NODE_ENV === 'production';

/** Everything ordering reads and writes, chosen together by ORDER_DATA_DRIVER. */
interface OrderSources {
  available: boolean;
  facilities: FacilityDirectory;
  holidays: HolidayCalendar;
  profiles: OrderProfiles;
  coupons: CouponBook;
  producerCodes: ProducerCodes;
  memberships: Memberships;
  discounts: DiscountRules;
  orders: OrderStore;
}

function memorySources(
  seed = EMPTY_SEED,
  available = true,
  state = new SampleState(),
): OrderSources {
  return {
    available,
    facilities: new MemoryFacilities(seed),
    holidays: new MemoryHolidays(seed),
    profiles: new MemoryProfiles(seed, state),
    coupons: new MemoryCoupons(seed),
    producerCodes: new MemoryProducerCodes(seed),
    memberships: new MemoryMemberships(seed),
    discounts: new MemoryDiscounts(seed),
    orders: new MemoryOrders(),
  };
}

function databaseSources(
  config: ConfigService,
  database: Database,
): OrderSources {
  if (!database.available) {
    throw new Error('ORDER_DATA_DRIVER=database needs DB_HOST');
  }
  const logger = new Logger('Orders');
  const facilities = new DbFacilities(database);
  const coupons = new DbCoupons(database);
  const statusUrl = config.get<string>('MEMBERSHIP_STATUS_URL')?.trim();
  const memberships = statusUrl
    ? new V2Memberships(statusUrl)
    : new NoMemberships();
  if (!statusUrl) {
    logger.warn(
      'MEMBERSHIP_STATUS_URL is not set: memberships cannot be checked',
    );
  }
  if (!database.writable) {
    logger.warn(
      'The database is read-only (DB_WRITES is not on): orders are kept in memory and lost on restart',
    );
  }
  return {
    available: true,
    facilities,
    holidays: new DbHolidays(database),
    profiles: new DbProfiles(
      database,
      config.get<string>('BUSINESS_TIME_ZONE')?.trim() || 'America/New_York',
    ),
    coupons,
    producerCodes: new DbProducerCodes(database),
    memberships,
    discounts: new StaticDiscounts(),
    orders: database.writable
      ? new DbOrders(
          database,
          facilities,
          coupons,
          config.get<string>('BUSINESS_TIME_ZONE')?.trim() ||
            'America/New_York',
          (order) => {
            // The membership period's count just changed.
            if (memberships instanceof V2Memberships) {
              memberships.forget(order.accountId);
            }
          },
        )
      : new MemoryOrders(),
  };
}

/** Name on the wallet sheets, as the classic sites show it. */
const MERCHANT_NAMES: Record<SiteId, string> = {
  tts: 'Talent Testing Service, Inc.',
  ikms: 'I Know My Status',
};

/**
 * PAYMENT_PROVIDER=authorizenet. One Authorize.net account takes the money
 * for both sites, as on the classic sites. Cards need the three AUTHORIZENET_
 * keys; each wallet is offered only when its own settings are present.
 */
function authorizeNet(
  config: ConfigService,
  sites: Sites,
  orderDatabase: Database | null,
): AuthorizeNetGateway {
  const logger = new Logger('AuthorizeNet');
  const text = (key: string) => config.get<string>(key)?.trim() ?? '';
  const environment = text('AUTHORIZENET_ENVIRONMENT');
  if (environment !== 'sandbox' && environment !== 'production') {
    throw new Error('AUTHORIZENET_ENVIRONMENT must be sandbox or production');
  }
  const live =
    orderDatabase?.writable &&
    orderDatabase.name.toLowerCase() === PRODUCTION_DATABASE;
  if (environment === 'sandbox' && live) {
    throw new Error(
      'AUTHORIZENET_ENVIRONMENT=sandbox cannot be used while orders are written to the live database: nothing is charged, but the order would be recorded as paid',
    );
  }
  if (environment === 'production' && orderDatabase?.writable && !live) {
    logger.warn(
      `Real cards are charged, but orders are written to ${orderDatabase.name}, not the live database`,
    );
  }
  const apiLoginId = text('AUTHORIZENET_API_LOGIN_ID');
  const transactionKey = text('AUTHORIZENET_TRANSACTION_KEY');
  const clientKey = text('AUTHORIZENET_CLIENT_KEY');
  if (!apiLoginId || !transactionKey || !clientKey) {
    throw new Error(
      'PAYMENT_PROVIDER=authorizenet needs AUTHORIZENET_API_LOGIN_ID, AUTHORIZENET_TRANSACTION_KEY and AUTHORIZENET_CLIENT_KEY',
    );
  }

  const gatewayMerchantId = text('GOOGLE_PAY_GATEWAY_MERCHANT_ID');
  const googleMerchantId = text('GOOGLE_PAY_MERCHANT_ID');
  let googlePay: AuthorizeNetAccount['googlePay'];
  if (gatewayMerchantId) {
    if (environment === 'production' && !googleMerchantId) {
      throw new Error(
        'Google Pay in production needs GOOGLE_PAY_MERCHANT_ID as well as GOOGLE_PAY_GATEWAY_MERCHANT_ID',
      );
    }
    googlePay = {
      gatewayMerchantId,
      ...(googleMerchantId ? { merchantId: googleMerchantId } : {}),
    };
  } else {
    logger.warn(
      'GOOGLE_PAY_GATEWAY_MERCHANT_ID is not set: Google Pay is not offered',
    );
  }

  const appleMerchantId = text('APPLE_PAY_MERCHANT_ID');
  let identity: ApplePayIdentity | null = null;
  if (appleMerchantId) {
    const file = text('APPLE_PAY_CERTIFICATE_FILE');
    const keyFile = text('APPLE_PAY_KEY_FILE');
    if (!file) {
      throw new Error(
        'APPLE_PAY_MERCHANT_ID is set, so APPLE_PAY_CERTIFICATE_FILE is needed too',
      );
    }
    // A missing file stops the start, not the first customer's payment.
    identity = keyFile
      ? { cert: readFileSync(file, 'utf8'), key: readFileSync(keyFile, 'utf8') }
      : {
          pfx: readFileSync(file),
          passphrase: text('APPLE_PAY_CERTIFICATE_PASSWORD'),
        };
  } else {
    logger.warn('APPLE_PAY_MERCHANT_ID is not set: Apple Pay is not offered');
  }

  const account = (site: SiteId): AuthorizeNetAccount => {
    const origin = new URL(sites.get(site).origins[0]);
    // Apple only opens its sheet on a registered domain served over HTTPS.
    const applePay =
      identity && origin.protocol === 'https:'
        ? {
            merchantId: appleMerchantId,
            domain: origin.hostname,
            identity,
          }
        : undefined;
    if (identity && !applePay) {
      logger.warn(
        `Apple Pay is not offered on ${site}: ${origin.origin} is not HTTPS`,
      );
    }
    return {
      apiLoginId,
      transactionKey,
      clientKey,
      merchantName: MERCHANT_NAMES[site],
      ...(applePay ? { applePay } : {}),
      ...(googlePay ? { googlePay } : {}),
    };
  };
  logger.log(`Authorize.net ${environment}`);
  return new AuthorizeNetGateway(environment, {
    tts: account('tts'),
    ikms: account('ikms'),
  });
}

const pick = <K extends keyof OrderSources>(key: K) => ({
  inject: [ORDER_SOURCES],
  useFactory: (sources: OrderSources) => sources[key],
});

/**
 * ORDER_DATA_DRIVER picks where facilities, customer profiles, coupons,
 * producer codes, memberships and orders come from:
 *   database  the DPMSS database, and V2 for membership status
 *             (MEMBERSHIP_STATUS_URL). Needs DB_HOST. Orders are written to
 *             the database when DB_WRITES=on, kept in memory otherwise.
 *   memory    sample data from DEV_ORDER_DATA_FILE; orders are forgotten on
 *             restart (default outside production)
 *   none      ordering answers 503 (default in production)
 *
 * PAYMENT_PROVIDER: `authorizenet` (cards through Accept.js, Apple Pay and
 * Google Pay; see authorizeNet above), `fake` (no money moves; default outside production with
 * sample data) or `none` (default in production and with the database: only
 * orders with nothing to pay go through). The fake provider is refused
 * together with a writable database, because an order "paid" by a card that
 * was never charged would be a paid order in the real books.
 */
@Module({
  imports: [MailModule],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    BookingNotices,
    AttemptLimiter,
    { provide: CatalogueSource, useClass: StaticCatalogue },
    {
      provide: ORDER_SOURCES,
      inject: [ConfigService, Database, SampleState],
      useFactory: (
        config: ConfigService,
        database: Database,
        state: SampleState,
      ): OrderSources => {
        const driver =
          config.get<string>('ORDER_DATA_DRIVER')?.trim() ||
          (production() ? 'none' : 'memory');
        if (driver === 'none') return memorySources(EMPTY_SEED, false);
        if (driver === 'database') return databaseSources(config, database);
        if (driver === 'memory') {
          if (production()) {
            throw new Error(
              'ORDER_DATA_DRIVER=memory serves sample data and cannot run in production',
            );
          }
          return memorySources(
            loadOrderSeed(
              config.get<string>('DEV_ORDER_DATA_FILE')?.trim() ||
                'dev-order-data.json',
            ),
            true,
            state,
          );
        }
        throw new Error(`Unknown ORDER_DATA_DRIVER "${driver}"`);
      },
    },
    { provide: ORDERING_AVAILABLE, ...pick('available') },
    { provide: FacilityDirectory, ...pick('facilities') },
    { provide: HolidayCalendar, ...pick('holidays') },
    { provide: OrderProfiles, ...pick('profiles') },
    { provide: CouponBook, ...pick('coupons') },
    { provide: ProducerCodes, ...pick('producerCodes') },
    { provide: Memberships, ...pick('memberships') },
    { provide: DiscountRules, ...pick('discounts') },
    { provide: OrderStore, ...pick('orders') },
    {
      provide: PaymentGateway,
      inject: [ConfigService, Database, Sites],
      useFactory: (
        config: ConfigService,
        database: Database,
        sites: Sites,
      ): PaymentGateway => {
        const withDatabase =
          config.get<string>('ORDER_DATA_DRIVER')?.trim() === 'database';
        const provider =
          config.get<string>('PAYMENT_PROVIDER')?.trim() ||
          (production() || withDatabase ? 'none' : 'fake');
        if (provider === 'none') return new NoPaymentGateway();
        if (provider === 'fake') {
          if (production()) {
            throw new Error(
              'PAYMENT_PROVIDER=fake takes no money and cannot run in production',
            );
          }
          if (withDatabase && database.writable) {
            throw new Error(
              'PAYMENT_PROVIDER=fake cannot be used while orders are written to the database: nothing is charged, but the order would be recorded as paid',
            );
          }
          return new FakePaymentGateway();
        }
        if (provider === 'authorizenet') {
          return authorizeNet(config, sites, withDatabase ? database : null);
        }
        throw new Error(`Unknown PAYMENT_PROVIDER "${provider}"`);
      },
    },
  ],
  // The dashboard shows the same membership status as the order form.
  // Producers pay for testing credits through the same gateway as orders.
  exports: [Memberships, OrderProfiles, PaymentGateway],
})
export class OrdersModule {}
