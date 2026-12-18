import { Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import type { IsoDate } from '../common/dates';
import type { SiteId } from '../site/sites';
import { CONTENT_TYPE, sniff, type CheckedFile, type FileKind } from './images';
import { describeError } from '../common/errors';

/*
 * The account pages that need the classic server (see bridge-settings.ts):
 *
 *   mhqsave.asp        saves a Medical History Questionnaire through the
 *                      site's own mhqupload.asp: answers, the optional
 *                      attachment, the alert emails and the signed PDF
 *   govid.asp          reads a government ID photo with the ID reader
 *                      (smartidreader_core.asp) and files it
 *   govidconfirm.asp   completes an ID whose expiration date was typed in
 *   pictureinfo.asp    whether an approved profile picture exists, and its size
 *   picture.asp        the approved profile picture
 *   pictureupload.asp  stages a new profile picture for staff approval
 *   clearid.asp        requests the Clear ID wallet pass (the site's ttsid.asp)
 *
 * Every answer but the picture is JSON: {"ok":true,...} or
 * {"ok":false,"code":"...","message":"..."}.
 */

/** The bridge is not configured, unreachable, or answered something else. */
export class BridgeError extends Error {}

/** One question's answer as the classic form posts it (Answer_<id>). */
export interface QuestionnaireField {
  questionId: number;
  /** One value, or one per ticked box. */
  values: string[];
}

/** What the ID reader kept of an upload that still needs its expiry typed in. */
export interface PendingGovernmentId {
  uid: string;
  idType: number;
  templateType: string;
  idNumber: string;
}

export type GovernmentIdOutcome =
  | { outcome: 'saved'; expiresOn: IsoDate | null; hasPicture: boolean }
  | {
      outcome: 'needs-expiry';
      /** no-template: this document type is never read automatically. */
      reason: 'no-expiry' | 'no-template';
      pending: PendingGovernmentId;
    }
  | { outcome: 'failed'; code: string; message: string };

export type GovernmentIdConfirmation =
  | { outcome: 'saved'; hasPicture: boolean }
  | { outcome: 'failed'; code: string; message: string };

export interface PictureInfo {
  /** An approved picture is on the profile. */
  exists: boolean;
  width: number;
  height: number;
}

export type ClearIdRequest =
  | { outcome: 'requested' }
  | { outcome: 'no-picture' }
  | { outcome: 'picture-too-small'; width: number; height: number };

export abstract class AccountBridge {
  /** False when the classic server cannot be asked for this site. */
  abstract availableOn(site: SiteId): boolean;
  abstract saveQuestionnaire(
    site: SiteId,
    accountId: number,
    fields: QuestionnaireField[],
    attachment: CheckedFile | null,
  ): Promise<void>;
  abstract uploadGovernmentId(
    site: SiteId,
    accountId: number,
    documentTypeId: number,
    image: CheckedFile,
  ): Promise<GovernmentIdOutcome>;
  abstract confirmGovernmentId(
    site: SiteId,
    accountId: number,
    pending: PendingGovernmentId,
    expiresOn: IsoDate,
  ): Promise<GovernmentIdConfirmation>;
  abstract pictureInfo(site: SiteId, accountId: number): Promise<PictureInfo>;
  abstract picture(
    site: SiteId,
    accountId: number,
  ): Promise<CheckedFile | null>;
  abstract uploadPicture(
    site: SiteId,
    accountId: number,
    image: CheckedFile,
  ): Promise<void>;
  abstract requestClearId(
    site: SiteId,
    accountId: number,
  ): Promise<ClearIdRequest>;
}

const unavailable = () =>
  Promise.reject(new BridgeError('No classic bridge configured'));

export class NoAccountBridge extends AccountBridge {
  availableOn(): boolean {
    return false;
  }
  saveQuestionnaire(): Promise<void> {
    return unavailable();
  }
  uploadGovernmentId(): Promise<GovernmentIdOutcome> {
    return unavailable();
  }
  confirmGovernmentId(): Promise<GovernmentIdConfirmation> {
    return unavailable();
  }
  pictureInfo(): Promise<PictureInfo> {
    return unavailable();
  }
  picture(): Promise<CheckedFile | null> {
    return unavailable();
  }
  uploadPicture(): Promise<void> {
    return unavailable();
  }
  requestClearId(): Promise<ClearIdRequest> {
    return unavailable();
  }
}

/* ---- The form bodies the classic upload component reads ---- */

/** Windows-1252 characters above 0x7F that are not Latin-1. */
const CP1252: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86,
  '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c,
  'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
  '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
}; // prettier-ignore

/**
 * Text as a browser sends it from the classic pages, which are Windows-1252:
 * one byte per character, and a numeric reference for anything outside it.
 */
