import { Logger } from '@nestjs/common';
import { SITE_ORDER_TYPE } from '../accounts/db-account-directory';
import {
  classicDate,
  fromClassicDateTime,
  toClassicDate,
  toClassicDateTime,
} from '../db/classic-dates';
import type { Database } from '../db/database';
import { classicBranch } from '../facilities/classic-facility-rules';
import type { DbFacilities } from '../facilities/db-facilities';
import type { Region } from '../facilities/facility';
import type { SiteId } from '../site/sites';
import { itemsFromLabRows, labRows } from './classic-lab-rows';
import { codeGroups, medicalFlags, type DbCoupons } from './db-order-data';
import { OrderStore, type NewOrder, type Order } from './order';
import type { QuoteLine } from './pricing';

/** Classic ct.servicefop: how an order was paid. */
const FOP = { cash: 1, card: 2, producerCode: 6, membership: 12 } as const;
/** Classic ct.status of an order whose payment is under review. */
const STATUS_HELD = 4;
/** How long an order placed here is remembered in full (repeat submits, the confirmation page). */
const RECENT_MS = 24 * 60 * 60_000;
const HISTORY_ROWS = 25;

const dollars = (cents: number) => Math.round(cents) / 100;
const cents = (amount: number | null) => Math.round((amount ?? 0) * 100);
const cardLetter = (brand?: string) => {
  const letter = (brand ?? '').trim().charAt(0).toUpperCase();
  return ['V', 'M', 'A', 'D'].includes(letter) ? letter : '-';
};
const CARD_NAMES: Record<string, string> = {
  V: 'Visa',
  M: 'Mastercard',
  A: 'American Express',
  D: 'Discover',
};

interface OrderRow {
  idct: number;
  datetimeq: string | null;
  idctfac: number | null;
  status: number | null;
  serviceamount: number | null;
  servicefop: number | null;
  servicetran: string | null;
  visitdate: string | null;
  shippingmethod: number | null;
  authdig: number | null;
  authcc: string | null;
  servicecurrency: string | null;
  gsp: number | null;
  referralCode: string | null;
}

const ORDER_COLUMNS = `c.idct, c.datetimeq, c.idctfac, c.status, c.serviceamount, c.servicefop,
  c.servicetran, c.visitdate, c.shippingmethod, c.authdig, c.authcc, c.servicecurrency, c.gsp,
  CASE WHEN c.ikmsrefperc > 0 THEN (SELECT a.ikmsrefcode FROM dp d JOIN dp a ON a.iddp = d.ttsambassador
    WHERE d.iddp = c.iddp AND d.ttsambassador <> 0) END AS referralCode`;

/**
 * Orders in the classic tables, written the way requestproc.asp writes them
 * so the lab, V2 and finance see a website order like any other:
 *
 *   ct                      the order
 *   ctadd                   list price and each discount
 *   cttest, cttp            what the lab runs and which tubes are collected
 *   ctacceptlog             the consent (TTS)
 *   ttscoupon, ttspc        coupon count, producer code spent
 *   membership_period_cts   the order counted against a membership period
 *   ct.ikmsrefperc          the share credited to the customer's ambassador (IKMS)
 *   pending_txn             a payment held for review
 *
 * All of it happens in one transaction: an order is either complete or not
 * there at all. A producer code that someone else spent in the meantime
 * fails the transaction.
 *
 *   ct.attachmentfolder     att{D}{M}{YYYY}{H}{m}{s}_{idct}, as requestproc.asp names it
 *
 * The drawing facility's emails are sent after the order by BookingNotices.
 * Not done here, and still done only by DPMSS: the collection packet, consent
 * and receipt PDFs, the return shipping label and the fax to the facility.
 */
export function attachmentFolder(
  idct: number,
  timeZone: string,
  now = new Date(),
) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((x) => [x.type, String(Number(x.value))]),
  );
  // VBScript Day(), Month(), Hour()... are not zero padded.
  return `att${p.day}${p.month}${p.year}${p.hour}${p.minute}${p.second}_${idct}`;
}
export class DbOrders extends OrderStore {
  private readonly logger = new Logger('Orders');
  /** Orders placed by this process, by idempotency key and by id. */
  private readonly recent = new Map<string, { at: number; order: Order }>();

