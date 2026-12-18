import type { IsoDate } from '../common/dates';
import {
  unicode,
  type Database,
  type Queryable,
  type SqlParams,
} from '../db/database';
import type { StoredCardRef } from '../orders/payment';
import {
  BillingSource,
  type BillingCard,
  type BillingPayment,
  type BillingPlan,
  type BillingTerms,
  type CancelReason,
  type ChargeableCard,
  type MembershipRecord,
  type MembershipRecordStatus,
  type RetryTarget,
  type TakenCharge,
  type TermsContext,
} from './billing';

/*
 * Billing in the DPMSS database, read and written with the classic page's own
 * statements (membership.asp on the TTS site; the comments give its line
 * numbers), always with parameters and always for one person. The membership
 * tables are V2's (v2-backend/_schemas/memberships.schema.sql; the newer copy
 * beside the classic page has the review statuses).
 *
 * payment_methods.customer_profile_id and payment_profile_id are the keys to
 * a stored card at the payment processor. They are read only to charge the
 * card or to add another to the same profile, and never returned by a method
 * that feeds a response.
 *
 * Rules the tables enforce, which the statements here are shaped by:
 *   - one membership that is not canceled per person;
 *   - one default card among a person's active cards, and a member always
 *     has one (a trigger): the default moves in ONE update, never two;
 *   - one successful payment attempt per period.
 */

/** Dates leave SQL as 'YYYY-MM-DD' text, so no time zone can move them. */
const day = (column: string, as: string) =>
  `CONVERT(char(10), ${column}, 23) AS ${as}`;

const cents = (amount: unknown) => Math.round(Number(amount ?? 0) * 100);

const STATUSES: MembershipRecordStatus[] = [
  'active',
  'past_due',
  'pending_cancel',
  'pending_payment',
];

/** A charge held for review by the processor (written by the classic pages). */
const IN_REVIEW = `CASE WHEN EXISTS (
    SELECT 1 FROM payment_attempts held
    WHERE held.membership_period_id = mp.id AND held.status = 'pending_review'
  ) THEN 1 ELSE 0 END`;

interface MembershipRow {
  id: number;
  status: string;
  planName: string;
  price: number;
  shipping: boolean;
  startedOn: string;
  endsOn: string | null;
  cancelReason: string | null;
}

interface PeriodRow {
  periodEnd: string;
  paymentStatus: string;
  amount: number;
  inReview: number;
}

interface PaymentRow extends PeriodRow {
  periodStart: string;
  planName: string;
  paidOn: string | null;
  brand: string | null;
  last4: string | null;
}

const PAYMENT_STATUSES = ['paid', 'pending', 'failed', 'refunded'] as const;

const dollars = (amountCents: number) => (amountCents / 100).toFixed(2);

/** Runs an insert and returns the id the table gave the new row. */
const identity = async (tx: Queryable, sql: string, params: SqlParams) => {
  const [row] = await tx.query<{ id: number }>(
    `${sql}; SELECT CAST(SCOPE_IDENTITY() AS int) AS id;`,
    params,
  );
  if (!row?.id) throw new Error('The insert returned no id');
  return row.id;
};

/**
 * A charge held for review goes on finance's queue, as the classic page files
 * it (membership.asp 901). The request and answer are summaries: the merchant
 * keys and the stored card's ids are never written there.
 */
