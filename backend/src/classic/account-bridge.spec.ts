import {
  BridgeError,
  ClassicAccountBridge,
  multipart,
  type Fetcher,
} from './account-bridge';
import { sniff } from './images';
import { samplePng } from './sample-account-bridge';

const KEY = 'k'.repeat(40);
const URLS = {
  tts: 'https://classic-tts.example.test/publicsites',
  ikms: null,
};
const png = { kind: 'png' as const, bytes: samplePng(4, 4) };

interface Call {
  url: string;
  headers: Record<string, string>;
  body: Buffer;
}

function bridge(answer: () => Response) {
  const calls: Call[] = [];
  const fetcher = ((url: string, init: RequestInit) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: Buffer.from(init.body as Uint8Array),
    });
    return Promise.resolve(answer());
  }) as Fetcher;
  return { calls, bridge: new ClassicAccountBridge(URLS, KEY, fetcher) };
}
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });

describe('what an uploaded file is', () => {
  it('goes by the first bytes', () => {
    expect(sniff(samplePng(2, 2))).toBe('png');
    expect(sniff(Buffer.from('ffd8ffe000104a464946', 'hex'))).toBe('jpg');
    expect(sniff(Buffer.from('GIF89a......'))).toBe('gif');
    expect(sniff(Buffer.from('%PDF-1.7\n'))).toBe('pdf');
  });

  it('is nothing for a script, whatever it is called', () => {
    expect(sniff(Buffer.from('<%@ Language=VBScript %>'))).toBeNull();
    expect(sniff(Buffer.from('<?php echo 1; ?>'))).toBeNull();
    expect(sniff(Buffer.alloc(0))).toBeNull();
  });
});

describe('the form sent to the classic upload pages', () => {
  it('is in the classic code page, and names the file by its checked kind', () => {
    const form = multipart(
      [
        ['Answer_13', 'Añadí €5'],
        ['Answer_25', '40'],
        ['Answer_25', '41'],
      ],
      { field: 'Picture_to_Upload', filename: 'attachment.png', file: png },
    );
    const text = form.body.toString('latin1');
    expect(form.contentType).toMatch(/^multipart\/form-data; boundary=/);
    // ñ and í are one byte each in Windows-1252, and the euro sign is 0x80.
    expect(
      form.body.includes(Buffer.from([0x41, 0xf1, 0x61, 0x64, 0xed])),
    ).toBe(true);
    expect(form.body.includes(Buffer.from([0x80, 0x35]))).toBe(true);
    // A question with several ticked boxes is sent once per box.
    expect(text.match(/name="Answer_25"/g)).toHaveLength(2);
    expect(text).toContain('filename="attachment.png"');
    expect(text).toContain('Content-Type: image/png');
  });
});

describe('account bridge to the classic sites', () => {
  it('says who the call is about in a header, with the key', async () => {
    const { bridge: b, calls } = bridge(() => json({ ok: true }));
    await b.saveQuestionnaire(
      'tts',
      900007,
      [{ questionId: 12, values: ['2'] }],
      null,
    );
    expect(calls[0].url).toBe(
      'https://classic-tts.example.test/publicsites/mhqsave.asp',
    );
    expect(calls[0].headers['x-bridge-key']).toBe(KEY);
    expect(calls[0].headers['x-bridge-account']).toBe('900007');
    expect(calls[0].body.toString('latin1')).toContain('name="Answer_12"');
  });

  it('reads the three answers of the ID reader', async () => {
    const saved = bridge(() =>
      json({
        ok: true,
        outcome: 'saved',
        expiry: '05/12/2029',
        hasPicture: true,
      }),
    );
    await expect(
      saved.bridge.uploadGovernmentId('tts', 900006, 1, png),
    ).resolves.toEqual({
      outcome: 'saved',
      expiresOn: '2029-05-12',
      hasPicture: true,
    });
    // The reader's own form fields, as on govidpicture.asp.
    const sent = saved.calls[0].body.toString('latin1');
    expect(sent).toMatch(/name="uid"\r\n\r\n[0-9a-f]{10}\r\n/);
    expect(sent).toContain('name="iddp"\r\n\r\n900006\r\n');
    expect(sent).toContain('name="Document_Type"\r\n\r\n1\r\n');

    const needs = bridge(() =>
      json({
        ok: true,
        outcome: 'needs_expiry',
        code: 'no_template',
        idType: 3,
        templateType: '',
        idNumber: 'X1',
      }),
    );
    const outcome = await needs.bridge.uploadGovernmentId(
      'tts',
      900006,
      3,
      png,
    );
    expect(outcome).toMatchObject({
      outcome: 'needs-expiry',
      reason: 'no-template',
      pending: { idType: 3, idNumber: 'X1' },
    });

    const failed = bridge(() =>
      json({ ok: false, code: 'unreadable', message: 'Not recognized.' }),
    );
    await expect(
      failed.bridge.uploadGovernmentId('tts', 900006, 1, png),
    ).resolves.toEqual({
      outcome: 'failed',
      code: 'unreadable',
      message: 'Not recognized.',
    });
  });

  it('sends the typed date the way the classic page reads it', async () => {
    const { bridge: b, calls } = bridge(() =>
      json({ ok: true, hasPicture: false }),
    );
    await b.confirmGovernmentId(
      'tts',
      900006,
      { uid: 'abc123def0', idType: 2, templateType: 'x', idNumber: 'P 55' },
      '2031-02-03',
    );
    const sent = new URLSearchParams(calls[0].body.toString('latin1'));
    expect(sent.get('expiry')).toBe('02/03/2031');
    expect(sent.get('uid')).toBe('abc123def0');
    expect(sent.get('number')).toBe('P 55');
    expect(sent.has('iddp')).toBe(false);
    expect(calls[0].headers['x-bridge-account']).toBe('900006');
  });

  it('asks for a Clear ID with no form fields at all', async () => {
    const { bridge: b, calls } = bridge(() =>
      json({ ok: false, code: 'picture_too_small', width: 200, height: 180 }),
    );
    await expect(b.requestClearId('tts', 900006)).resolves.toEqual({
      outcome: 'picture-too-small',
      width: 200,
      height: 180,
    });
    expect(calls[0].url).toMatch(/\/clearid\.asp\?tid=0$/);
    expect(calls[0].body).toHaveLength(0);
  });

  it('has no picture when the classic site says so, and refuses what is not one', async () => {
    const none = bridge(() => new Response('no picture', { status: 404 }));
    await expect(none.bridge.picture('tts', 900006)).resolves.toBeNull();

    const page = bridge(() => new Response('<html>login</html>'));
    await expect(page.bridge.picture('tts', 900006)).rejects.toBeInstanceOf(
      BridgeError,
    );
  });

  it('fails on anything but the expected answer', async () => {
    const redirect = bridge(
      () => new Response(null, { status: 302, headers: { location: '/x' } }),
    );
    await expect(
      redirect.bridge.uploadPicture('tts', 900006, png),
    ).rejects.toBeInstanceOf(BridgeError);
    const refused = bridge(() => json({ ok: false, code: 'nope' }));
    await expect(
      refused.bridge.saveQuestionnaire('tts', 900006, [], null),
    ).rejects.toBeInstanceOf(BridgeError);
    // A site with no bridge address, and an id that is not one.
    await expect(
      refused.bridge.pictureInfo('ikms', 900006),
    ).rejects.toBeInstanceOf(BridgeError);
    expect(refused.bridge.availableOn('ikms')).toBe(false);
    await expect(refused.bridge.pictureInfo('tts', 1.5)).rejects.toBeInstanceOf(
      BridgeError,
    );
  });
});
