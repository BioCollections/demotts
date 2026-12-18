import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SessionUser } from '../auth/session.types';
import {
  AccountBridge,
  BridgeError,
  type PendingGovernmentId,
} from '../classic/account-bridge';
import { sniff, type CheckedFile, type FileKind } from '../classic/images';
import { CLEAR_ID_MIN_PIXELS } from '../classic/sample-account-bridge';
import { addDays, isIsoDate, todayIn, type IsoDate } from '../common/dates';
import { DashboardSource, type DashboardPerson } from '../dashboard/dashboard';
import { OrderProfiles } from '../orders/sources';
import type { Site, SiteId } from '../site/sites';
import { IdentitySource, type DocumentType } from './identity';

type Upload = { buffer: Buffer; size: number } | undefined;

const MB = 1024 * 1024;
/** Classic govidpicture.asp: 10 MB, JPG, PNG or GIF. */
export const GOVERNMENT_ID_MAX_BYTES = 10 * MB;
const GOVERNMENT_ID_KINDS: FileKind[] = ['jpg', 'png', 'gif'];
/** Classic picture.asp: TTS takes JPG and PNG up to 5 MB, IKMS also GIF up to 10 MB. */
export const PICTURE_RULES: Record<
  SiteId,
  { maxBytes: number; kinds: FileKind[]; words: string }
> = {
  tts: { maxBytes: 5 * MB, kinds: ['jpg', 'png'], words: 'JPG or PNG' },
  ikms: {
    maxBytes: 10 * MB,
    kinds: ['jpg', 'png', 'gif'],
    words: 'JPG, PNG or GIF',
  },
};
/** The largest upload any of these routes reads. */
export const UPLOAD_MAX_BYTES = 10 * MB;

/** How long an upload waits for its expiration date to be typed in. */
const PENDING_MS = 30 * 60_000;
/** Classic govidconfirmsave.asp: a date further away is a slip of the year. */
const EXPIRY_MAX_YEARS = 30;
const PASS_URL = 'https://pub1.pskt.io/';
/** How each site names its pass: TTS Clear ID, IKMS Clear ID. */
const BRAND: Record<SiteId, string> = { tts: 'TTS', ikms: 'IKMS' };

export interface GovernmentIdView {
  /** The ID on file. expiresOn is null when there is none, or it cannot be read. */
  onFile: { expiresOn: IsoDate | null; valid: boolean };
  documentTypes: DocumentType[];
  canUpload: boolean;
  /** An upload that is waiting for its expiration date. */
  pending: { reason: 'no-expiry' | 'no-template'; idNumber: string } | null;
  maxBytes: number;
}

export type GovernmentIdResult =
  | {
      outcome: 'saved';
      expiresOn: IsoDate | null;
      /** Classic GovIdNextPage: on to the profile picture when there is none. */
      next: 'picture' | 'dashboard';
    }
  | {
      outcome: 'needs-expiry';
      reason: 'no-expiry' | 'no-template';
      idNumber: string;
    };

export interface ClearIdView {
  status: DashboardPerson['clearId'];
  canRequest: boolean;
  /** Why it cannot be requested, when it has not been yet. */
  problem: 'no-picture' | 'picture-too-small' | 'unavailable' | null;
  picture: { width: number; height: number } | null;
  minPixels: number;
}

export interface PictureView {
  state: DashboardPerson['picture'];
  canUpload: boolean;
  maxBytes: number;
  kinds: FileKind[];
}

@Injectable()
export class IdentityService {
  private readonly logger = new Logger('Identity');
  private readonly timeZone: string;
  private readonly pending = new Map<
    string,
    {
      at: number;
      reason: 'no-expiry' | 'no-template';
      upload: PendingGovernmentId;
    }
  >();
  /** Uploads in progress: the ID reader works on one per person at a time. */
  private readonly busy = new Set<string>();

  constructor(
    private readonly source: IdentitySource,
    private readonly dashboard: DashboardSource,
    private readonly bridge: AccountBridge,
    private readonly profiles: OrderProfiles,
    config: ConfigService,
  ) {
    this.timeZone =
      config.get<string>('BUSINESS_TIME_ZONE')?.trim() || 'America/New_York';
  }

  /* ---- Government ID (classic govidpicture.asp, govidconfirm.asp) ---- */