async function fileForReview(
  tx: Queryable,
  accountId: number,
  attemptId: number,
  charge: TakenCharge,
  kind: 'MEMBERSHIP_JOIN' | 'MEMBERSHIP_RENEWAL',
): Promise<void> {
  const note = charge.note ?? 'The payment is being held for review.';
  await tx.execute(
    `INSERT INTO pending_txn (iddp, amount, refid, invoice_num, transid, response_code,
                              gateway_status, status, card_last4, card_type,
                              auth_firstname, auth_lastname, gateway_request,
                              gateway_response, entity_type, payment_attempt_id,
                              source_site, transaction_type)
     VALUES (@iddp, @amount, @refId, @invoice, @transaction, '4', @gatewayStatus,
             'PENDING_REVIEW', @last4, @card, @firstName, @lastName, @request,
             @response, 'MEMBERSHIP', @attemptId, @site, @kind)`,
    {
      iddp: accountId,
      amount: dollars(charge.amountCents),
      refId: charge.refId.slice(0, 20),
      invoice: charge.invoice.slice(0, 20),
      transaction: charge.transactionId.slice(0, 50),
      gatewayStatus: note.slice(0, 50),
      last4: charge.card.last4,
      card: charge.card.brand.slice(0, 20),
      firstName: charge.payer.firstName.slice(0, 100),
      lastName: charge.payer.lastName.slice(0, 100),
      request: unicode(
        JSON.stringify({
          transactionType: 'authCaptureTransaction',
          amount: dollars(charge.amountCents),
          invoiceNumber: charge.invoice,
          refId: charge.refId,
        }),
      ),
      response: unicode(
        JSON.stringify({
          responseCode: '4',
          transId: charge.transactionId,
          description: note,
        }),
      ),
      attemptId,
      site: charge.site.toUpperCase(),
      kind,
    },
  );
}

/** The attempt's row: plain when approved, with the review details when held. */
const attemptParams = (charge: TakenCharge) => ({
  username: unicode(charge.username),
  cardId: charge.card.id,
  status: charge.status === 'held' ? 'pending_review' : 'succeeded',
  transaction: unicode(charge.transactionId.slice(0, 100)),
  responseCode: charge.status === 'held' ? '4' : null,
  description:
    charge.status === 'held'
      ? unicode(
          (charge.note ?? 'The payment is being held for review.').slice(
            0,
            255,
          ),
        )
      : null,
  invoice: charge.status === 'held' ? unicode(charge.invoice) : null,
  refId: charge.status === 'held' ? unicode(charge.refId) : null,
});

export class DbBilling extends BillingSource {
  readonly available = true;

  constructor(private readonly db: Database) {
    super();
  }

  get writable(): boolean {
    return this.db.writable;
  }

  /** membership.asp 1203-1219. */
  async terms(accountId: number): Promise<BillingTerms | null> {
    const [version] = await this.db.query<{ id: number; content: string }>(
      `SELECT TOP 1 id, content FROM terms_versions
       WHERE expiration_date IS NULL ORDER BY effective_date DESC`,
    );
    if (!version) return null;
    const accepted = await this.db.query(
      `SELECT TOP 1 id FROM terms_acceptances
       WHERE iddp = @accountId AND terms_version_id = @versionId`,
      { accountId, versionId: version.id },
    );
    return {
      versionId: version.id,
      content: version.content ?? '',
      accepted: accepted.length > 0,
    };
  }

  /** membership.asp 360-404. The row is the legal record: it is never changed. */
  async acceptTerms(
    accountId: number,
    versionId: number,
    context: TermsContext,
    ip: string | null,
    username: string,
  ): Promise<void> {
    const params = { accountId, versionId };
    const insert = () =>
      this.db.write((tx) =>
        tx.execute(
          `INSERT INTO terms_acceptances (iddp, terms_version_id, acceptance_context,
                                          ip_address, created_username)
           SELECT @accountId, @versionId, @context, @ip, @username
           WHERE NOT EXISTS (SELECT 1 FROM terms_acceptances
                             WHERE iddp = @accountId AND terms_version_id = @versionId)`,
          {
            ...params,
            context: unicode(context),
            ip: ip ? unicode(ip.slice(0, 45)) : null,
            username: unicode(username),
          },
        ),
      );
    try {
      await insert();
    } catch (error) {
      // Two clicks at once: the unique index refuses the second, and the
      // first one's row is the agreement.
      const there = await this.db.query(
        `SELECT TOP 1 id FROM terms_acceptances
         WHERE iddp = @accountId AND terms_version_id = @versionId`,
        params,
      );
      if (there.length === 0) throw error;
    }
  }

