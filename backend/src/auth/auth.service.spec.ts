import { ConfigService } from '@nestjs/config';
import { MemoryAccountDirectory } from '../accounts/memory-account-directory';
import { Mailer, type OutgoingMail } from '../mail/mailer';
import { Sites } from '../site/sites';
import { AttemptLimiter } from './attempt-limiter';
import { AuthService } from './auth.service';
import { CaptchaVerifier, NoCaptchaVerifier } from './captcha';
import { LoginAudit, type LoginAttempt } from './login-audit';
import { hashPassword, isBcryptHash, verifyPassword } from './password';
import { MemoryResetTokenStore } from './reset-tokens';
import { SessionService } from './session.service';
import { MemorySessionStore } from './session.types';

process.env.BCRYPT_COST = '4';

class CapturingMailer extends Mailer {
  sent: OutgoingMail[] = [];
  send(mail: OutgoingMail): Promise<void> {
    this.sent.push(mail);
    return Promise.resolve();
  }
}

class CapturingAudit extends LoginAudit {
  attempts: LoginAttempt[] = [];
  record(attempt: LoginAttempt): Promise<void> {
    this.attempts.push(attempt);
    return Promise.resolve();
  }
}

class RejectingCaptcha extends CaptchaVerifier {
  readonly enabled = true;
  verify(): Promise<boolean> {
    return Promise.resolve(false);
  }
}

const meta = { ip: '203.0.113.7', userAgent: 'jest' };
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
const tokenFrom = (mail: OutgoingMail) =>
  /reset-password#(\S+)/.exec(mail.text)?.[1] ?? '';

async function setup(captcha: CaptchaVerifier = new NoCaptchaVerifier()) {
  const config = new ConfigService({});
  const sites = new Sites(config);
  const accounts = new MemoryAccountDirectory([
    {
      kind: 'talent',
      id: 1,
      email: 'legacy@example.test',
      firstName: 'Legacy',
      lastName: 'Plain',
      password: 'Plaintext-1',
      activated: true,
    },
    {
      kind: 'talent',
      id: 2,
      email: 'hashed@example.test',
      firstName: 'Hashed',
      lastName: 'User',
      password: await hashPassword('Hashed-pass-1'),
      activated: true,
    },
    {
      kind: 'talent',
      id: 3,
      email: 'pending@example.test',
      firstName: 'Pending',
      lastName: 'User',
      password: 'Plaintext-3',
      activated: false,
    },
    {
      kind: 'talent',
      id: 4,
      email: 'blocked@example.test',
      firstName: 'Blocked',
      lastName: 'User',
      password: 'Plaintext-4',
      activated: true,
      blocked: true,
    },
    {
      kind: 'producer',
      id: 10,
      email: 'producer@example.test',
      firstName: 'Pro',
      lastName: 'Ducer',
      company: 'Example Studio',
      password: 'Plaintext-10',
      activated: true,
    },
    {
      kind: 'producer',
      id: 11,
      email: 'disabled@example.test',
      firstName: 'Dis',
      lastName: 'Abled',
      company: 'Closed Studio',
      password: 'Plaintext-11',
      activated: true,
      disabled: true,
    },
    {
      kind: 'producer',
      id: 12,
      email: 'pending-producer@example.test',
      firstName: 'Not',
      lastName: 'Yet',
      company: 'New Studio',
      password: 'Plaintext-12',
      activated: false,
    },
  ]);
  const sessions = new SessionService(new MemorySessionStore(), config);
  const mailer = new CapturingMailer();
  const audit = new CapturingAudit();
  const auth = new AuthService(
    accounts,
    sessions,
    new AttemptLimiter(),
    captcha,
    new MemoryResetTokenStore(),
    audit,
    mailer,
    sites,
  );
  return {
    auth,
    sessions,
    accounts,
    mailer,
    audit,
    tts: sites.get('tts'),
    ikms: sites.get('ikms'),
  };
}

