import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SessionUser } from '../auth/session.types';
import { todayIn } from '../common/dates';
import { toClassicDateTime } from '../db/classic-dates';
import { Mailer } from '../mail/mailer';
import { Memberships } from '../orders/sources';
import type { Site, SiteId } from '../site/sites';
import {
  DashboardSource,
  type Clearance,
  type DashboardPerson,
  type ResultEntry,
} from './dashboard';
import {
  phiAuthorizationEmail,
  phiAuthorizationText,
  type PhiAuthorizationText,
} from './phi-authorization';
import {
  ReportBridge,
  ReportBridgeError,
  ReportNotFoundError,
} from './report-bridge';

/**
 * Membership as the dashboard shows it (classic tdash.asp ms_case):
 *   join        no membership: invite to join
 *   covered     a membership that covers the next order
 *   not-covered a membership that does not (order cap reached, an earlier
 *               order unresolved)
 *   retry       the renewal payment failed and is being retried
 *   unknown     the membership service did not answer
 *   not-offered memberships are sold in the US and Canada only
 */
export type MembershipState =
  'join' | 'covered' | 'not-covered' | 'retry' | 'unknown' | 'not-offered';

/** Classic idcountry of the countries memberships are sold in. */
const MEMBERSHIP_COUNTRIES = [3, 46];

const PLAN_PREFIX: Record<SiteId, string> = { tts: 'TTS', ikms: 'IKMS' };

/**
 * What the classic dashboard sends the customer away to finish before it
 * shows anything. Here the dashboard stays open and says what is missing,
 * with a link to the page that settles it: activating the account, the
 * questionnaire and the ID hold back ordering a test and nothing else
 * (orders.service.ts, orderBlockers).
 */
export type DashboardNeed =
  'activation' | 'mhq' | 'mhq-expired' | 'government-id';

export interface DashboardView {
  person: DashboardPerson;
  /** needed: results stay hidden until the customer authorizes. */
  phi: 'authorized' | 'needed' | 'revoked';
  phiAuthorization?: PhiAuthorizationText;
  /** False when the authorization cannot be recorded right now. */
  canAuthorize: boolean;
  needs: DashboardNeed[];
  clearance: Clearance | null;
  results: ResultEntry[];
  membership: { state: MembershipState; planName?: string };
  /** False when no report can be produced: the page hides the buttons. */
  reports: boolean;
}

@Injectable()
export class DashboardService {
  private readonly logger = new Logger('Dashboard');
  private readonly timeZone: string;
  /** Reports being produced, so a second click joins the first. */
  private readonly running = new Map<string, Promise<Buffer>>();

  constructor(
    private readonly source: DashboardSource,
    private readonly memberships: Memberships,
    private readonly bridge: ReportBridge,
    private readonly mailer: Mailer,
    config: ConfigService,
  ) {
    this.timeZone =
      config.get<string>('BUSINESS_TIME_ZONE')?.trim() || 'America/New_York';
  }

  async view(site: Site, user: SessionUser): Promise<DashboardView> {
    const person = await this.person(site, user);
    const phi = person.phiRevoked
      ? 'revoked'
      : person.phiAuthorized
        ? 'authorized'
        : 'needed';
    // Results are protected health information: nothing about them is read
    // until the customer has authorized seeing them here.
    const [clearance, results, membership] = await Promise.all([
      phi === 'needed' ? null : this.source.clearance(person.accountId),
      phi === 'needed' ? [] : this.source.results(site.id, person.accountId),
      this.membership(site.id, person),
    ]);
    return {
      person,
      phi,
      ...(phi === 'needed'
        ? { phiAuthorization: phiAuthorizationText(site.id) }
        : {}),
      canAuthorize: this.source.writable,
      needs: this.needs(person),
      clearance,
      results,
      membership,
      reports: this.bridge.availableOn(site.id) && phi === 'authorized',
    };
  }

  /** Classic tdash.asp 28-46 (and talent.asp, which sends a not-activated account to accact.asp). */
  private needs(person: DashboardPerson): DashboardNeed[] {
    const needs: DashboardNeed[] = [];
    if (!person.activated) needs.push('activation');
    if (person.mhq.status === 'none') needs.push('mhq');
    if (person.mhq.status === 'expired') needs.push('mhq-expired');
    const id = person.governmentIdExpiresOn;
    if (!id || id < todayIn(this.timeZone)) needs.push('government-id');
    return needs;
  }