  async governmentId(site: Site, user: SessionUser): Promise<GovernmentIdView> {
    const person = await this.person(site, user);
    const waiting = this.waiting(site.id, user.accountId);
    const expiresOn = person.governmentIdExpiresOn;
    return {
      onFile: {
        expiresOn,
        valid: expiresOn !== null && expiresOn >= todayIn(this.timeZone),
      },
      documentTypes: await this.source.documentTypes(),
      canUpload: this.bridge.availableOn(site.id),
      pending: waiting
        ? { reason: waiting.reason, idNumber: waiting.upload.idNumber }
        : null,
      maxBytes: GOVERNMENT_ID_MAX_BYTES,
    };
  }

  /** Classic govidpictureupload.asp: the ID reader reads and files the photo. */
  async uploadGovernmentId(
    site: Site,
    user: SessionUser,
    documentTypeId: number,
    upload: Upload,
  ): Promise<GovernmentIdResult> {
    await this.person(site, user);
    this.requireBridge(site);
    const types = await this.source.documentTypes();
    if (!types.some((type) => type.id === documentTypeId)) {
      throw new BadRequestException({
        code: 'GOVERNMENT_ID_DOCUMENT_TYPE',
        message: 'Please choose the type of document.',
      });
    }
    const image = this.checked(
      upload,
      GOVERNMENT_ID_MAX_BYTES,
      GOVERNMENT_ID_KINDS,
      'The picture of your ID',
      '10 MB',
      'JPG, PNG or GIF',
    );
    const key = `${site.id}:${user.accountId}`;
    // Starting over drops an upload that was waiting for its date.
    this.pending.delete(key);
    const outcome = await this.exclusive(key, () =>
      this.bridge.uploadGovernmentId(
        site.id,
        user.accountId,
        documentTypeId,
        image,
      ),
    );
    if (outcome.outcome === 'failed') throw this.refused(outcome);
    if (outcome.outcome === 'needs-expiry') {
      this.pending.set(key, {
        at: Date.now(),
        reason: outcome.reason,
        upload: outcome.pending,
      });
      return {
        outcome: 'needs-expiry',
        reason: outcome.reason,
        idNumber: outcome.pending.idNumber,
      };
    }
    this.profiles.forget(user.accountId);
    return {
      outcome: 'saved',
      expiresOn: outcome.expiresOn,
      next: outcome.hasPicture ? 'dashboard' : 'picture',
    };
  }

  /** Classic govidconfirmsave.asp: the person reads the date off the card. */
  async confirmGovernmentId(
    site: Site,
    user: SessionUser,
    input: { expiresOn: string; idNumber?: string },
  ): Promise<GovernmentIdResult> {
    await this.person(site, user);
    this.requireBridge(site);
    const key = `${site.id}:${user.accountId}`;
    const waiting = this.waiting(site.id, user.accountId);
    if (!waiting) {
      throw new ConflictException({
        code: 'GOVERNMENT_ID_NO_UPLOAD',
        message:
          'Your upload expired before the expiration date was saved. Please upload your ID again.',
      });
    }
    const expiresOn = input.expiresOn;
    const today = todayIn(this.timeZone);
    if (!isIsoDate(expiresOn)) {
      throw new BadRequestException({
        code: 'GOVERNMENT_ID_EXPIRY_INVALID',
        message: 'Please enter the expiration date printed on your ID.',
      });
    }
    if (expiresOn < today) {
      throw new BadRequestException({
        code: 'GOVERNMENT_ID_EXPIRY_PAST',
        message:
          'That date has already passed. A current, unexpired ID is required. Please check the date, or upload a different ID.',
      });
    }
    if (expiresOn > addDays(today, EXPIRY_MAX_YEARS * 366)) {
      throw new BadRequestException({
        code: 'GOVERNMENT_ID_EXPIRY_FAR',
        message:
          'That date is too far in the future. Please check the year on your ID.',
      });
    }
    // Prefilled from what the reader saw, and editable because a poor read
    // can return a wrong number. An empty box keeps what was read.
    const typed = (input.idNumber ?? '')
      .replace(/[^\x20-\x7e]/g, '')
      .trim()
      .slice(0, 60);
    const upload = typed
      ? { ...waiting.upload, idNumber: typed }
      : waiting.upload;
    const outcome = await this.exclusive(key, () =>
      this.bridge.confirmGovernmentId(
        site.id,
        user.accountId,
        upload,
        expiresOn,
      ),
    );
    this.pending.delete(key);
    if (outcome.outcome === 'failed') throw this.refused(outcome);
    this.profiles.forget(user.accountId);
    return {
      outcome: 'saved',
      expiresOn,
      next: outcome.hasPicture ? 'dashboard' : 'picture',
    };
  }

