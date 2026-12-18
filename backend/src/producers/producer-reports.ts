import { Logger } from '@nestjs/common';
import {
  ReportBridgeError,
  ReportNotFoundError,
  samplePdf,
} from '../dashboard/report-bridge';
import { describeError } from '../common/errors';

/*
 * The two PDFs a producer opens for a talent: the results of an order and
 * the Talent Status Report. Like the talent's own reports they are produced
 * by the classic site (dashboard/report-bridge.ts explains why), through two
 * more pages of the bridge on talenttestingservice.com:
 *
 *   publicsites/presults.asp       classic viewresults.asp -> gpdf.asp
 *   publicsites/pstatusreport.asp  classic pdashprn.asp
 *
 * Both answer only to the shared key, and both check again, in the classic
 * code, that the talent lets this producer see them. The producer's id sent
 * to them always comes from this backend's session.
 */

export abstract class ProducerReports {
  /** False when no report can be produced: the pages hide the buttons. */
  abstract readonly available: boolean;
  abstract results(
    userId: number,
    talentId: number,
    orderId: number,
  ): Promise<Buffer>;
  abstract statusReport(userId: number, talentId: number): Promise<Buffer>;
}

export class NoProducerReports extends ProducerReports {
  readonly available = false;
  results(): Promise<Buffer> {
    return Promise.reject(new ReportBridgeError('No report bridge configured'));
  }
  statusReport(): Promise<Buffer> {
    return Promise.reject(new ReportBridgeError('No report bridge configured'));
  }
}

/** Ids go into a URL and a form: whole positive numbers only. */
function whole(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 999_999_999) {
    throw new ReportNotFoundError('Not an id');
  }
  return value;
}

const isPdf = (bytes: Buffer) =>
  bytes.length > 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-';

/** The same allowances as the talent's reports. */
const RESULTS_TIMEOUT_MS = 310_000;
const STATUS_TIMEOUT_MS = 610_000;

export type Fetcher = typeof fetch;

/** CLASSIC_BRIDGE_DRIVER=classic: the pages in the classic TTS site. */
export class ClassicProducerReports extends ProducerReports {
  readonly available = true;
  private readonly logger = new Logger('ProducerReports');

  /** @param url the folder the bridge pages are in (CLASSIC_BRIDGE_TTS_URL) */
  constructor(
    private readonly url: string,
    private readonly key: string,
    private readonly fetcher: Fetcher = fetch,
  ) {
    super();
  }

  // async: a bad id is a rejected promise, like every other failure here.
  async results(
    userId: number,
    talentId: number,
    orderId: number,
  ): Promise<Buffer> {
    // gpdf.asp reads the order from the query string, like viewresults.asp.
    return this.call(
      `presults.asp?idct=${whole(orderId)}`,
      userId,
      talentId,
      RESULTS_TIMEOUT_MS,
    );
  }

  async statusReport(userId: number, talentId: number): Promise<Buffer> {
    return this.call('pstatusreport.asp', userId, talentId, STATUS_TIMEOUT_MS);
  }

  private async call(
    page: string,
    userId: number,
    talentId: number,
    timeout: number,
  ): Promise<Buffer> {
    const body = `iduser=${whole(userId)}&iddp=${whole(talentId)}`;
    const name = page.split('?')[0];
    let response: Response;
    try {
      response = await this.fetcher(`${this.url.replace(/\/+$/, '')}/${page}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-bridge-key': this.key,
          accept: 'application/pdf',
        },
        body,
        // A redirect to the classic login page is a failure, not a page to fetch.
        redirect: 'manual',
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      this.logger.error(`${name}: ${describeError(error)}`);
      throw new ReportBridgeError('The report service did not answer');
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (response.status === 200 && isPdf(bytes)) return bytes;
    // gpdf.asp ends with an empty answer when the producer may not see the order.
    if (
      response.status === 404 ||
      (response.status === 200 && bytes.length === 0)
    ) {
      throw new ReportNotFoundError('The classic site has no report for this');
    }
    // Never log the body: it can hold a person's data. Status and size only.
    this.logger.error(
      `${name}: status ${response.status}, ${bytes.length} bytes, not a PDF`,
    );
    throw new ReportBridgeError('The report service did not return a report');
  }
}

/** CLASSIC_BRIDGE_DRIVER=sample: one-page stand-ins. Never used in production. */
export class SampleProducerReports extends ProducerReports {
  readonly available = true;

  results(userId: number, talentId: number, orderId: number): Promise<Buffer> {
    return Promise.resolve(
      samplePdf([
        'Sample results report',
        `Order CT-${whole(orderId)}, talent ${whole(talentId)}, opened by producer ${whole(userId)}`,
        'Development stand-in. The real report comes from the classic site.',
      ]),
    );
  }

  statusReport(userId: number, talentId: number): Promise<Buffer> {
    return Promise.resolve(
      samplePdf([
        'Sample Talent Status Report',
        `Talent ${whole(talentId)}, opened by producer ${whole(userId)}`,
        'Development stand-in. The real report comes from the classic site.',
      ]),
    );
  }
}