  /** membership.asp 1197. */
  async cancelReasons(): Promise<CancelReason[]> {
    const rows = await this.db.query<{
      id: number;
      description: string;
      freeText: boolean;
    }>(
      `SELECT id, description, has_free_text AS [freeText] FROM cancel_reasons
       WHERE active = 1 AND is_system = 0 ORDER BY id`,
    );
    return rows.map((row) => ({
      id: row.id,
      description: row.description,
      freeText: !!row.freeText,
    }));
  }

  /** membership.asp 720. */
  async defaultCard(accountId: number): Promise<ChargeableCard | null> {
    const [row] = await this.db.query<{
      id: number;
      brand: string | null;
      last4: string;
      customerProfileId: string;
      paymentProfileId: string;
    }>(
      `SELECT TOP 1 id, cc_type AS brand, cc_last_4 AS last4,
              customer_profile_id AS customerProfileId,
              payment_profile_id AS paymentProfileId
       FROM payment_methods
       WHERE iddp = @accountId AND active = 1 AND is_default = 1`,
      { accountId },
    );
    if (!row) return null;
    return {
      id: row.id,
      brand: row.brand?.trim() || 'Card',
      last4: row.last4,
      ref: {
        customerProfileId: row.customerProfileId,
        paymentProfileId: row.paymentProfileId,
      },
    };
  }

  /** membership.asp 615: removed cards count, the profile outlives them. */
  async customerProfileId(accountId: number): Promise<string | null> {
    const [row] = await this.db.query<{ id: string | null }>(
      `SELECT TOP 1 customer_profile_id AS id FROM payment_methods
       WHERE iddp = @accountId ORDER BY id DESC`,
      { accountId },
    );
    return row?.id?.trim() || null;
  }

  /**
   * membership.asp 671-680. A card the provider already had on the profile
   * (removed here earlier, or added again) comes back as its old row, as V2
   * does, instead of a second row for one card.
   */
  async addCard(
    accountId: number,
    card: { ref: StoredCardRef; brand: string | null; last4: string },
    username: string,
  ): Promise<BillingCard> {
    const id = await this.db.write(async (tx) => {
      const [existing] = await tx.query<{ id: number; active: boolean }>(
        `SELECT TOP 1 id, active FROM payment_methods
         WHERE iddp = @accountId AND payment_profile_id = @paymentProfileId
         ORDER BY id DESC`,
        { accountId, paymentProfileId: unicode(card.ref.paymentProfileId) },
      );
      const hasDefault =
        (
          await tx.query(
            `SELECT TOP 1 id FROM payment_methods
             WHERE iddp = @accountId AND active = 1 AND is_default = 1`,
            { accountId },
          )
        ).length > 0;
      if (existing) {
        await tx.execute(
          `UPDATE payment_methods
           SET active = 1, cc_last_4 = @last4, cc_type = @brand,
               is_default = CASE WHEN is_default = 1 AND active = 1 THEN 1
                                 ELSE @makeDefault END,
               updated_date = SYSUTCDATETIME(), updated_username = @username
           WHERE id = @id AND iddp = @accountId`,
          {
            id: existing.id,
            accountId,
            last4: card.last4,
            brand: card.brand ? unicode(card.brand.slice(0, 50)) : null,
            makeDefault: hasDefault ? 0 : 1,
            username: unicode(username),
          },
        );
        return existing.id;
      }
      return identity(
        tx,
        `INSERT INTO payment_methods (iddp, customer_profile_id, payment_profile_id,
                                      cc_last_4, cc_type, is_default, active,
                                      created_username)
         VALUES (@accountId, @customerProfileId, @paymentProfileId, @last4, @brand,
                 @makeDefault, 1, @username)`,
        {
          accountId,
          customerProfileId: unicode(card.ref.customerProfileId),
          paymentProfileId: unicode(card.ref.paymentProfileId),
          last4: card.last4,
          brand: card.brand ? unicode(card.brand.slice(0, 50)) : null,
          makeDefault: hasDefault ? 0 : 1,
          username: unicode(username),
        },
      );
    });
    const saved = (await this.cards(accountId)).find((each) => each.id === id);
    if (!saved) throw new Error('The saved card was not found again');
    return saved;
  }