  private async membership(
    site: SiteId,
    person: DashboardPerson,
  ): Promise<DashboardView['membership']> {
    if (
      person.countryId === null ||
      !MEMBERSHIP_COUNTRIES.includes(person.countryId)
    ) {
      return { state: 'not-offered' };
    }
    try {
      const status = await this.memberships.status(person.accountId);
      const planName = status.planName
        ? { planName: `${PLAN_PREFIX[site]} ${status.planName}` }
        : {};
      if (status.inRetryPeriod) return { state: 'retry', ...planName };
      if (!status.hasMembership) return { state: 'join' };
      // A pending cancellation still covers until the paid period ends.
      const blocked = status.reasons.some(
        (reason) => reason !== 'pending_cancel',
      );
      return { state: blocked ? 'not-covered' : 'covered', ...planName };
    } catch (error) {
      this.logger.warn(`Membership status not read: ${String(error)}`);
      return { state: 'unknown' };
    }
  }

  /** Classic tdash.asp 298-333: records the authorization and emails a copy. */
  async authorizePhi(site: Site, user: SessionUser): Promise<{ phi: string }> {
    const person = await this.person(site, user);
    if (person.phiRevoked) {
      throw new ForbiddenException({
        code: 'PHI_AUTHORIZATION_REVOKED',
        message:
          'This authorization was revoked. Please contact us to restore it.',
      });
    }
    if (person.phiAuthorized) return { phi: 'authorized' };
    if (!this.source.writable) {
      throw new ServiceUnavailableException({
        code: 'DASHBOARD_READ_ONLY',
        message:
          'Your authorization cannot be recorded right now. Please try again later.',
      });
    }
    const now = new Date();
    await this.source.authorizePhi(person.accountId, now);
    const name = `${user.firstName} ${user.lastName}`.trim();
    const mail = phiAuthorizationEmail(
      site.id,
      name,
      `${toClassicDateTime(now, this.timeZone)} (Eastern)`,
    );
    // The authorization stands even when its copy cannot be sent.
    await this.mailer
      .send({ site: site.id, to: user.email, ...mail })
      .catch((error) =>
        this.logger.error(`PHI authorization copy not sent: ${String(error)}`),
      );
    return { phi: 'authorized' };
  }

  /** The results report of one of the customer's own orders. */
  async resultsReport(
    site: Site,
    user: SessionUser,
    orderId: number,
  ): Promise<Buffer> {
    const person = await this.reader(site, user);
    const order = await this.source.result(site.id, person.accountId, orderId);
    if (!order || order.state !== 'ready') {
      throw new NotFoundException({
        code: 'REPORT_NOT_FOUND',
        message: 'These results are not available.',
      });
    }
    return this.once(`results:${site.id}:${person.accountId}:${orderId}`, () =>
      this.bridge.results(site.id, person.accountId, orderId),
    );
  }

  /** The customer's own 7, 14 and 30 day status report. */
  async statusReport(site: Site, user: SessionUser): Promise<Buffer> {
    const person = await this.reader(site, user);
    return this.once(`status:${site.id}:${person.accountId}`, () =>
      this.bridge.statusReport(site.id, person.accountId),
    );
  }

  private once(key: string, make: () => Promise<Buffer>): Promise<Buffer> {
    const running = this.running.get(key);
    if (running) return running;
    const report = make()
      .catch((error: unknown) => {
        if (error instanceof ReportNotFoundError) {
          throw new NotFoundException({
            code: 'REPORT_NOT_FOUND',
            message: 'This report is not available.',
          });
        }
        if (!(error instanceof ReportBridgeError)) {
          this.logger.error(`Report failed: ${String(error)}`);
        }
        throw new BadGatewayException({
          code: 'REPORT_FAILED',
          message:
            'The report could not be created. Please try again in a few minutes.',
        });
      })
      .finally(() => this.running.delete(key));
    this.running.set(key, report);
    return report;
  }

  /** A customer who may open reports: authorized, and reports are on. */
  private async reader(site: Site, user: SessionUser) {
    const person = await this.person(site, user);
    if (person.phiRevoked || !person.phiAuthorized) {
      throw new ForbiddenException({
        code: person.phiRevoked
          ? 'PHI_AUTHORIZATION_REVOKED'
          : 'PHI_AUTHORIZATION_REQUIRED',
        message: person.phiRevoked
          ? 'You revoked the authorization to receive your results online.'
          : 'Please authorize receiving your results online first.',
      });
    }
    if (!this.bridge.availableOn(site.id)) {
      throw new ServiceUnavailableException({
        code: 'REPORTS_UNAVAILABLE',
        message: 'Reports are not available right now.',
      });
    }
    return person;
  }

  private async person(site: Site, user: SessionUser) {
    if (user.kind !== 'talent') {
      throw new ForbiddenException({
        code: 'NOT_FOR_ACCOUNT_TYPE',
        message: 'This dashboard is not available for this type of account.',
      });
    }
    if (!this.source.available) {
      throw new ServiceUnavailableException({
        code: 'DASHBOARD_UNAVAILABLE',
        message: 'Your dashboard is not available right now.',
      });
    }
    const person = await this.source.person(site.id, user.accountId);
    if (!person) {
      throw new NotFoundException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Account not found',
      });
    }
    return person;
  }
}