export function toWindows1252(text: string): Buffer {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 63;
    if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) bytes.push(code);
    else if (CP1252[char] !== undefined) bytes.push(CP1252[char]);
    else bytes.push(...Buffer.from(`&#${code};`, 'latin1'));
  }
  return Buffer.from(bytes);
}

interface FormFile {
  field: string;
  /** Only its extension matters there, and it comes from the checked kind. */
  filename: string;
  file: CheckedFile;
}

/** multipart/form-data, for the pages that read uploads (aspSmartUpload). */
export function multipart(
  fields: [name: string, value: string][],
  upload: FormFile | null,
): { contentType: string; body: Buffer } {
  const boundary = `----publicsites${randomBytes(16).toString('hex')}`;
  const parts: Buffer[] = [];
  for (const [name, value] of fields) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n`,
        'latin1',
      ),
      toWindows1252(value),
      Buffer.from('\r\n', 'latin1'),
    );
  }
  if (upload) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${upload.field}"; filename="${upload.filename}"\r\n` +
          `Content-Type: ${CONTENT_TYPE[upload.file.kind]}\r\n\r\n`,
        'latin1',
      ),
      upload.file.bytes,
      Buffer.from('\r\n', 'latin1'),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'latin1'));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(parts),
  };
}

const urlencoded = (fields: Record<string, string | number>) => ({
  contentType: 'application/x-www-form-urlencoded',
  body: Buffer.from(
    Object.entries(fields)
      .map(([name, value]) => `${name}=${encodeURIComponent(String(value))}`)
      .join('&'),
    'latin1',
  ),
});

/** Ids go into a form the classic pages turn into SQL: whole numbers only. */
function whole(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 999_999_999) {
    throw new BridgeError('Not an id');
  }
  return value;
}