  /** membership.asp 492-507: one statement moves the default. */
  async setDefaultCard(
    accountId: number,
    cardId: number,
    username: string,
  ): Promise<boolean> {
    return this.db.write(async (tx) => {
      const found = await tx.query(
        `SELECT id FROM payment_methods
         WHERE id = @cardId AND iddp = @accountId AND active = 1`,
        { cardId, accountId },
      );
      if (found.length === 0) return false;
      await tx.execute(
        `UPDATE payment_methods
         SET is_default = CASE WHEN id = @cardId THEN 1 ELSE 0 END,
             updated_date = SYSUTCDATETIME(), updated_username = @username
         WHERE iddp = @accountId AND active = 1`,
        { cardId, accountId, username: unicode(username) },
      );
      return true;
    });
  }

  /** membership.asp 528-567. */
  async removeCard(
    accountId: number,
    cardId: number,
    username: string,
  ): Promise<'removed' | 'not-found' | 'only-card'> {
    return this.db.write(async (tx) => {
      const [card] = await tx.query<{ isDefault: boolean }>(
        `SELECT is_default AS isDefault FROM payment_methods
         WHERE id = @cardId AND iddp = @accountId AND active = 1`,
        { cardId, accountId },
      );
      if (!card) return 'not-found';
      // Removing the default promotes the newest other card in its place.
      let promoteId = 0;
      if (card.isDefault) {
        const [next] = await tx.query<{ id: number }>(
          `SELECT TOP 1 id FROM payment_methods
           WHERE iddp = @accountId AND active = 1 AND id <> @cardId
           ORDER BY id DESC`,
          { accountId, cardId },
        );
        promoteId = next?.id ?? 0;
        const member = await tx.query(
          `SELECT TOP 1 id FROM memberships
           WHERE iddp = @accountId AND status <> 'canceled'`,
          { accountId },
        );
        if (member.length > 0 && promoteId === 0) return 'only-card';
      }
      await tx.execute(
        `UPDATE payment_methods
         SET active = CASE WHEN id = @cardId THEN 0 ELSE active END,
             is_default = CASE WHEN id = @cardId THEN 0
                               WHEN id = @promoteId THEN 1
                               ELSE is_default END,
             updated_date = SYSUTCDATETIME(), updated_username = @username
         WHERE iddp = @accountId AND active = 1 AND id IN (@cardId, @promoteId)`,
        { cardId, promoteId, accountId, username: unicode(username) },
      );
      return 'removed';
    });
  }

