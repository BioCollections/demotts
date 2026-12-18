import {
  ClassicReportBridge,
  ReportBridgeError,
  ReportNotFoundError,
  samplePdf,
  type Fetcher,
} from './report-bridge';

const KEY = 'k'.repeat(40);
const URLS = {
  tts: 'https://classic-tts.example.test/publicsites/',
  ikms: null,
};

interface Call {
  url: string;
  init: RequestInit;
}

function bridge(answer: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(answer());
  }) as Fetcher;
  return { calls, bridge: new ClassicReportBridge(URLS, KEY, fetcher) };
}
const pdfResponse = () =>
  new Response(new Uint8Array(samplePdf(['x'])), { status: 200 });

describe('report bridge to the classic sites', () => {
  it('asks for a results report the way gpdf.asp reads it', async () => {
    const { bridge: b, calls } = bridge(pdfResponse);
    const bytes = await b.results('tts', 900001, 880009);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(calls).toHaveLength(1);
    // The order in the query string, the customer in the form, the key in a header.
    expect(calls[0].url).toBe(
      'https://classic-tts.example.test/publicsites/results.asp?idct=880009',
    );
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.body).toBe('iddp=900001');
    expect(calls[0].init.headers).toMatchObject({ 'x-bridge-key': KEY });
    expect(calls[0].init.redirect).toBe('manual');
  });

  it('asks for the status report with the customer only', async () => {
    const { bridge: b, calls } = bridge(pdfResponse);
    await b.statusReport('tts', 900001);
    expect(calls[0].url).toBe(
      'https://classic-tts.example.test/publicsites/statusreport.asp',
    );
    expect(calls[0].init.body).toBe('iddp=900001');
  });

  it('reads an empty answer as "no report for this customer"', async () => {
    const { bridge: b } = bridge(() => new Response('', { status: 200 }));
    await expect(b.results('tts', 900001, 5)).rejects.toBeInstanceOf(
      ReportNotFoundError,
    );
  });

  it.each([
    ['a refusal', () => new Response('not allowed', { status: 403 })],
    ['a page instead of a PDF', () => new Response('<html>', { status: 200 })],
    [
      'a redirect to the login page',
      () => new Response(null, { status: 302, headers: { location: '/' } }),
    ],
    ['a server error', () => new Response('error', { status: 500 })],
  ])('fails on %s', async (_, answer) => {
    const { bridge: b } = bridge(answer);
    await expect(b.statusReport('tts', 900001)).rejects.toBeInstanceOf(
      ReportBridgeError,
    );
  });

  it('fails when the classic site does not answer', async () => {
    const { bridge: b } = bridge(() => Promise.reject(new Error('timeout')));
    await expect(b.statusReport('tts', 900001)).rejects.toBeInstanceOf(
      ReportBridgeError,
    );
  });

  it('has no reports on a site without a bridge address', async () => {
    const { bridge: b, calls } = bridge(pdfResponse);
    expect(b.availableOn('tts')).toBe(true);
    expect(b.availableOn('ikms')).toBe(false);
    await expect(b.statusReport('ikms', 900001)).rejects.toBeInstanceOf(
      ReportBridgeError,
    );
    expect(calls).toHaveLength(0);
  });

  it.each([0, -4, 1.5, Number.NaN, 1e12])(
    'never sends %p as an id',
    async (id) => {
      const { bridge: b, calls } = bridge(pdfResponse);
      await expect(b.results('tts', 900001, id)).rejects.toBeInstanceOf(
        ReportNotFoundError,
      );
      await expect(b.statusReport('tts', id)).rejects.toBeInstanceOf(
        ReportNotFoundError,
      );
      expect(calls).toHaveLength(0);
    },
  );
});