/** The ID reader's date, MM/DD/YYYY, as a date here. */
function fromClassic(value: unknown): IsoDate | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(
    typeof value === 'string' ? value.trim() : '',
  );
  if (!match) return null;
  return `${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
}

const toClassic = (date: IsoDate) =>
  `${date.slice(5, 7)}/${date.slice(8, 10)}/${date.slice(0, 4)}`;

type Answer = Record<string, unknown>;
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

export type Fetcher = typeof fetch;

/** The ID reader and the questionnaire's PDF take a while. */
const SLOW_MS = 180_000;
const QUICK_MS = 30_000;

/** CLASSIC_BRIDGE_DRIVER=classic: the pages in the classic sites. */
export class ClassicAccountBridge extends AccountBridge {
  private readonly logger = new Logger('ClassicBridge');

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

  async saveQuestionnaire(
    site: SiteId,
    accountId: number,
    fields: QuestionnaireField[],
    attachment: CheckedFile | null,
  ): Promise<void> {
    // The field names are the classic form's own (mhq.asp): mhqupload.asp
    // reads Answer_<idmhq2> and saves every uploaded file it finds.
    const form: [string, string][] = [];
    for (const field of fields) {
      for (const value of field.values) {
        form.push([`Answer_${whole(field.questionId)}`, value]);
      }
    }
    const answer = await this.json(
      site,
      'mhqsave.asp',
      accountId,
      multipart(
        form,
        attachment && {
          field: 'Picture_to_Upload',
          filename: `attachment.${attachment.kind}`,
          file: attachment,
        },
      ),
      SLOW_MS,
    );
    if (answer.ok !== true) throw this.refused(site, 'mhqsave.asp', answer);
  }

  async uploadGovernmentId(
    site: SiteId,
    accountId: number,
    documentTypeId: number,
    image: CheckedFile,
  ): Promise<GovernmentIdOutcome> {
    // The reference the classic form makes up in the browser (makeid(10)).
    const uid = randomBytes(8).toString('hex').slice(0, 10);
    const answer = await this.json(
      site,
      'govid.asp',
      accountId,
      multipart(
        [
          ['uid', uid],
          ['iddp', String(whole(accountId))],
          ['Document_Type', String(whole(documentTypeId))],
        ],
        {
          field: 'Picture_to_Upload',
          filename: `govid.${image.kind}`,
          file: image,
        },
      ),
      SLOW_MS,
    );
    if (answer.ok !== true) {
      return {
        outcome: 'failed',
        code: text(answer.code) || 'failed',
        message: text(answer.message),
      };
    }
    if (answer.outcome === 'needs_expiry') {
      return {
        outcome: 'needs-expiry',
        reason: answer.code === 'no_template' ? 'no-template' : 'no-expiry',
        pending: {
          uid,
          idType: count(answer.idType),
          templateType: text(answer.templateType),
          idNumber: text(answer.idNumber),
        },
      };
    }
    return {
      outcome: 'saved',
      expiresOn: fromClassic(answer.expiry),
      hasPicture: answer.hasPicture === true,
    };
  }

  async confirmGovernmentId(
    site: SiteId,
    accountId: number,
    pending: PendingGovernmentId,
    expiresOn: IsoDate,
  ): Promise<GovernmentIdConfirmation> {
    const answer = await this.json(
      site,
      'govidconfirm.asp',
      accountId,
      urlencoded({
        uid: pending.uid,
        idtype: whole(pending.idType),
        template: pending.templateType,
        number: pending.idNumber,
        expiry: toClassic(expiresOn),
      }),
      QUICK_MS,
    );
    if (answer.ok !== true) {
      return {
        outcome: 'failed',
        code: text(answer.code) || 'failed',
        message: text(answer.message),
      };
    }
    return { outcome: 'saved', hasPicture: answer.hasPicture === true };
  }

  async pictureInfo(site: SiteId, accountId: number): Promise<PictureInfo> {
    const answer = await this.json(
      site,
      'pictureinfo.asp',
      accountId,
      urlencoded({}),
      QUICK_MS,
    );
    if (answer.ok !== true) throw this.refused(site, 'pictureinfo.asp', answer);
    return {
      exists: answer.picture === true,
      width: count(answer.width),
      height: count(answer.height),
    };
  }

  async picture(site: SiteId, accountId: number): Promise<CheckedFile | null> {
    const response = await this.post(
      site,
      'picture.asp',
      accountId,
      urlencoded({}),
      QUICK_MS,
    );
    if (response.status === 404) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    const kind = response.status === 200 ? sniff(bytes) : null;
    if (!kind || kind === 'pdf') {
      this.logger.error(
        `${site} picture.asp: status ${response.status}, ${bytes.length} bytes, not a picture`,
      );
      throw new BridgeError('The classic site did not return a picture');
    }
    return { kind, bytes };
  }

  async uploadPicture(
    site: SiteId,
    accountId: number,
    image: CheckedFile,
  ): Promise<void> {
    const answer = await this.json(
      site,
      'pictureupload.asp',
      accountId,
      multipart([], {
        field: 'Picture_to_Upload',
        filename: `picture.${image.kind}`,
        file: image,
      }),
      QUICK_MS,
    );
    if (answer.ok !== true) {
      throw this.refused(site, 'pictureupload.asp', answer);
    }
  }

  async requestClearId(
    site: SiteId,
    accountId: number,
  ): Promise<ClearIdRequest> {
    // tid=0 is how the classic dashboard asks ttsid.asp for a new pass.
    const answer = await this.json(
      site,
      'clearid.asp?tid=0',
      accountId,
      // No form fields: ttsid.asp may run the classic request filter
      // (control.inc), which blocks the caller's address when a field looks
      // like SQL, and the caller is this server.
      urlencoded({}),
      QUICK_MS,
    );
    if (answer.ok === true) return { outcome: 'requested' };
    if (answer.code === 'no_picture') return { outcome: 'no-picture' };
    if (answer.code === 'picture_too_small') {
      return {
        outcome: 'picture-too-small',
        width: count(answer.width),
        height: count(answer.height),
      };
    }
    throw this.refused(site, 'clearid.asp', answer);
  }

  private refused(site: SiteId, page: string, answer: Answer): BridgeError {
    // The code only: a message can name the person.
    this.logger.error(`${site} ${page}: refused, ${text(answer.code) || '?'}`);
    return new BridgeError('The classic site refused the request');
  }

  private async json(
    site: SiteId,
    page: string,
    accountId: number,
    form: { contentType: string; body: Buffer },
    timeout: number,
  ): Promise<Answer> {
    const response = await this.post(site, page, accountId, form, timeout);
    const body = await response.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(body);
    } catch {
      // Not JSON: an error page, or a redirect to the classic login.
    }
    if (
      response.status !== 200 ||
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      // Never log the body: it can hold a person's data. Status and size only.
      this.logger.error(
        `${site} ${page.split('?')[0]}: status ${response.status}, ${body.length} characters, not an answer`,
      );
      throw new BridgeError('The classic site did not answer as expected');
    }
    return parsed as Answer;
  }

  private async post(
    site: SiteId,
    page: string,
    accountId: number,
    form: { contentType: string; body: Buffer },
    timeout: number,
  ): Promise<Response> {
    const base = this.urls[site];
    if (!base) throw new BridgeError(`No classic bridge URL for ${site}`);
    try {
      return await this.fetcher(`${base}/${page}`, {
        method: 'POST',
        headers: {
          'content-type': form.contentType,
          'x-bridge-key': this.key,
          // Who the call is about. In a header, so a classic page knows it
          // before its upload component reads the body.
          'x-bridge-account': String(whole(accountId)),
        },
        body: new Uint8Array(form.body),
        // The classic pages redirect to their login page when something is
        // missing: that is a failure here, not a page to fetch.
        redirect: 'manual',
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      this.logger.error(
        `${site} ${page.split('?')[0]}: ${describeError(error)}`,
      );
      throw new BridgeError('The classic site did not answer');
    }
  }
}

export type { CheckedFile, FileKind };