  /** membership.asp 776-813 (approved) and 865-903 (held for review). */
  async join(
    accountId: number,
    planId: number,
    charge: TakenCharge,
    today: IsoDate,
  ): Promise<void> {
    const held = charge.status === 'held';
    await this.db.write(async (tx) => {
      const membershipId = await identity(
        tx,
        `INSERT INTO memberships (iddp, plan_id, status, start_date, created_username)
         VALUES (@accountId, @planId, @status, @today, @username)`,
        {
          accountId,
          planId,
          status: held ? 'pending_payment' : 'active',
          today,
          username: unicode(charge.username),
        },
      );
      // The first period is a snapshot of the plan; its end date is exclusive.
      const periodId = await identity(
        tx,
        `INSERT INTO membership_periods (membership_id, plan_id, start_date, end_date,
                                         service_amount, shipping_included,
                                         payment_status, created_username)
         SELECT @membershipId, id, @today, DATEADD(month, 1, CAST(@today AS date)),
                price, shipping, @paymentStatus, @username
         FROM plans WHERE id = @planId`,
        {
          membershipId,
          planId,
          today,
          paymentStatus: held ? 'pending' : 'paid',
          username: unicode(charge.username),
        },
      );
      const attemptId = await identity(
        tx,
        `INSERT INTO payment_attempts (membership_period_id, attempt_number,
                                       attempted_username, payment_method_id, status,
                                       transaction_id, response_code,
                                       gateway_description, invoice_number, ref_id)
         VALUES (@periodId, 1, @username, @cardId, @status, @transaction,
                 @responseCode, @description, @invoice, @refId)`,
        { periodId, ...attemptParams(charge) },
      );
      if (held) {
        await fileForReview(
          tx,
          accountId,
          attemptId,
          charge,
          'MEMBERSHIP_JOIN',
        );
      }
    });
  }

  /** membership.asp 954-974. */
  async retryTarget(
    accountId: number,
    today: IsoDate,
  ): Promise<RetryTarget | 'in-review' | null> {
    const [row] = await this.db.query<{
      periodId: number;
      membershipId: number;
      amount: number;
      planName: string;
    }>(
      `SELECT TOP 1 mp.id AS periodId, m.id AS membershipId,
              mp.service_amount AS amount, p.name AS planName
       FROM membership_periods mp
       JOIN memberships m ON m.id = mp.membership_id
       JOIN plans p ON p.id = m.plan_id
       WHERE m.iddp = @accountId AND m.status = 'past_due'
         AND mp.payment_status <> 'paid'
         AND NOT EXISTS (SELECT 1 FROM payment_attempts pa
                         WHERE pa.membership_period_id = mp.id
                           AND pa.status = 'pending_review')
         AND mp.start_date <= @today AND mp.end_date > @today
       ORDER BY mp.id DESC`,
      { accountId, today },
    );
    if (row) {
      return {
        membershipId: row.membershipId,
        periodId: row.periodId,
        amountCents: cents(row.amount),
        planName: row.planName,
      };
    }
    const reviewing = await this.db.query(
      `SELECT TOP 1 pa.id FROM payment_attempts pa
       JOIN membership_periods mp ON mp.id = pa.membership_period_id
       JOIN memberships m ON m.id = mp.membership_id
       WHERE m.iddp = @accountId AND m.status = 'past_due'
         AND pa.status = 'pending_review'`,
      { accountId },
    );
    return reviewing.length > 0 ? 'in-review' : null;
  }

  /** membership.asp 1030-1051 (approved) and 1092-1111 (held for review). */
  async recordRetry(
    accountId: number,
    target: RetryTarget,
    charge: TakenCharge,
  ): Promise<void> {
    const held = charge.status === 'held';
    await this.db.write(async (tx) => {
      // The membership is this person's, whatever ids arrived here.
      const own = await tx.query(
        `SELECT m.id FROM memberships m
         JOIN membership_periods mp ON mp.membership_id = m.id
         WHERE m.id = @membershipId AND m.iddp = @accountId AND mp.id = @periodId`,
        {
          membershipId: target.membershipId,
          periodId: target.periodId,
          accountId,
        },
      );
      if (own.length === 0) throw new Error('Not this account’s period');
      await tx.execute(
        `UPDATE membership_periods SET payment_status = @paymentStatus
         WHERE id = @periodId AND payment_status <> 'paid'`,
        { periodId: target.periodId, paymentStatus: held ? 'pending' : 'paid' },
      );
      if (!held) {
        await tx.execute(
          `UPDATE memberships
           SET status = 'active', past_due_since = NULL,
               updated_date = SYSUTCDATETIME(), updated_username = @username
           WHERE id = @membershipId AND status = 'past_due'`,
          {
            membershipId: target.membershipId,
            username: unicode(charge.username),
          },
        );
      }
      const attemptId = await identity(
        tx,
        `INSERT INTO payment_attempts (membership_period_id, attempt_number,
                                       attempted_username, payment_method_id, status,
                                       transaction_id, response_code,
                                       gateway_description, invoice_number, ref_id)
         SELECT @periodId, ISNULL(MAX(attempt_number), 0) + 1, @username, @cardId,
                @status, @transaction, @responseCode, @description, @invoice, @refId
         FROM payment_attempts WHERE membership_period_id = @periodId`,
        { periodId: target.periodId, ...attemptParams(charge) },
      );
      if (held) {
        await fileForReview(
          tx,
          accountId,
          attemptId,
          charge,
          'MEMBERSHIP_RENEWAL',
        );
      }
    });
  }

