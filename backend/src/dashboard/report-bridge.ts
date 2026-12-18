import { samplePdf } from '../common/sample-pdf';
export { samplePdf };
import { Logger } from '@nestjs/common';
import type { SiteId } from '../site/sites';
import { describeError } from '../common/errors';

/*
 * The reports (test results of an order, and the status report) are not
 * rebuilt here. The classic sites already produce them, with Crystal Reports
 * and their own access rules, so this backend asks the classic site for the
 * finished PDF and passes it on. DPMSS V2 gets its reports the same way
 * (v2-backend ct-report.service.ts and dpmss/v2/custom-testing/ctreport.asp).
 *
 * The classic side is two pages per site, in the dpmss-classic repository:
 *   wwwroot_tts/publicsites/results.asp, statusreport.asp
 *   wwwroot_ikms/publicsites/results.asp, statusreport.asp
 * They answer only to a caller that sends the shared key (bridgeauth.inc).
 * The customer's id sent to them always comes from this backend's session,
 * never from the browser.
 */

/** The classic site has no report for this request: not theirs, or not ready. */
export class ReportNotFoundError extends Error {}
/** The bridge is not configured, unreachable, or answered something else. */
export class ReportBridgeError extends Error {}

export abstract class ReportBridge {
  /** False when reports cannot be produced there: the page hides the buttons. */
  abstract availableOn(site: SiteId): boolean;
  /** The results report of one order, as PDF bytes. */
  abstract results(
    site: SiteId,
    accountId: number,
    orderId: number,
  ): Promise<Buffer>;
  /** The 7/14/30 day status report, as PDF bytes. */
  abstract statusReport(site: SiteId, accountId: number): Promise<Buffer>;
}

export class NoReportBridge extends ReportBridge {
  availableOn(): boolean {
    return false;
  }
  results(): Promise<Buffer> {
    return Promise.reject(new ReportBridgeError('No report bridge configured'));
  }
  statusReport(): Promise<Buffer> {
    return Promise.reject(new ReportBridgeError('No report bridge configured'));
  }
}

const isPdf = (bytes: Buffer) =>
  bytes.length > 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-';

/** Crystal can take minutes on a long history; the classic pages allow 5 and 10. */
const RESULTS_TIMEOUT_MS = 310_000;
const STATUS_TIMEOUT_MS = 610_000;

export type Fetcher = typeof fetch;

/** CLASSIC_BRIDGE_DRIVER=classic: the pages in the classic sites. */
export class ClassicReportBridge extends ReportBridge {
  private readonly logger = new Logger('ReportBridge');

  /**
   * @param urls per site, the folder the bridge pages are in, e.g.
   *   https://classic.example.com/publicsites. A site without one has no reports.
   * @param key the shared key, also in the key file on the classic server
   */
  constructor(
    private readonly urls: Record<SiteId, string | null>,
    private readonly key: string,
    private readonly fetcher: Fetcher = fetch,
  ) {
    super();
  }

  availableOn(site: SiteId): boolean {
    return !!this.urls[site];
  }

  // async: a bad id is a rejected promise, like every other failure here.
  async results(
    site: SiteId,
    accountId: number,
    orderId: number,
  ): Promise<Buffer> {
    // gpdf.asp reads the order from the query string, like viewresults.asp.
    return this.call(
      site,
      `results.asp?idct=${whole(orderId)}`,
      accountId,
      RESULTS_TIMEOUT_MS,
    );
  }

  statusReport(site: SiteId, accountId: number): Promise<Buffer> {
    return this.call(site, 'statusreport.asp', accountId, STATUS_TIMEOUT_MS);
  }

  private async call(
    site: SiteId,
    page: string,
    accountId: number,
    timeout: number,
  ): Promise<Buffer> {
    const base = this.urls[site];
    if (!base) {
      throw new ReportBridgeError(`No report bridge URL for ${site}`);
    }
    const body = `iddp=${whole(accountId)}`;
    let response: Response;
    try {
      response = await this.fetcher(`${base.replace(/\/+$/, '')}/${page}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-bridge-key': this.key,
          accept: 'application/pdf',
        },
        body,
        // The classic pages redirect to their login page when something is
        // missing: that is a failure here, not a page to fetch.
        redirect: 'manual',
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      this.logger.error(`${site} ${page}: ${describeError(error)}`);
      throw new ReportBridgeError('The report service did not answer');
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (response.status === 200 && isPdf(bytes)) return bytes;
    // gpdf.asp ends with an empty answer when the order is not this
    // customer's, the authorization was revoked, or the account is blocked.
    if (response.status === 200 && bytes.length === 0) {
      throw new ReportNotFoundError('The classic site has no report for this');
    }
    if (response.status === 404) {
      throw new ReportNotFoundError('The classic site has no report for this');
    }
    // Never log the body: it can hold a customer's data. Status and size only.
    this.logger.error(
      `${site} ${page.split('?')[0]}: status ${response.status}, ${bytes.length} bytes, not a PDF`,
    );
    throw new ReportBridgeError('The report service did not return a report');
  }
}

/** Ids go into a URL and a form: whole positive numbers only. */
function whole(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 999_999_999) {
    throw new ReportNotFoundError('Not an id');
  }
  return value;
}

/**
 * CLASSIC_BRIDGE_DRIVER=sample: a one-page stand-in, so the buttons can be
 * tried with sample data. Never used in production.
 */
export class SampleReportBridge extends ReportBridge {
  availableOn(): boolean {
    return true;
  }

  results(site: SiteId, accountId: number, orderId: number): Promise<Buffer> {
    return Promise.resolve(
      samplePdf([
        'Sample results report',
        `Order CT-${whole(orderId)}, account ${whole(accountId)}, site ${site}`,
        'Development stand-in. The real report comes from the classic site.',
      ]),
    );
  }

  statusReport(site: SiteId, accountId: number): Promise<Buffer> {
    return Promise.resolve(
      samplePdf([
        'Sample status report',
        `Account ${whole(accountId)}, site ${site}`,
        'Development stand-in. The real report comes from the classic site.',
      ]),
    );
  }
}
