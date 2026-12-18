import { ConfigService } from '@nestjs/config';
import type { SessionUser } from '../auth/session.types';
import {
  SampleAccountBridge,
  samplePng,
} from '../classic/sample-account-bridge';
import { NoAccountBridge } from '../classic/account-bridge';
import { loadAccountSeed } from '../common/account-seed';
import { todayIn } from '../common/dates';
import { SampleState } from '../common/sample-state';
import {
  loadDashboardSeed,
  MemoryDashboard,
} from '../dashboard/memory-dashboard';
import { loadOrderSeed, MemoryProfiles } from '../orders/memory-order-data';
import { orderBlockers } from '../orders/orders.service';
import type { Site } from '../site/sites';
import { MemoryIdentity } from './identity';
import { IdentityService } from './identity.service';

const ZONE = 'America/New_York';
// The service compares dates with the real today, so the sample data does too.
const TODAY = todayIn(ZONE);
const site = (id: 'tts' | 'ikms') => ({ id }) as Site;
const talent = (accountId: number): SessionUser => ({
  kind: 'talent',
  accountId,
  email: 'someone@example.test',
  firstName: 'Sample',
  lastName: 'Person',
});
const file = (buffer: Buffer) => ({ buffer, size: buffer.length });
const png = file(samplePng(8, 8));
const gif = file(Buffer.from('GIF89a' + 'x'.repeat(40)));
const script = file(Buffer.from('<%@ Language=VBScript %><% Execute x %>'));

/** Expired questionnaire and no valid ID: cannot order. Picture 400 by 400. */
const NEEDS_BOTH = 900006;
/** No approved picture: one is waiting for review. */
const NO_PICTURE = 900007;
const PASS_READY = 900005;
const PASS_INSTALLED = 900001;

function setup(options: { bridge?: 'none' } = {}) {
  const state = new SampleState();
  const seed = loadAccountSeed(new ConfigService({}));
  const dashboard = new MemoryDashboard(
    loadDashboardSeed('dev-dashboard-data.json'),
    ZONE,
    () => TODAY,
    state,
  );
  const profiles = new MemoryProfiles(
    loadOrderSeed('dev-order-data.json'),
    state,
  );
  const service = new IdentityService(
    new MemoryIdentity(seed, state),
    dashboard,
    options.bridge === 'none'
      ? new NoAccountBridge()
      : new SampleAccountBridge(state, seed.pictures, () => TODAY),
    profiles,
    new ConfigService({ BUSINESS_TIME_ZONE: ZONE }),
  );
  return { service, state, dashboard, profiles };
}

