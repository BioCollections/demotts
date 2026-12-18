import { Memberships, type MembershipStatus } from './sources';

/** What V2 answers on GET membership/status/:iddp (membership-status.interface.ts). */
interface V2Status {
  hasMembership?: boolean;
  isInRetryPeriod?: boolean;
  eligibleForCtPurchase?: boolean;
  ineligibilityReasons?: string[];
  membership?: {
    planName?: string | null;
    status?: string | null;
    /** The paid-through date, set once the member has canceled. */
    endDate?: string | null;
  } | null;
  currentPeriod?: {
    id: number;
    startDate: string;
    endDate: string;
    shippingIncluded?: boolean;
    /** Null: the plan has no limit. */
    ctsPerPeriod?: number | null;
    ctsUsed?: number | null;
  } | null;
}

const TTL_MS = 30_000;
const TIMEOUT_MS = 5_000;
const day = (value: string) => String(value).slice(0, 10);

/**
 * Membership as V2 reports it, the same call the classic order pages make
 * (requestproc.asp 560-585). V2 owns the rules for who is covered; this only
 * reads the answer. The order's link to its membership period is written
 * with the order itself (see DbOrders), so recordOrder() has nothing to do.
 */
export class V2Memberships extends Memberships {
  private readonly cache = new Map<
    number,
    { at: number; status: Promise<MembershipStatus> }
  >();

  /** @param statusUrl e.g. https://v2.example.com/v1/api/membership/status */
  constructor(private readonly statusUrl: string) {
    super();
  }

  status(accountId: number): Promise<MembershipStatus> {
    const hit = this.cache.get(accountId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.status;
    const entry = { at: Date.now(), status: this.read(accountId) };
    this.cache.set(accountId, entry);
    entry.status.catch(() => {
      if (this.cache.get(accountId) === entry) this.cache.delete(accountId);
    });
    if (this.cache.size > 5000) {
      for (const [id, value] of this.cache) {
        if (Date.now() - value.at >= TTL_MS) this.cache.delete(id);
      }
    }
    return entry.status;
  }

  /** An order was just placed: the period's count has changed. */
  forget(accountId: number): void {
    this.cache.delete(accountId);
  }

  private async read(accountId: number): Promise<MembershipStatus> {
    const response = await fetch(
      `${this.statusUrl.replace(/\/+$/, '')}/${encodeURIComponent(accountId)}`,
      {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      throw new Error(`Membership status answered ${response.status}`);
    }
    const body = (await response.json()) as V2Status;
    const reasons = Array.isArray(body.ineligibilityReasons)
      ? body.ineligibilityReasons.map(String)
      : [];
    const hasMembership = body.hasMembership === true;
    const period = body.currentPeriod;
    return {
      hasMembership,
      // As the classic pages read it: a pending cancellation still covers.
      covered:
        hasMembership &&
        reasons.every((reason) => reason === 'pending_cancel') &&
        !!period,
      reasons,
      ...(body.isInRetryPeriod === true ? { inRetryPeriod: true } : {}),
      ...(body.membership?.planName
        ? { planName: body.membership.planName }
        : {}),
      ...(period
        ? {
            shippingIncluded: period.shippingIncluded === true,
            period: {
              id: period.id,
              start: day(period.startDate),
              end: day(period.endDate),
            },
            // The count the classic order page shows (request.asp 1836-1840).
            ...(typeof period.ctsUsed === 'number'
              ? {
                  orders: {
                    used: period.ctsUsed,
                    limit:
                      typeof period.ctsPerPeriod === 'number'
                        ? period.ctsPerPeriod
                        : null,
                  },
                }
              : {}),
          }
        : {}),
      ...(body.membership?.status === 'pending_cancel' &&
      body.membership.endDate
        ? { endsOn: day(body.membership.endDate) }
        : {}),
    };
  }

  recordOrder(): Promise<void> {
    return Promise.resolve();
  }
}

/** No membership service configured: the order form says it could not check. */
export class NoMemberships extends Memberships {
  status(): Promise<MembershipStatus> {
    return Promise.reject(
      new Error('No membership service is configured (MEMBERSHIP_STATUS_URL)'),
    );
  }
  recordOrder(): Promise<void> {
    return Promise.resolve();
  }
}