describe('AuthService', () => {
  it('signs in a legacy plaintext account and a hashed one', async () => {
    const { auth, sessions, tts, audit } = await setup();
    const legacy = await auth.login(
      tts,
      { email: 'legacy@example.test', password: 'Plaintext-1' },
      meta,
    );
    expect(legacy.user).toMatchObject({
      kind: 'talent',
      accountId: 1,
      firstName: 'Legacy',
    });
    expect(legacy.user).not.toHaveProperty('password');
    expect(await sessions.resolve(tts, legacy.token)).not.toBeNull();

    const hashed = await auth.login(
      tts,
      { email: 'hashed@example.test', password: 'Hashed-pass-1' },
      meta,
    );
    expect(hashed.user.accountId).toBe(2);
    expect(audit.attempts.map((attempt) => attempt.success)).toEqual([
      true,
      true,
    ]);
  });

  describe('silent bcrypt migration', () => {
    /** The upgrade runs in the background; wait for it, up to a second. */
    async function storedPassword(
      accounts: MemoryAccountDirectory,
      kind: 'talent' | 'producer',
      email: string,
      until: (value: string | null | undefined) => boolean,
    ) {
      let value: string | null | undefined;
      for (let i = 0; i < 50; i++) {
        value = (await accounts.findByEmail(kind, email))?.password;
        if (until(value)) break;
        await flush();
      }
      return value;
    }

    it('hashes a plaintext password after a correct sign-in, and it keeps working', async () => {
      const { auth, accounts, tts } = await setup();
      const login = { email: 'legacy@example.test', password: 'Plaintext-1' };
      await auth.login(tts, login, meta);
      const stored = await storedPassword(
        accounts,
        'talent',
        login.email,
        isBcryptHash,
      );
      expect(isBcryptHash(stored)).toBe(true);
      expect(await verifyPassword('Plaintext-1', stored)).toBe(true);
      // Same password, now checked against the hash; wrong ones still fail.
      expect((await auth.login(tts, login, meta)).user.accountId).toBe(1);
      await expect(
        auth.login(tts, { ...login, password: 'plaintext-1' }, meta),
      ).rejects.toMatchObject({ status: 401 });
    });

    it('also hashes producers, and accounts not activated yet', async () => {
      const { auth, accounts, tts } = await setup();
      await auth.login(
        tts,
        {
          email: 'producer@example.test',
          password: 'Plaintext-10',
          kind: 'producer',
        },
        meta,
      );
      // A talent who has not activated yet still signs in (see below).
      await auth.login(
        tts,
        { email: 'pending@example.test', password: 'Plaintext-3' },
        meta,
      );
      for (const [kind, email] of [
        ['producer', 'producer@example.test'],
        ['talent', 'pending@example.test'],
      ] as const) {
        expect(
          isBcryptHash(
            await storedPassword(accounts, kind, email, isBcryptHash),
          ),
        ).toBe(true);
      }
    });

    it('changes nothing after a wrong password, or for a password already hashed', async () => {
      const { auth, accounts, tts } = await setup();
      const hashedBefore = (
        await accounts.findByEmail('talent', 'hashed@example.test')
      )?.password;
      await expect(
        auth.login(
          tts,
          { email: 'legacy@example.test', password: 'wrong' },
          meta,
        ),
      ).rejects.toMatchObject({ status: 401 });
      await auth.login(
        tts,
        { email: 'hashed@example.test', password: 'Hashed-pass-1' },
        meta,
      );
      await flush();
      await flush();
      expect(
        (await accounts.findByEmail('talent', 'legacy@example.test'))?.password,
      ).toBe('Plaintext-1');
      expect(
        (await accounts.findByEmail('talent', 'hashed@example.test'))?.password,
      ).toBe(hashedBefore);
    });

    it('signs the person in even when the upgrade fails', async () => {
      const { auth, accounts, tts } = await setup();
      jest
        .spyOn(accounts, 'upgradePassword')
        .mockRejectedValue(new Error('UPDATE permission denied'));
      const { user } = await auth.login(
        tts,
        { email: 'legacy@example.test', password: 'Plaintext-1' },
        meta,
      );
      expect(user.accountId).toBe(1);
      await flush();
      expect(
        (await accounts.findByEmail('talent', 'legacy@example.test'))?.password,
      ).toBe('Plaintext-1');
    });

    it('never overwrites a password that changed in the meantime', async () => {
      const { accounts } = await setup();
      const hash = await hashPassword('Plaintext-1');
      // Someone changed the password after it was read: the swap is refused.
      expect(
        await accounts.upgradePassword('talent', 1, 'Old-password', hash),
      ).toBe(false);
      expect(
        (await accounts.findByEmail('talent', 'legacy@example.test'))?.password,
      ).toBe('Plaintext-1');
      expect(
        await accounts.upgradePassword('talent', 1, 'Plaintext-1', hash),
      ).toBe(true);
    });
  });

  it('gives one answer for a wrong password, an unknown email and a blocked account', async () => {
    const { auth, tts } = await setup();
    for (const [email, password] of [
      ['legacy@example.test', 'plaintext-1'], // passwords are case-sensitive
      ['nobody@example.test', 'Plaintext-1'],
      ['blocked@example.test', 'Plaintext-4'],
    ]) {
      await expect(
        auth.login(tts, { email, password }, meta),
      ).rejects.toMatchObject({
        status: 401,
        response: { code: 'INVALID_CREDENTIALS' },
      });
    }
  });

  it('signs in a talent who has not activated yet', async () => {
    const { auth, tts } = await setup();
    const { user } = await auth.login(
      tts,
      { email: 'pending@example.test', password: 'Plaintext-3' },
      meta,
    );
    expect(user).toMatchObject({ kind: 'talent', accountId: 3 });
  });

  it('reports a not-activated producer only after the right password', async () => {
    const { auth, tts } = await setup();
    const as = {
      email: 'pending-producer@example.test',
      kind: 'producer' as const,
    };
    await expect(
      auth.login(tts, { ...as, password: 'wrong-password' }, meta),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      auth.login(tts, { ...as, password: 'Plaintext-12' }, meta),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'ACCOUNT_NOT_ACTIVATED' },
    });
  });

  it('reports a disabled account only after the right password', async () => {
    const { auth, tts, audit, mailer } = await setup();
    const as = { email: 'disabled@example.test', kind: 'producer' as const };
    await expect(
      auth.login(tts, { ...as, password: 'wrong-password' }, meta),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'INVALID_CREDENTIALS' },
    });
    await expect(
      auth.login(tts, { ...as, password: 'Plaintext-11' }, meta),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'ACCOUNT_DISABLED' },
    });
    expect(audit.attempts.at(-1)).toMatchObject({
      accountId: 11,
      success: false,
      reason: 'disabled',
    });
    // No reset link for a login that is switched off.
    await auth.forgotPassword(tts, as, meta);
    await flush();
    expect(mailer.sent).toHaveLength(0);
  });

  it('keeps account kinds and sites apart', async () => {
    const { auth, sessions, tts, ikms } = await setup();
    // A producer cannot sign in through the talent form, nor on iKnowMyStatus at all.
    await expect(
      auth.login(
        tts,
        { email: 'producer@example.test', password: 'Plaintext-10' },
        meta,
      ),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      auth.login(
        ikms,
        {
          email: 'producer@example.test',
          password: 'Plaintext-10',
          kind: 'producer',
        },
        meta,
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: { code: 'UNSUPPORTED_ACCOUNT_TYPE' },
    });
    const producer = await auth.login(
      tts,
      {
        email: 'producer@example.test',
        password: 'Plaintext-10',
        kind: 'producer',
      },
      meta,
    );
    expect(producer.user.company).toBe('Example Studio');
    // A session started on one site is not a session on the other.
    expect(await sessions.resolve(ikms, producer.token)).toBeNull();
  });

  it('locks an account for a while after five wrong passwords', async () => {
    const { auth, tts } = await setup();
    const wrong = { email: 'legacy@example.test', password: 'nope' };
    for (let i = 0; i < 5; i++) {
      await expect(auth.login(tts, wrong, meta)).rejects.toMatchObject({
        status: 401,
      });
    }
    await expect(
      auth.login(
        tts,
        { email: 'legacy@example.test', password: 'Plaintext-1' },
        meta,
      ),
    ).rejects.toMatchObject({
      status: 429,
      response: { code: 'TOO_MANY_ATTEMPTS' },
    });
  });

  it('refuses sign-in when the bot check fails', async () => {
    const { auth, tts } = await setup(new RejectingCaptcha());
    await expect(
      auth.login(
        tts,
        { email: 'legacy@example.test', password: 'Plaintext-1' },
        meta,
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: { code: 'CAPTCHA_FAILED' },
    });
  });

  it('ends idle and over-age sessions', async () => {
    const { auth, sessions, tts } = await setup();
    const { token } = await auth.login(
      tts,
      { email: 'legacy@example.test', password: 'Plaintext-1' },
      meta,
    );
    const now = Date.now();
    expect(
      await sessions.resolve(tts, token, now + 29 * 60_000),
    ).not.toBeNull();
    // 29 minutes later it was touched; 31 minutes after that it is idle.
    expect(await sessions.resolve(tts, token, now + 61 * 60_000)).toBeNull();
    expect(await sessions.resolve(tts, token, now)).toBeNull();
  });

  it('resets a password once, hashes it and signs the account out', async () => {
    const { auth, sessions, accounts, mailer, tts, ikms } = await setup();
    const before = await auth.login(
      tts,
      { email: 'legacy@example.test', password: 'Plaintext-1' },
      meta,
    );

    await auth.forgotPassword(tts, { email: 'nobody@example.test' }, meta);
    await auth.forgotPassword(tts, { email: 'legacy@example.test' }, meta);
    await flush();
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0].to).toBe('legacy@example.test');
    expect(mailer.sent[0].text).toContain(
      'http://localhost:3021/reset-password#',
    );
    const token = tokenFrom(mailer.sent[0]);

    expect(await auth.resetTokenValid(tts, token)).toBe(true);
    expect(await auth.resetTokenValid(ikms, token)).toBe(false);
    await expect(
      auth.resetPassword(tts, { token, password: 'short' }),
    ).rejects.toMatchObject({
      response: { code: 'WEAK_PASSWORD' },
    });

    await auth.resetPassword(tts, { token, password: 'A-new-password-1' });
    const stored = await accounts.findByEmail('talent', 'legacy@example.test');
    expect(isBcryptHash(stored?.password)).toBe(true);
    expect(await sessions.resolve(tts, before.token)).toBeNull();

    await expect(
      auth.resetPassword(tts, { token, password: 'Another-password-1' }),
    ).rejects.toMatchObject({ response: { code: 'RESET_LINK_INVALID' } });
    await expect(
      auth.login(
        tts,
        { email: 'legacy@example.test', password: 'Plaintext-1' },
        meta,
      ),
    ).rejects.toMatchObject({ status: 401 });
    const after = await auth.login(
      tts,
      { email: 'legacy@example.test', password: 'A-new-password-1' },
      meta,
    );
    expect(after.user.accountId).toBe(1);
  });

  it('stops sending reset emails to one account after three in an hour', async () => {
    const { auth, mailer, tts } = await setup();
    for (let i = 0; i < 5; i++) {
      await auth.forgotPassword(tts, { email: 'legacy@example.test' }, meta);
    }
    await flush();
    expect(mailer.sent).toHaveLength(3);
  });
});
