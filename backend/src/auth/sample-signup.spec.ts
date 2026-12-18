import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { MemoryAccountDirectory } from '../accounts/memory-account-directory';
import { SampleState } from '../common/sample-state';
import {
  EMPTY_DASHBOARD_SEED,
  MemoryDashboard,
} from '../dashboard/memory-dashboard';
import type { Database } from '../db/database';
import { EMPTY_SEED, MemoryProfiles } from '../orders/memory-order-data';
import { Sites } from '../site/sites';
import { AttemptLimiter } from './attempt-limiter';
import { SignupDto } from './dto/signup.dto';
import { verifyPassword } from './password';
import { SessionService } from './session.service';
import { MemorySessionStore } from './session.types';
import { SignupService } from './signup.service';

process.env.BCRYPT_COST = '4';
const meta = { ip: '192.0.2.1', userAgent: 'sample-signup-test' };
const form = {
  firstName: 'Jamie',
  lastName: 'Castillo',
  birthDate: '1992-04-10',
  gender: '1',
  title: '1',
  stageName: 'Jamie C',
  agent: '802',
  language: 'en',
  email: 'Jamie@example.test',
  confirmEmail: 'jamie@example.test',
  password: 'Example123!',
  confirmPassword: 'Example123!',
  phone: '+13235550142',
  address: '500 Sample Ave',
  country: '3',
  postalCode: '90001',
  city: 'Los Angeles',
  state: 'California',
  consent: true,
};

/** Demo build: sign-up with sample data only; the database is never asked. */
function setup() {
  const config = new ConfigService({
    TTS_ORIGINS: 'https://test.example',
    ACCOUNTS_DRIVER: 'memory',
    ORDER_DATA_DRIVER: 'memory',
  });
  const query = jest.fn(() => Promise.reject(new Error('no database')));
  const write = jest.fn(() => Promise.reject(new Error('no database')));
  const db = {
    writable: false,
    query,
    write,
  } as unknown as Database;
  const accounts = new MemoryAccountDirectory([
    {
      kind: 'talent',
      id: 900001,
      email: 'talent@example.test',
      firstName: 'Dana',
      lastName: 'Rivera',
      password: 'demo1234',
      activated: true,
    },
  ]);
  const state = new SampleState();
  const service = new SignupService(
    db,
    config,
    new AttemptLimiter(),
    new SessionService(new MemorySessionStore(), config),
    { record: jest.fn() },
    accounts,
    state,
  );
  return {
    service,
    accounts,
    state,
    query,
    write,
    site: new Sites(config).get('tts'),
  };
}

const signupDto = (changes: Partial<typeof form> = {}) =>
  plainToInstance(SignupDto, { ...form, ...changes });

describe('SignupService with sample data', () => {
  it('offers the sample lists and knows a few postal codes', async () => {
    const { service, site, query } = setup();
    const options = await service.options(site, meta.ip);
    expect(options.countries.map((c) => c.id)).toEqual(['46', '3']);
    expect(options.agents[0]).toEqual({ id: '0', name: 'None' });
    await expect(
      service.postal(site, meta.ip, { country: '3', postalCode: '90001' }),
    ).resolves.toEqual([{ city: 'Los Angeles', state: 'California' }]);
    await expect(
      service.postal(site, meta.ip, { country: '46', postalCode: 'm5v2t6' }),
    ).resolves.toEqual([{ city: 'Toronto', state: 'Ontario' }]);
    await expect(
      service.postal(site, meta.ip, { country: '3', postalCode: '12345' }),
    ).resolves.toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('creates an account that signs in, with a dashboard and order profile', async () => {
    const { service, accounts, state, write, site } = setup();
    const { user } = await service.signup(site, signupDto(), meta);
    expect(user).toEqual({
      kind: 'talent',
      accountId: 910001,
      email: 'jamie@example.test',
      firstName: 'Jamie',
      lastName: 'Castillo',
    });
    expect(write).not.toHaveBeenCalled();

    const account = await accounts.findByEmail('talent', 'jamie@example.test');
    expect(account?.activated).toBe(true);
    await expect(
      verifyPassword('Example123!', account?.password ?? ''),
    ).resolves.toBe(true);

    const dashboard = new MemoryDashboard(
      EMPTY_DASHBOARD_SEED,
      'America/New_York',
      () => '2026-12-18',
      state,
    );
    const person = await dashboard.person('tts', 910001);
    expect(person).toMatchObject({
      title: 'Mr.',
      sex: 'Male',
      stageNames: ['Jamie C'],
      agent: { state: 'named', name: 'Example Management Group' },
      address: {
        city: 'Los Angeles',
        state: 'California',
        postalCode: '90001',
      },
      activated: true,
      mhq: { status: 'none', date: null },
      governmentIdExpiresOn: null,
    });

    const profiles = new MemoryProfiles(EMPTY_SEED, state);
    await expect(profiles.get('tts', 910001)).resolves.toMatchObject({
      activated: true,
      mhqValid: false,
      governmentIdValid: false,
      hasOrderedBefore: false,
      agentId: 802,
    });
  });

  it('refuses a taken email and the same person twice', async () => {
    const { service, site } = setup();
    await expect(
      service.signup(
        site,
        signupDto({
          email: 'talent@example.test',
          confirmEmail: 'talent@example.test',
        }),
        meta,
      ),
    ).rejects.toMatchObject({ response: { code: 'EMAIL_REGISTERED' } });
    await service.signup(site, signupDto(), meta);
    await expect(
      service.signup(
        site,
        signupDto({
          email: 'other@example.test',
          confirmEmail: 'other@example.test',
        }),
        meta,
      ),
    ).rejects.toMatchObject({ response: { code: 'PERSON_REGISTERED' } });
  });

  it('checks the city against the sample postal lookup', async () => {
    const { service, site } = setup();
    await expect(
      service.signup(
        site,
        signupDto({ city: 'Miami', state: 'Florida' }),
        meta,
      ),
    ).rejects.toMatchObject({
      message: 'Select a city and state matching your postal code.',
    });
  });
});
