import { deflateSync } from 'zlib';
import { addDays, type IsoDate } from '../common/dates';
import type { SampleState } from '../common/sample-state';
import type { SiteId } from '../site/sites';
import {
  AccountBridge,
  type ClearIdRequest,
  type GovernmentIdConfirmation,
  type GovernmentIdOutcome,
  type PendingGovernmentId,
  type PictureInfo,
  type QuestionnaireField,
} from './account-bridge';
import type { CheckedFile } from './images';

/** The smallest picture a Clear ID can be made from (classic tdash.asp 940). */
export const CLEAR_ID_MIN_PIXELS = 320;

export interface SamplePicture {
  accountId: number;
  width: number;
  height: number;
}

/**
 * CLASSIC_BRIDGE_DRIVER=sample: stand-ins for the classic server, so the
 * pages can be tried with sample data. Nothing leaves this process and
 * nothing is kept after a restart. Never used in production.
 *
 * The sample document types decide what an ID upload does, so every path of
 * the page can be seen:
 *   1  read in full, saved
 *   2  read, but the expiration date has to be typed in
 *   3  a type that is never read automatically: the date is always typed in
 *   4  the document is not recognized
 */
export class SampleAccountBridge extends AccountBridge {
  /** How long a sample questionnaire stays valid. */
  static readonly MHQ_VALID_DAYS = 180;

  constructor(
    private readonly state: SampleState,
    private readonly pictures: SamplePicture[],
    private readonly today: () => IsoDate,
  ) {
    super();
  }

  availableOn(): boolean {
    return true;
  }

  saveQuestionnaire(
    _site: SiteId,
    accountId: number,
    fields: QuestionnaireField[],
    attachment: CheckedFile | null,
  ): Promise<void> {
    this.state.note(accountId, {
      mhqValidUntil: addDays(this.today(), SampleAccountBridge.MHQ_VALID_DAYS),
      mhqAnswers: fields,
      mhqAttachment: attachment !== null,
    });
    return Promise.resolve();
  }

  uploadGovernmentId(
    _site: SiteId,
    accountId: number,
    documentTypeId: number,
  ): Promise<GovernmentIdOutcome> {
    const pending: PendingGovernmentId = {
      uid: 'sample0001',
      idType: documentTypeId,
      templateType: '',
      idNumber: documentTypeId === 2 ? 'X1234567' : '',
    };
    if (documentTypeId === 2 || documentTypeId === 3) {
      return Promise.resolve({
        outcome: 'needs-expiry',
        reason: documentTypeId === 3 ? 'no-template' : 'no-expiry',
        pending,
      });
    }
    if (documentTypeId === 4) {
      return Promise.resolve({
        outcome: 'failed',
        code: 'unreadable',
        message:
          'We could not recognize the document in your photo. Place the ID on a flat surface, hold the camera straight above it rather than at an angle, fit all four corners inside the frame, and avoid glare or shadows across the text.',
      });
    }
    const expiresOn = addDays(this.today(), 4 * 365);
    this.state.note(accountId, { governmentIdExpiresOn: expiresOn });
    return Promise.resolve({
      outcome: 'saved',
      expiresOn,
      hasPicture: this.approved(accountId) !== undefined,
    });
  }

  confirmGovernmentId(
    _site: SiteId,
    accountId: number,
    _pending: PendingGovernmentId,
    expiresOn: IsoDate,
  ): Promise<GovernmentIdConfirmation> {
    this.state.note(accountId, { governmentIdExpiresOn: expiresOn });
    return Promise.resolve({
      outcome: 'saved',
      hasPicture: this.approved(accountId) !== undefined,
    });
  }

  pictureInfo(_site: SiteId, accountId: number): Promise<PictureInfo> {
    const picture = this.approved(accountId);
    return Promise.resolve({
      exists: picture !== undefined,
      width: picture?.width ?? 0,
      height: picture?.height ?? 0,
    });
  }

  picture(_site: SiteId, accountId: number): Promise<CheckedFile | null> {
    const picture = this.approved(accountId);
    return Promise.resolve(
      picture
        ? { kind: 'png', bytes: samplePng(picture.width, picture.height) }
        : null,
    );
  }

  uploadPicture(_site: SiteId, accountId: number): Promise<void> {
    // Staff approve a picture before it shows: the approved one stays.
    this.state.note(accountId, { picture: 'review' });
    return Promise.resolve();
  }

  async requestClearId(
    site: SiteId,
    accountId: number,
  ): Promise<ClearIdRequest> {
    const { exists, width, height } = await this.pictureInfo(site, accountId);
    if (!exists) return { outcome: 'no-picture' };
    if (width < CLEAR_ID_MIN_PIXELS || height < CLEAR_ID_MIN_PIXELS) {
      return { outcome: 'picture-too-small', width, height };
    }
    this.state.note(accountId, { clearId: 'requested' });
    return { outcome: 'requested' };
  }

  private approved(accountId: number): SamplePicture | undefined {
    return this.pictures.find((picture) => picture.accountId === accountId);
  }
}

/* ---- A plain picture of a given size, for the stand-in ---- */

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

/** A grey PNG, width by height pixels. */
export function samplePng(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8); // 8 bits, greyscale
  const row = Buffer.alloc(width + 1, 0xb4);
  row[0] = 0; // no filter
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