  /* ---- Profile picture (classic picture.asp, pictureupload.asp) ---- */

  async pictureView(site: Site, user: SessionUser): Promise<PictureView> {
    const person = await this.person(site, user);
    const rules = PICTURE_RULES[site.id];
    return {
      state: person.picture,
      canUpload: this.bridge.availableOn(site.id),
      maxBytes: rules.maxBytes,
      kinds: rules.kinds,
    };
  }

  /** The approved picture. A new upload shows once staff have approved it. */
  async picture(site: Site, user: SessionUser): Promise<CheckedFile> {
    await this.person(site, user);
    this.requireBridge(site);
    const picture = await this.asked(() =>
      this.bridge.picture(site.id, user.accountId),
    );
    if (!picture) {
      throw new NotFoundException({
        code: 'PICTURE_NOT_FOUND',
        message: 'There is no picture on this profile.',
      });
    }
    return picture;
  }

  async uploadPicture(
    site: Site,
    user: SessionUser,
    upload: Upload,
  ): Promise<{ state: 'review' }> {
    await this.person(site, user);
    this.requireBridge(site);
    const rules = PICTURE_RULES[site.id];
    const image = this.checked(
      upload,
      rules.maxBytes,
      rules.kinds,
      'The picture',
      `${rules.maxBytes / MB} MB`,
      rules.words,
    );
    await this.exclusive(`${site.id}:${user.accountId}`, () =>
      this.bridge.uploadPicture(site.id, user.accountId, image),
    );
    return { state: 'review' };
  }

  /* ---- Clear ID (classic tdash.asp 938-967, ttsid.asp, install_passkit.asp) ---- */

  async clearId(site: Site, user: SessionUser): Promise<ClearIdView> {
    const person = await this.person(site, user);
    const view: ClearIdView = {
      status: person.clearId,
      canRequest: false,
      problem: null,
      picture: null,
      minPixels: CLEAR_ID_MIN_PIXELS,
    };
    if (person.clearId !== 'none') return view;
    if (!this.bridge.availableOn(site.id)) {
      return { ...view, problem: 'unavailable' };
    }
    try {
      const info = await this.bridge.pictureInfo(site.id, user.accountId);
      if (!info.exists) return { ...view, problem: 'no-picture' };
      const picture = { width: info.width, height: info.height };
      const large =
        info.width >= CLEAR_ID_MIN_PIXELS && info.height >= CLEAR_ID_MIN_PIXELS;
      return large
        ? { ...view, canRequest: true, picture }
        : { ...view, problem: 'picture-too-small', picture };
    } catch (error) {
      // The dashboard still shows without it.
      if (!(error instanceof BridgeError)) {
        this.logger.error(`Clear ID not read: ${String(error)}`);
      }
      return { ...view, problem: 'unavailable' };
    }
  }

  async requestClearId(site: Site, user: SessionUser): Promise<ClearIdView> {
    const person = await this.person(site, user);
    if (person.clearId !== 'none') {
      throw new ConflictException({
        code: 'CLEAR_ID_ALREADY_REQUESTED',
        message: `Your ${BRAND[site.id]} Clear ID was already requested.`,
      });
    }
    this.requireBridge(site);
    const outcome = await this.exclusive(`${site.id}:${user.accountId}`, () =>
      this.bridge.requestClearId(site.id, user.accountId),
    );
    if (outcome.outcome === 'no-picture') {
      throw new ConflictException({
        code: 'CLEAR_ID_NO_PICTURE',
        message: `Please upload your picture to request your ${BRAND[site.id]} Clear ID.`,
      });
    }
    if (outcome.outcome === 'picture-too-small') {
      throw new ConflictException({
        code: 'CLEAR_ID_PICTURE_TOO_SMALL',
        message: `The required minimum picture size is ${CLEAR_ID_MIN_PIXELS} by ${CLEAR_ID_MIN_PIXELS} pixels. Your current picture is ${outcome.width} by ${outcome.height} pixels. Please change your picture to request your ${BRAND[site.id]} Clear ID.`,
      });
    }
    // A Clear ID changes what ordering offers (coupons need one).
    this.profiles.forget(user.accountId);
    return {
      status: 'requested',
      canRequest: false,
      problem: null,
      picture: null,
      minPixels: CLEAR_ID_MIN_PIXELS,
    };
  }