describe('government ID', () => {
  it('shows what is on file and the documents that can be uploaded', async () => {
    const { service } = setup();
    const view = await service.governmentId(site('tts'), talent(NEEDS_BOTH));
    expect(view.onFile.valid).toBe(false);
    expect(view.canUpload).toBe(true);
    expect(view.pending).toBeNull();
    expect(view.documentTypes.map((type) => type.id)).toEqual([1, 2, 3, 4]);
  });

  it('is for talents only, and says so when the classic site cannot be asked', async () => {
    const { service } = setup({ bridge: 'none' });
    await expect(
      service.governmentId(site('tts'), {
        ...talent(900101),
        kind: 'producer',
      }),
    ).rejects.toMatchObject({ status: 403 });
    const view = await service.governmentId(site('tts'), talent(NEEDS_BOTH));
    expect(view.canUpload).toBe(false);
    await expect(
      service.uploadGovernmentId(site('tts'), talent(NEEDS_BOTH), 1, png),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('takes a picture only: by its content, never by its name', async () => {
    const { service } = setup();
    const upload = (documentTypeId: number, image?: typeof png) =>
      service.uploadGovernmentId(
        site('tts'),
        talent(NEEDS_BOTH),
        documentTypeId,
        image,
      );
    await expect(upload(1, script)).rejects.toMatchObject({
      response: { code: 'UPLOAD_TYPE' },
    });
    await expect(
      upload(1, file(Buffer.from('%PDF-1.7'))),
    ).rejects.toMatchObject({ response: { code: 'UPLOAD_TYPE' } });
    await expect(upload(1, undefined)).rejects.toMatchObject({
      response: { code: 'UPLOAD_MISSING' },
    });
    await expect(
      upload(1, { buffer: png.buffer, size: 10 * 1024 * 1024 + 1 }),
    ).rejects.toMatchObject({ status: 413 });
    await expect(upload(99, png)).rejects.toMatchObject({
      response: { code: 'GOVERNMENT_ID_DOCUMENT_TYPE' },
    });
    await expect(upload(1, gif)).resolves.toMatchObject({ outcome: 'saved' });
  });

  it('files an ID that was read in full, which opens ordering', async () => {
    const { service, profiles } = setup();
    const before = await profiles.get('tts', NEEDS_BOTH);
    expect(orderBlockers(before!).map(({ code }) => code)).toEqual([
      'MHQ_REQUIRED',
      'GOVERNMENT_ID_REQUIRED',
    ]);

    const saved = await service.uploadGovernmentId(
      site('tts'),
      talent(NEEDS_BOTH),
      1,
      png,
    );
    // This person has a picture, so there is nothing left to add.
    expect(saved).toMatchObject({ outcome: 'saved', next: 'dashboard' });

    const view = await service.governmentId(site('tts'), talent(NEEDS_BOTH));
    expect(view.onFile.valid).toBe(true);
    const after = await profiles.get('tts', NEEDS_BOTH);
    expect(orderBlockers(after!).map(({ code }) => code)).toEqual([
      'MHQ_REQUIRED',
    ]);
  });

  it('sends someone without a picture on to add one', async () => {
    const { service } = setup();
    await expect(
      service.uploadGovernmentId(site('tts'), talent(NO_PICTURE), 1, png),
    ).resolves.toMatchObject({ outcome: 'saved', next: 'picture' });
  });

  it('asks for the expiration date when it could not be read', async () => {
    const { service } = setup();
    const who = talent(NEEDS_BOTH);
    const confirm = (expiresOn: string, idNumber?: string) =>
      service.confirmGovernmentId(site('tts'), who, { expiresOn, idNumber });

    // Nothing is waiting yet.
    await expect(confirm('2030-01-01')).rejects.toMatchObject({
      response: { code: 'GOVERNMENT_ID_NO_UPLOAD' },
    });

    await expect(
      service.uploadGovernmentId(site('tts'), who, 2, png),
    ).resolves.toEqual({
      outcome: 'needs-expiry',
      reason: 'no-expiry',
      idNumber: 'X1234567',
    });
    // The page can be left and come back to.
    const view = await service.governmentId(site('tts'), who);
    expect(view.pending).toEqual({ reason: 'no-expiry', idNumber: 'X1234567' });
    expect(view.onFile.valid).toBe(false);
    // It waits for its own person only.
    await expect(
      service.confirmGovernmentId(site('tts'), talent(NO_PICTURE), {
        expiresOn: '2030-01-01',
      }),
    ).rejects.toMatchObject({ response: { code: 'GOVERNMENT_ID_NO_UPLOAD' } });

    await expect(confirm('12/31/2030')).rejects.toMatchObject({
      response: { code: 'GOVERNMENT_ID_EXPIRY_INVALID' },
    });
    await expect(confirm('2020-01-01')).rejects.toMatchObject({
      response: { code: 'GOVERNMENT_ID_EXPIRY_PAST' },
    });
    await expect(confirm('2099-01-01')).rejects.toMatchObject({
      response: { code: 'GOVERNMENT_ID_EXPIRY_FAR' },
    });

    const year = Number(TODAY.slice(0, 4)) + 3;
    await expect(confirm(`${year}-06-30`, ' P 55 ')).resolves.toEqual({
      outcome: 'saved',
      expiresOn: `${year}-06-30`,
      next: 'dashboard',
    });
    const after = await service.governmentId(site('tts'), who);
    expect(after.pending).toBeNull();
    expect(after.onFile).toEqual({ expiresOn: `${year}-06-30`, valid: true });
    // Saved once: the same upload cannot be confirmed again.
    await expect(confirm(`${year}-06-30`)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('passes on why the reader did not accept a photo', async () => {
    const { service } = setup();
    await expect(
      service.uploadGovernmentId(site('tts'), talent(NEEDS_BOTH), 4, png),
    ).rejects.toMatchObject({
      status: 422,
      response: { code: 'GOVERNMENT_ID_UNREADABLE' },
    });
    const view = await service.governmentId(site('tts'), talent(NEEDS_BOTH));
    expect(view.pending).toBeNull();
    expect(view.onFile.valid).toBe(false);
  });
});

describe('profile picture', () => {
  it('follows each site: TTS takes JPG and PNG, IKMS also GIF', async () => {
    const { service } = setup();
    const tts = await service.pictureView(site('tts'), talent(NEEDS_BOTH));
    expect(tts).toMatchObject({
      state: 'approved',
      kinds: ['jpg', 'png'],
      maxBytes: 5 * 1024 * 1024,
    });
    await expect(
      service.uploadPicture(site('tts'), talent(NEEDS_BOTH), gif),
    ).rejects.toMatchObject({ response: { code: 'UPLOAD_TYPE' } });
    await expect(
      service.uploadPicture(site('ikms'), talent(NEEDS_BOTH), gif),
    ).resolves.toEqual({ state: 'review' });
    await expect(
      service.uploadPicture(site('tts'), talent(NEEDS_BOTH), script),
    ).rejects.toMatchObject({ response: { code: 'UPLOAD_TYPE' } });
  });

  it('goes to review, and the approved picture stays until then', async () => {
    const { service } = setup();
    const who = talent(NEEDS_BOTH);
    const shown = await service.picture(site('tts'), who);
    expect(shown.kind).toBe('png');
    await service.uploadPicture(site('tts'), who, png);
    expect((await service.pictureView(site('tts'), who)).state).toBe('review');
    await expect(service.picture(site('tts'), who)).resolves.toMatchObject({
      kind: 'png',
    });
  });

  it('has nothing to show for someone without an approved picture', async () => {
    const { service } = setup();
    await expect(
      service.picture(site('tts'), talent(NO_PICTURE)),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('Clear ID', () => {
  it('can be requested with an approved picture of 320 pixels or more', async () => {
    const { service, dashboard } = setup();
    const who = talent(NEEDS_BOTH);
    await expect(service.clearId(site('tts'), who)).resolves.toEqual({
      status: 'none',
      canRequest: true,
      problem: null,
      picture: { width: 400, height: 400 },
      minPixels: 320,
    });
    await expect(
      service.requestClearId(site('tts'), who),
    ).resolves.toMatchObject({ status: 'requested', canRequest: false });
    expect((await dashboard.person('tts', NEEDS_BOTH))?.clearId).toBe(
      'requested',
    );
    await expect(
      service.requestClearId(site('tts'), who),
    ).rejects.toMatchObject({
      response: { code: 'CLEAR_ID_ALREADY_REQUESTED' },
    });
  });

  it('waits for a picture', async () => {
    const { service } = setup();
    const who = talent(NO_PICTURE);
    await expect(service.clearId(site('tts'), who)).resolves.toMatchObject({
      canRequest: false,
      problem: 'no-picture',
    });
    await expect(
      service.requestClearId(site('tts'), who),
    ).rejects.toMatchObject({ response: { code: 'CLEAR_ID_NO_PICTURE' } });
  });

  it('is not offered when the classic site cannot be asked', async () => {
    const { service } = setup({ bridge: 'none' });
    await expect(
      service.clearId(site('tts'), talent(NEEDS_BOTH)),
    ).resolves.toMatchObject({ canRequest: false, problem: 'unavailable' });
    await expect(
      service.requestClearId(site('tts'), talent(NEEDS_BOTH)),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('is added to a wallet only when it is ready, and only from the pass host', async () => {
    const { service, dashboard } = setup();
    await expect(
      service.installClearId(site('tts'), talent(NEEDS_BOTH)),
    ).rejects.toMatchObject({ response: { code: 'CLEAR_ID_NOT_READY' } });
    await expect(
      service.installClearId(site('tts'), talent(PASS_INSTALLED)),
    ).rejects.toMatchObject({ response: { code: 'CLEAR_ID_NOT_READY' } });

    const { url } = await service.installClearId(
      site('tts'),
      talent(PASS_READY),
    );
    expect(url).toBe('https://pub1.pskt.io/samplepass900005');
    expect((await dashboard.person('tts', PASS_READY))?.clearId).toBe(
      'installed',
    );
  });
});