  /** membership.asp 431-470. */
  async cancel(
    accountId: number,
    reasonId: number,
    notes: string | null,
    username: string,
    today: IsoDate,
  ): Promise<'canceled' | 'no-membership' | 'unknown-reason'> {
    return this.db.write(async (tx) => {
      const [reason] = await tx.query<{ freeText: boolean }>(
        `SELECT has_free_text AS [freeText] FROM cancel_reasons
         WHERE id = @reasonId AND active = 1 AND is_system = 0`,
        { reasonId },
      );
      if (!reason) return 'unknown-reason';
      const [membership] = await tx.query<{ id: number }>(
        `SELECT id FROM memberships
         WHERE iddp = @accountId AND status IN ('active', 'past_due')`,
        { accountId },
      );
      if (!membership) return 'no-membership';
      // Benefits last to the end of what was paid for. The same statement
      // clears past_due_since, which the table requires of any other status.
      const changed = await tx.execute(
        `UPDATE memberships
         SET status = 'pending_cancel',
             end_date = ISNULL((SELECT MAX(end_date) FROM membership_periods
                                WHERE membership_id = @membershipId
                                  AND payment_status = 'paid'), @today),
             past_due_since = NULL, cancel_reason_id = @reasonId,
             cancel_notes = @notes, cancel_date = SYSUTCDATETIME(),
             cancel_username = @username, updated_date = SYSUTCDATETIME(),
             updated_username = @username
         WHERE id = @membershipId AND status IN ('active', 'past_due')`,
        {
          membershipId: membership.id,
          today,
          reasonId,
          // cancel_notes holds 500 characters; kept only where the reason asks.
          notes: reason.freeText && notes ? unicode(notes.slice(0, 500)) : null,
          username: unicode(username),
        },
      );
      return changed > 0 ? 'canceled' : 'no-membership';
    });
  }

  /** membership.asp 1152-1182. */
  async membership(
    accountId: number,
    today: IsoDate,
  ): Promise<MembershipRecord | null> {
    const [row] = await this.db.query<MembershipRow>(
      `SELECT TOP 1 m.id, m.status, p.name AS planName, p.price, p.shipping,
              ${day('m.start_date', 'startedOn')}, ${day('m.end_date', 'endsOn')},
              cr.description AS cancelReason
       FROM memberships m
       JOIN plans p ON p.id = m.plan_id
       LEFT JOIN cancel_reasons cr ON cr.id = m.cancel_reason_id
       WHERE m.iddp = @accountId AND m.status <> 'canceled'
       ORDER BY m.id DESC`,
      { accountId },
    );
    if (!row) return null;
    const status = STATUSES.find((known) => known === row.status);
    // A status this page does not know is not shown as something it is not.
    if (!status) throw new Error(`Unknown membership status "${row.status}"`);
    const [period] = await this.db.query<PeriodRow>(
      `SELECT TOP 1 ${day('mp.end_date', 'periodEnd')},
              mp.payment_status AS paymentStatus, mp.service_amount AS amount,
              ${IN_REVIEW} AS inReview
       FROM membership_periods mp
       WHERE mp.membership_id = @membershipId
         AND mp.start_date <= @today AND mp.end_date > @today
       ORDER BY mp.id DESC`,
      { membershipId: row.id, today },
    );
    return {
      id: row.id,
      status,
      planName: row.planName,
      priceCents: cents(row.price),
      shippingIncluded: !!row.shipping,
      startedOn: row.startedOn,
      endsOn: row.endsOn,
      cancelReason: row.cancelReason?.trim() || null,
      currentPeriod: period
        ? {
            end: period.periodEnd,
            paid: period.paymentStatus === 'paid',
            amountCents: cents(period.amount),
            inReview: !!period.inReview,
          }
        : null,
    };
  }