  constructor(
    private readonly db: Database,
    private readonly facilities: DbFacilities,
    private readonly coupons: DbCoupons,
    private readonly timeZone: string,
    /** Told about each order once it is saved. */
    private readonly placed: (order: Order) => void = () => undefined,
  ) {
    super();
  }

  async create(order: NewOrder): Promise<Order> {
    const region: Region = order.currency === 'EUR' ? 'eu' : 'us';
    const code = order.producerCode ? codeGroups(order.producerCode) : null;
    if (order.producerCode && !code) throw new Error('Malformed producer code');
    const couponId = order.couponCode
      ? await this.coupons.idOf(order.couponCode)
      : null;
    if (order.couponCode && couponId === null) {
      throw new Error('The coupon on the order no longer exists');
    }
    const held = order.status === 'held';
    const member = order.membershipPeriodId !== undefined;

    const id = await this.db.write(async (tx) => {
      const [person] = await tx.query<{
        firstname: string | null;
        lastname: string | null;
        gender: string | number | null;
      }>('SELECT firstname, lastname, gender FROM dp WHERE iddp = @id', {
        id: order.accountId,
      });
      const flags = await medicalFlags(tx, order.accountId);
      if (!person || !flags) throw new Error('The account no longer exists');
      const lab = labRows({
        site: order.site,
        region,
        itemIds: order.itemIds,
        flags,
        gender: person.gender === null ? null : String(person.gender),
        facilityId: order.facility.id,
      });
      if (lab.panels.length + lab.tests.length === 0) {
        throw new Error('The order has nothing for the lab to run');
      }

      // How it was paid, as the classic pages record it.
      let fop: number = FOP.card;
      let transaction = order.payment?.transactionId ?? '';
      let amount = dollars(order.totalCents);
      if (code) {
        fop = FOP.producerCode;
        transaction = code.join(' ');
        // A code order is recorded at what the producer paid for the code.
        amount = dollars(order.producerCodeValueCents ?? 0);
      } else if (member) {
        fop = FOP.membership;
      } else if (order.totalCents === 0) {
        // Nothing to charge, e.g. a 100% coupon (requestproc_eu.asp 600-608).
        fop = FOP.cash;
        transaction = order.couponCode ? `COUPON100-${order.couponCode}` : '';
      }
      const last4 = /^\d{4}$/.test(order.payment?.cardLast4 ?? '')
        ? Number(order.payment?.cardLast4)
        : null;

      // Classic IKMS requestproc.asp 1215: the ambassador earns 2% of the first
      // referred order and 0.5% of the ones after it.
      let referralPercent = 0;
      if (order.referralCode) {
        const earlier = await tx.query(
          `SELECT TOP 1 idct FROM ct
           WHERE iddp = @iddp AND todelete = 0 AND refund = 0 AND ikmsrefperc = 2`,
          { iddp: order.accountId },
        );
        referralPercent = earlier.length === 0 ? 2 : 0.5;
      }

      const [{ idct }] = await tx.query<{ idct: number }>(
        `INSERT INTO ct (panelselected, gsp, pa_iduser, usernameq, datetimeq, iddp,
                         serviceamount, servicefop, servicetran, status, idctfac, visitdate,
                         idbranch, serviceaccount, shippingmethod, authdig, authacc, authcc,
                         authfname, authlname, idttscoupon, cttype, servicecurrency,
                         ikmsrefperc)
         VALUES (0, @gsp, 0, 'WebSite',
                 CONVERT(varchar(10), GETDATE(), 101) + ' ' + CONVERT(varchar(8), GETDATE(), 108),
                 @iddp, @amount, @fop, @transaction, @status, @facility, @visit,
                 @branch, @account, @shipping, @last4, @authacc, @authcc,
                 @firstName, @lastName, @coupon, @cttype, @currency,
                 @referralPercent);
         SELECT CAST(SCOPE_IDENTITY() AS int) AS idct;`,
        {
          gsp: lab.gsp,
          iddp: order.accountId,
          amount,
          fop,
          transaction: transaction.slice(0, 100),
          status: held ? STATUS_HELD : 0,
          facility: order.facility.id,
          visit: toClassicDate(order.visitDate),
          branch: classicBranch(order.facility.id, region),
          account: region === 'eu' ? 3 : 1,
          shipping: order.shippingMethod === 'saturday-delivery' ? 2 : 0,
          last4,
          // The classic code path leaves the card columns empty.
          authacc: code ? null : 0,
          authcc: code ? null : cardLetter(order.payment?.cardBrand),
          // The name on the card or wallet when one paid, as classic does.
          firstName: code
            ? null
            : (order.payment?.payerFirstName ?? person.firstname ?? '').slice(
                0,
                100,
              ),
          lastName: code
            ? null
            : (order.payment?.payerLastName ?? person.lastname ?? '').slice(
                0,
                100,
              ),
          coupon: couponId ?? 0,
          cttype: SITE_ORDER_TYPE[order.site],
          currency: order.currency,
          referralPercent,
        },
      );

      const line = (type: 'L' | '-', value: number, description: string) =>
        tx.execute(
          'INSERT INTO ctadd (idct, type, amount, description) VALUES (@idct, @type, @amount, @description)',
          {
            idct,
            type,
            amount: value,
            description: description.slice(0, 1000),
          },
        );
      if (code) {
        await line('L', amount, 'List Price');
        const spent = await tx.execute(
          `UPDATE ttspc SET status = 1, idct = @idct
           WHERE code1 = @a AND code2 = @b AND code3 = @c AND code4 = @d AND status = 0`,
          { idct, a: code[0], b: code[1], c: code[2], d: code[3] },
        );
        if (spent !== 1) throw new Error('The producer code was already used');
      } else {
        await line('L', dollars(order.listCents), 'List Price');
        for (const discount of order.lines.filter(
          (each) => each.kind === 'discount',
        )) {
          let description = discount.label;
          if (discount.id === 'coupon' && order.couponCode) {
            description = `Coupon Code ${order.couponCode} - Discount on testing charge`;
          } else if (discount.id === 'membership' && member) {
            const [period] = await tx.query<{
              membership_id: number;
              shipping_included: boolean | null;
              name: string;
            }>(
              `SELECT mp.membership_id, mp.shipping_included, p.name
               FROM membership_periods mp
               JOIN memberships m ON m.id = mp.membership_id
               JOIN plans p ON p.id = m.plan_id
               WHERE mp.id = @period AND m.iddp = @iddp`,
              {
                period: order.membershipPeriodId as number,
                iddp: order.accountId,
              },
            );
            if (!period) throw new Error('The membership period is not theirs');
            description =
              `Membership Coverage - ${period.name} - testing covered` +
              `${period.shipping_included ? ' and shipping covered' : ''} ` +
              `(Membership #${period.membership_id}, Period #${order.membershipPeriodId})`;
          }
          await line('-', dollars(-discount.amountCents), description);
        }
      }
      if (member) {
        await tx.execute(
          `INSERT INTO membership_period_cts (membership_period_id, idct, created_username)
           VALUES (@period, @idct, N'WebSite')`,
          { period: order.membershipPeriodId as number, idct },
        );
      }
      // A held payment may still be refused, so, like the classic flow, the
      // coupon is only counted once the order is confirmed.
      if (couponId !== null && !held) {
        await tx.execute(
          'UPDATE ttscoupon SET redemption_count = ISNULL(redemption_count, 0) + 1 WHERE idttscoupon = @id',
          { id: couponId },
        );
      }
      if (held && order.payment) {
        // What finance looks for on the provider's list: our invoice number,
        // and the same with the site in front as the request id.
        const invoice = order.payment.reference ?? `CT-${idct}`;
        const reference = `${order.site.toUpperCase()}${invoice}`.slice(0, 20);
        await tx.execute(
          `INSERT INTO pending_txn (idct, iddp, amount, refid, invoice_num, transid, response_code,
                                    status, card_last4, card_type, auth_firstname, auth_lastname)
           VALUES (@idct, @iddp, @amount, @reference, @invoice, @transaction, '4',
                   'PENDING_REVIEW', @last4, @card, @firstName, @lastName)`,
          {
            idct,
            iddp: order.accountId,
            amount,
            reference,
            invoice: invoice.slice(0, 20),
            transaction: order.payment.transactionId.slice(0, 50),
            last4: order.payment.cardLast4 ?? null,
            card: cardLetter(order.payment.cardBrand),
            firstName: (
              order.payment.payerFirstName ??
              person.firstname ??
              ''
            ).slice(0, 100),
            lastName: (
              order.payment.payerLastName ??
              person.lastname ??
              ''
            ).slice(0, 100),
          },
        );
      }
      if (order.site === 'tts') {
        // The consent for testing; idctaccept is the agent allowed to see results.
        await tx.execute(
          `INSERT INTO ctacceptlog (iddp, idctaccept, username, ctacceptlogdatetime, idct)
           VALUES (@iddp, @agent, 'Talent', @at, @idct)`,
          {
            iddp: order.accountId,
            agent: order.agentId ?? 0,
            at: toClassicDateTime(new Date(order.consentAt), this.timeZone),
            idct,
          },
        );
      }
      for (const idpanel of lab.panels) {
        await tx.execute(
          'INSERT INTO cttest (idct, idpanel) VALUES (@idct, @idpanel)',
          { idct, idpanel },
        );
      }
      for (const idtest of lab.tests) {
        await tx.execute(
          'INSERT INTO cttest (idct, idtest) VALUES (@idct, @idtest)',
          { idct, idtest },
        );
      }
      for (const tube of lab.tubes) {
        await tx.execute(
          'INSERT INTO cttp (idct, idtp, amount) VALUES (@idct, @idtp, @amount)',
          { idct, ...tube },
        );
      }
      return idct;
    });

    // requestproc.asp gives every order its attachments folder; the internal back office
    // uploads the collection packet into it. Done after the commit and
    // best-effort: the order stands even if this login may not UPDATE ct
    // (DPMSS then names the folder itself, as it does today).
    await this.db
      .write((tx) =>
        tx.execute(
          'UPDATE ct SET attachmentfolder = @folder WHERE idct = @idct',
          { idct: id, folder: attachmentFolder(id, this.timeZone) },
        ),
      )
      .catch((error: unknown) =>
        this.logger.warn(
          `CT-${id} attachment folder not set: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );

    const created: Order = { ...order, id };
    this.remember(created);
    this.placed(created);
    this.logger.log(
      `Order CT-${id} saved for account ${order.accountId} (${order.site})`,
    );
    return created;
  }

  private remember(order: Order): void {
    const entry = { at: Date.now(), order };
    this.recent.set(this.keyOf(order.site, order.accountId, order.id), entry);
    this.recent.set(
      this.keyOf(order.site, order.accountId, order.idempotencyKey),
      entry,
    );
    for (const [key, value] of this.recent) {
      if (Date.now() - value.at > RECENT_MS) this.recent.delete(key);
    }
  }

  private keyOf(site: SiteId, accountId: number, ref: string | number) {
    return `${site}:${accountId}:${ref}`;
  }

  private remembered(
    site: SiteId,
    accountId: number,
    ref: string | number,
  ): Order | null {
    const hit = this.recent.get(this.keyOf(site, accountId, ref));
    return hit && Date.now() - hit.at <= RECENT_MS ? hit.order : null;
  }

  /**
   * The order table has nowhere to keep the browser's key, so a repeated
   * submit is recognised for as long as this process remembers the order.
   */
  findByKey(
    site: SiteId,
    accountId: number,
    idempotencyKey: string,
  ): Promise<Order | null> {
    return Promise.resolve(this.remembered(site, accountId, idempotencyKey));
  }

  async get(
    site: SiteId,
    accountId: number,
    id: number,
  ): Promise<Order | null> {
    const recent = this.remembered(site, accountId, id);
    if (recent) return recent;
    if (!Number.isInteger(id) || id <= 0) return null;
    const [row] = await this.db.query<OrderRow>(
      `SELECT ${ORDER_COLUMNS} FROM ct c
       WHERE c.idct = @id AND c.iddp = @iddp AND c.todelete = 0
         AND c.cttype = @cttype AND c.usernameq = 'WebSite'`,
      { id, iddp: accountId, cttype: SITE_ORDER_TYPE[site] },
    );
    return row ? (await this.build(site, accountId, [row]))[0] : null;
  }

  /** Orders placed online on this site, newest first. */
  async list(site: SiteId, accountId: number): Promise<Order[]> {
    const rows = await this.db.query<OrderRow>(
      `SELECT TOP ${HISTORY_ROWS} ${ORDER_COLUMNS} FROM ct c
       WHERE c.iddp = @iddp AND c.todelete = 0 AND c.cttype = @cttype
         AND c.usernameq = 'WebSite'
       ORDER BY c.idct DESC`,
      { iddp: accountId, cttype: SITE_ORDER_TYPE[site] },
    );
    return this.build(site, accountId, rows);
  }

  /**
   * An order as far as the tables can tell it. They keep the list price and
   * the discounts, not a price per test, so an order read back shows those
   * lines.
   */
  private async build(
    site: SiteId,
    accountId: number,
    rows: OrderRow[],
  ): Promise<Order[]> {
    if (rows.length === 0) return [];
    // Ids come from the query above, so they are safe to list.
    const ids = rows.map((row) => Number(row.idct)).join(', ');
    const [adds, tests, facilities] = await Promise.all([
      this.db.query<{
        idct: number;
        type: string | null;
        amount: number | null;
        description: string | null;
      }>(
        `SELECT idct, type, amount, description FROM ctadd WHERE idct IN (${ids}) ORDER BY idctadd`,
      ),
      this.db.query<{
        idct: number;
        idpanel: number | null;
        idtest: number | null;
      }>(`SELECT idct, idpanel, idtest FROM cttest WHERE idct IN (${ids})`),
      this.facilities.everywhere(),
    ]);
    return rows.map((row): Order => {
      const currency = row.servicecurrency === 'EUR' ? 'EUR' : 'USD';
      const fop = row.servicefop ?? 0;
      const mine = adds.filter((add) => add.idct === row.idct);
      const list = mine.find((add) => add.type === 'L');
      const lines: QuoteLine[] = [];
      if (list) {
        lines.push({
          kind: 'item',
          id: 'list',
          label: 'List Price',
          amountCents: cents(list.amount),
        });
      }
      for (const add of mine.filter((each) => each.type === '-')) {
        lines.push({
          kind: 'discount',
          id: 'discount',
          label: (add.description ?? 'Discount').trim(),
          amountCents: -cents(add.amount),
        });
      }
      const code = fop === FOP.producerCode;
      if (code && list) {
        lines.push({
          kind: 'discount',
          id: 'producer-code',
          label: `Producer code ending ${(row.servicetran ?? '').slice(-4)}`,
          amountCents: -cents(list.amount),
        });
      }
      const totalCents = code ? 0 : cents(row.serviceamount);
      const facility = facilities.find((each) => each.id === row.idctfac);
      const placed =
        fromClassicDateTime(row.datetimeq, this.timeZone) ?? new Date(0);
      const letter = (row.authcc ?? '').trim().toUpperCase();
      return {
        id: row.idct,
        site,
        accountId,
        placedAt: placed.toISOString(),
        status: row.status === STATUS_HELD ? 'held' : 'confirmed',
        facility: {
          id: row.idctfac ?? 0,
          name: facility?.name ?? 'Drawing facility',
          addressLines: facility?.addressLines ?? [],
          city: facility?.city ?? '',
          state: facility?.state ?? '',
          postalCode: facility?.postalCode ?? '',
          country: facility?.country ?? '',
          phone: facility?.phone ?? '',
          ...(facility?.hours ? { hours: facility.hours } : {}),
          drawFeeCents: facility?.drawFeeCents ?? 0,
          ...(facility?.appointment
            ? { appointment: facility.appointment }
            : {}),
        },
        visitDate: classicDate(row.visitdate) ?? '',
        itemIds: itemsFromLabRows(
          tests.filter((test) => test.idct === row.idct),
          row.gsp ?? 0,
        ),
        shippingMethod:
          facility?.shipping === undefined
            ? null
            : row.shippingmethod === 2
              ? 'saturday-delivery'
              : 'next-business-day',
        currency,
        lines,
        listCents: list ? cents(list.amount) : totalCents,
        totalCents,
        settlement: code
          ? 'producer-code'
          : fop === FOP.membership
            ? 'membership'
            : totalCents > 0
              ? 'card'
              : 'none',
        ...(fop === FOP.card && row.servicetran
          ? {
              payment: {
                transactionId: row.servicetran,
                ...(CARD_NAMES[letter]
                  ? { cardBrand: CARD_NAMES[letter] }
                  : {}),
                ...(row.authdig !== null
                  ? { cardLast4: String(row.authdig).padStart(4, '0') }
                  : {}),
              },
            }
          : {}),
        ...(code
          ? { producerCode: (row.servicetran ?? '').replace(/\s/g, '') }
          : {}),
        ...(row.referralCode ? { referralCode: row.referralCode.trim() } : {}),
        consentAt: placed.toISOString(),
        reminderDays: 0,
        agentId: null,
        idempotencyKey: '',
      };
    });
  }
}