  /** Where the pass is added to a phone's wallet. Marks it as installed. */
  async installClearId(
    site: Site,
    user: SessionUser,
  ): Promise<{ url: string }> {
    const person = await this.person(site, user);
    const pass =
      person.clearId === 'ready'
        ? await this.source.clearIdPass(site.id, user.accountId)
        : null;
    // The id becomes part of an address the browser is sent to.
    if (!pass || !/^[A-Za-z0-9_-]{1,100}$/.test(pass)) {
      throw new ConflictException({
        code: 'CLEAR_ID_NOT_READY',
        message: `Your ${BRAND[site.id]} Clear ID is not ready to be added yet.`,
      });
    }
    if (this.source.writable) {
      // The pass can be added whether or not the mark is recorded.
      await this.source
        .markClearIdInstalled(site.id, user.accountId)
        .then(() => this.profiles.forget(user.accountId))
        .catch((error) =>
          this.logger.error(`Clear ID not marked installed: ${String(error)}`),
        );
    }
    return { url: `${PASS_URL}${pass}` };
  }

  /* ---- Shared ---- */

  private waiting(site: SiteId, accountId: number) {
    const key = `${site}:${accountId}`;
    const entry = this.pending.get(key);
    if (entry && Date.now() - entry.at > PENDING_MS) {
      this.pending.delete(key);
      return null;
    }
    return entry ?? null;
  }

  /** The file is what it says, by its content, and not too large. */
  private checked(
    upload: Upload,
    maxBytes: number,
    kinds: FileKind[],
    what: string,
    sizeWords: string,
    kindWords: string,
  ): CheckedFile {
    if (!upload || upload.size === 0) {
      throw new BadRequestException({
        code: 'UPLOAD_MISSING',
        message: 'Please choose a picture to upload.',
      });
    }
    if (upload.size > maxBytes) {
      throw new PayloadTooLargeException({
        code: 'UPLOAD_TOO_LARGE',
        message: `${what} can be ${sizeWords} at most.`,
      });
    }
    const kind = sniff(upload.buffer);
    if (!kind || !kinds.includes(kind)) {
      throw new BadRequestException({
        code: 'UPLOAD_TYPE',
        message: `${what} has to be a ${kindWords} file.`,
      });
    }
    return { kind, bytes: upload.buffer };
  }

  /** The classic site's own words for why an ID was not accepted. */
  private refused(outcome: { code: string; message: string }) {
    return new UnprocessableEntityException({
      code: `GOVERNMENT_ID_${outcome.code.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
      message:
        outcome.message.slice(0, 600) ||
        'Government Issued Photo ID cannot be processed, please try again.',
    });
  }

  private requireBridge(site: Site): void {
    if (!this.bridge.availableOn(site.id)) {
      throw new ServiceUnavailableException({
        code: 'UPLOADS_UNAVAILABLE',
        message: 'This is not available right now. Please try again later.',
      });
    }
  }

  private async exclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
    if (this.busy.has(key)) {
      throw new ConflictException({
        code: 'UPLOAD_IN_PROGRESS',
        message: 'Your previous upload is still being processed.',
      });
    }
    this.busy.add(key);
    try {
      return await this.asked(work);
    } finally {
      this.busy.delete(key);
    }
  }

  private async asked<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof BridgeError)) {
        this.logger.error(`Classic bridge call failed: ${String(error)}`);
      }
      throw new BadGatewayException({
        code: 'UPLOAD_FAILED',
        message:
          'We could not process this right now. Please try again in a few minutes.',
      });
    }
  }

  private async person(
    site: Site,
    user: SessionUser,
  ): Promise<DashboardPerson> {
    if (user.kind !== 'talent') {
      throw new ForbiddenException({
        code: 'NOT_FOR_ACCOUNT_TYPE',
        message: 'This is not available for this type of account.',
      });
    }
    if (!this.source.available || !this.dashboard.available) {
      throw new ServiceUnavailableException({
        code: 'ACCOUNT_UNAVAILABLE',
        message: 'This is not available right now.',
      });
    }
    const person = await this.dashboard.person(site.id, user.accountId);
    if (!person) {
      throw new NotFoundException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Account not found',
      });
    }
    return person;
  }
}