  /** membership.asp 1192: both classic sites offer customer types 0 and 2. */
  async plans(): Promise<BillingPlan[]> {
    const rows = await this.db.query<{
      id: number;
      name: string;
      price: number;
      shipping: boolean;
      ordersPerPeriod: number | null;
    }>(
      `SELECT id, name, price, shipping, cts_per_period AS ordersPerPeriod
       FROM plans WHERE customer_type IN (0, 2) AND active = 1
       ORDER BY price, id`,
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      priceCents: cents(row.price),
      shippingIncluded: !!row.shipping,
      ordersPerPeriod: row.ordersPerPeriod ?? null,
    }));
  }

  /** membership.asp 1185. */
  async cards(accountId: number): Promise<BillingCard[]> {
    const rows = await this.db.query<{
      id: number;
      brand: string | null;
      last4: string;
      isDefault: boolean;
      addedOn: string | null;
    }>(
      `SELECT id, cc_type AS brand, cc_last_4 AS last4, is_default AS isDefault,
              ${day('created_date', 'addedOn')}
       FROM payment_methods
       WHERE iddp = @accountId AND active = 1
       ORDER BY is_default DESC, id DESC`,
      { accountId },
    );
    return rows.map((row) => ({
      id: row.id,
      brand: row.brand?.trim() || 'Card',
      last4: row.last4,
      isDefault: !!row.isDefault,
      addedOn: row.addedOn,
    }));
  }

  /**
   * Every billing period of the person, with the charge that paid it. The
   * classic page has no such list; the rows are the ones V2 shows staff
   * (vmembership_periods), read from the tables the view is made of.
   */
  async payments(accountId: number): Promise<BillingPayment[]> {
    const rows = await this.db.query<PaymentRow>(
      `SELECT TOP 36 ${day('mp.start_date', 'periodStart')},
              ${day('mp.end_date', 'periodEnd')}, p.name AS planName,
              mp.service_amount AS amount, mp.payment_status AS paymentStatus,
              ${IN_REVIEW} AS inReview,
              ${day('pa.attempted_date', 'paidOn')},
              pm.cc_type AS brand, pm.cc_last_4 AS last4
       FROM membership_periods mp
       JOIN memberships m ON m.id = mp.membership_id
       JOIN plans p ON p.id = mp.plan_id
       LEFT JOIN payment_attempts pa
         ON pa.membership_period_id = mp.id AND pa.status = 'succeeded'
       LEFT JOIN payment_methods pm ON pm.id = pa.payment_method_id
       WHERE m.iddp = @accountId
       ORDER BY mp.start_date DESC, mp.id DESC`,
      { accountId },
    );
    return rows.map((row) => {
      const status = PAYMENT_STATUSES.find(
        (known) => known === row.paymentStatus,
      );
      return {
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        planName: row.planName,
        amountCents: cents(row.amount),
        status:
          row.inReview && status !== 'paid' ? 'review' : (status ?? 'pending'),
        paidOn: row.paidOn,
        card: row.last4
          ? { brand: row.brand?.trim() || 'Card', last4: row.last4 }
          : null,
      };
    });
  }
}
