import { AttemptLimiter } from '../auth/attempt-limiter';
import type { SessionUser } from '../auth/session.types';
import { SampleState } from '../common/sample-state';
import { loadDashboardSeed } from '../dashboard/memory-dashboard';
import { Mailer, type OutgoingMail } from '../mail/mailer';
import { loadOrderSeed, MemoryProfiles } from '../orders/memory-order-data';
import type { Site } from '../site/sites';
import { NoSms, SmsSender } from '../sms/sms';
import { MemoryActivation } from './activation';
import {
  ActivationService,
  EMAIL_LIMIT,
  newAccountCode,
  textable,
} from './activation.service';

const PENDING = 900002;
const ACTIVE = 900001;
const site = { id: 'tts', name: 'Talent Testing Service' } as Site;
const talent = (accountId: number): SessionUser => ({
  kind: 'talent',
  accountId,
  email: 'someone@example.test',
  firstName: 'Sample',
  lastName: 'Person',
});

class Outbox extends Mailer {
  sent: OutgoingMail[] = [];
  fail = false;
  send(mail: OutgoingMail) {
    if (this.fail) return Promise.reject(new Error('smtp down'));
    this.sent.push(mail);
    return Promise.resolve();
  }
}

class Phone extends SmsSender {
  readonly available = true;
  texts: { to: string; message: string }[] = [];
  send(to: string, message: string) {
    this.texts.push({ to, message });
    return Promise.resolve();
  }
  lastCode() {
    return /\b(\d{6})\b/.exec(this.texts.at(-1)?.message ?? '')?.[1] ?? '';
  }
}

const failure = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    const e = error as { getStatus(): number; getResponse(): object };
    return { status: e.getStatus(), ...e.getResponse() };
  }
  throw new Error('expected a failure');
};

function setup(sms: SmsSender = new Phone()) {
  const state = new SampleState();
  const source = new MemoryActivation(
    loadDashboardSeed('dev-dashboard-data.json'),
    state,
  );
  const profiles = new MemoryProfiles(
    loadOrderSeed('dev-order-data.json'),
    state,
  );
  const mailer = new Outbox();
  const service = new ActivationService(
    source,
    sms,
    mailer,
    new AttemptLimiter(),
    profiles,
  );
  return { service, mailer, sms: sms as Phone, profiles, state };
}

describe('ActivationService', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('offers email and text to a person who has not activated', async () => {
    const { service } = setup();
    expect(await service.status(talent(PENDING))).toEqual({
      activated: false,
      email: 'pending@example.test',
      phone: '(305) 555-0142',
      channels: { email: true, phone: true },
      emailsLeft: EMAIL_LIMIT,
    });
    expect((await service.status(talent(ACTIVE))).activated).toBe(true);
  });

  it('activates with the emailed code, and ordering then sees it', async () => {
    const { service, mailer, profiles } = setup();
    const sent = await service.send(site, talent(PENDING), 'email');
    expect(sent).toMatchObject({ sentTo: 'pending@example.test' });
    expect(sent.view.emailsLeft).toBe(EMAIL_LIMIT - 1);
    const code = mailer.sent[0].text.split('\n\n')[2];
    expect(code).toMatch(/^[a-z0-9]{5}$/);
    // Never the password, which classic puts in this email.
    expect(mailer.sent[0].text).not.toMatch(/password/i);

    // The same code is sent again, as classic does.
    await service.send(site, talent(PENDING), 'email');
    expect(mailer.sent[1].text).toContain(`\n\n${code}\n\n`);

    expect(
      await service.confirm(site, talent(PENDING), ` ${code.toUpperCase()} `),
    ).toEqual({ activated: true });
    expect((await service.status(talent(PENDING))).activated).toBe(true);
    expect((await profiles.get('tts', PENDING))?.activated).toBe(true);
    expect(mailer.sent.at(-1)?.subject).toMatch(/activated/);
  });

  it('activates with a texted code', async () => {
    const { service, sms } = setup();
    const sent = await service.send(site, talent(PENDING), 'phone');
    expect(sent.sentTo).toBe('(305) 555-0142');
    expect(sms.texts[0].to).toBe('(305) 555-0142');
    expect(sms.texts[0].message).toContain('Talent Testing Service');
    await service.confirm(site, talent(PENDING), sms.lastCode());
    expect((await service.status(talent(PENDING))).activated).toBe(true);
  });

  it('waits a minute between texts', async () => {
    const { service } = setup();
    await service.send(site, talent(PENDING), 'phone');
    expect(
      await failure(service.send(site, talent(PENDING), 'phone')),
    ).toMatchObject({ status: 429, code: 'TOO_MANY_ATTEMPTS' });
  });

  it('drops a texted code after five wrong tries', async () => {
    const { service, sms } = setup();
    await service.send(site, talent(PENDING), 'phone');
    const right = sms.lastCode();
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      expect(
        await failure(service.confirm(site, talent(PENDING), wrong)),
      ).toMatchObject({ status: 400, code: 'WRONG_CODE' });
    }
    expect(
      await failure(service.confirm(site, talent(PENDING), right)),
    ).toMatchObject({ status: 400, code: 'WRONG_CODE' });
  });

  it('locks code entry after ten wrong codes', async () => {
    const { service } = setup();
    for (let i = 0; i < 10; i += 1) {
      await failure(service.confirm(site, talent(PENDING), 'zzzzz'));
    }
    expect(
      await failure(service.confirm(site, talent(PENDING), 'zzzzz')),
    ).toMatchObject({ status: 429 });
  });

  it('stops emailing after the classic limit', async () => {
    const { service } = setup();
    for (let i = 0; i < EMAIL_LIMIT; i += 1) {
      await service.send(site, talent(PENDING), 'email');
    }
    expect((await service.status(talent(PENDING))).channels.email).toBe(false);
    expect(
      await failure(service.send(site, talent(PENDING), 'email')),
    ).toMatchObject({ status: 429 });
  });

  it('does not count an email that could not be sent', async () => {
    const { service, mailer } = setup();
    mailer.fail = true;
    expect(
      await failure(service.send(site, talent(PENDING), 'email')),
    ).toMatchObject({ status: 502, code: 'CODE_NOT_SENT' });
    mailer.fail = false;
    expect((await service.status(talent(PENDING))).emailsLeft).toBe(
      EMAIL_LIMIT,
    );
  });

  it('offers email only when no SMS service is configured', async () => {
    const { service } = setup(new NoSms());
    expect((await service.status(talent(PENDING))).channels).toEqual({
      email: true,
      phone: false,
    });
    expect(
      await failure(service.send(site, talent(PENDING), 'phone')),
    ).toMatchObject({ status: 503, code: 'SMS_UNAVAILABLE' });
  });

  it('is only for talents', async () => {
    const { service } = setup();
    expect(
      await failure(service.status({ ...talent(PENDING), kind: 'producer' })),
    ).toMatchObject({ status: 403 });
  });

  it('makes codes and checks numbers like classic', () => {
    expect(newAccountCode()).toMatch(/^[a-z0-9]{5}$/);
    expect(textable('(305) 555-0142')).toBe(true);
    expect(textable('+36 1 555 0100')).toBe(true);
    expect(textable('555-0142')).toBe(false);
  });
});
