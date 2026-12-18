import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Database, Queryable } from '../db/database';
import { Sites } from '../site/sites';
import { AttemptLimiter } from './attempt-limiter';
import { SignupDto } from './dto/signup.dto';
import { SessionService } from './session.service';
import { MemorySessionStore } from './session.types';
import {
  SignupService,
  postalCode,
  signupPasswordValid,
} from './signup.service';
import { verifyPassword } from './password';

process.env.BCRYPT_COST = '4';
const meta = { ip: '192.0.2.1', userAgent: 'signup-test' };
const dto = plainToInstance(SignupDto, {
  firstName: 'Test',
  lastName: 'Person',
  birthDate: '1995-11-13',
  gender: '1',
  title: '1',
  stageName: 'Example',
  agent: '0',
  language: 'en',
  email: 'Test@example.test',
  confirmEmail: 'test@example.test',
  password: 'Example123!',
  confirmPassword: 'Example123!',
  phone: '+13055550100',
  address: 'Example St',
  country: '3',
  postalCode: '33101',
  city: 'Miami',
  state: 'Florida',
  consent: true,
  captchaToken: 'example',
});

function setup(
  duplicate: boolean | 'person' = false,
  secret = 'secret',
  local = true,
) {
  const config = new ConfigService({
    TTS_ORIGINS: 'https://test.example',
    SIGNUP_RECAPTCHA_SECRET: secret,
    GEONAMES_USERNAME: 'test',
    SIGNUP_RECAPTCHA_SITE_KEY: 'site',
    ACCOUNTS_DRIVER: 'database',
    ORDER_DATA_DRIVER: 'database',
  });
  const sites = new Sites(config);
  const sessions = new SessionService(new MemorySessionStore(), config);
  const query = jest
    .fn()
    .mockResolvedValueOnce(
      duplicate ? [{ emailTaken: duplicate === 'person' ? 0 : 1 }] : [],
    )
    .mockResolvedValueOnce([
      {
        id: 8,
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email,
      },
    ]);
  const write = jest.fn((work: (tx: Queryable) => Promise<number>) =>
    work({ query, execute: jest.fn() }),
  );
  const db = {
    writable: true,
    write,
    query: jest
      .fn()
      .mockResolvedValueOnce([{ id: '3', code: 'US' }])
      .mockResolvedValueOnce([{ id: '1' }])
      .mockResolvedValueOnce([{ id: 'en' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(
        local ? [{ city: 'Miami', state: 'Florida' }] : [],
      ),
  } as unknown as Database;
  const service = new SignupService(
    db,
    config,
    new AttemptLimiter(),
    sessions,
    { record: jest.fn() },
  );
  const site = sites.get('tts');
  return {
    site,
    sites,
    sessions,
    service,
    query,
    write,
    submit: (changes: Partial<SignupDto> = {}) =>
      service.signup(site, { ...dto, ...changes }, meta),
  };
}

beforeEach(() => {
  jest
    .spyOn(global, 'fetch')
    .mockImplementation(() =>
      Promise.resolve(
        Response.json({ success: true, hostname: 'test.example' }),
      ),
    );
});
afterEach(() => {
  jest.restoreAllMocks();
});

it('validates registration fields, terms and password rules', async () => {
  expect(await validate(dto)).toHaveLength(0);
  expect(
    (
      await validate(
        plainToInstance(SignupDto, {
          ...dto,
          consent: false,
          phone: 'invalid',
          lastName: '  ',
        }),
      )
    ).map((e) => e.property),
  ).toEqual(expect.arrayContaining(['consent', 'phone', 'lastName']));
  for (const weak of [
    'tiny1A!',
    'abcd1234!',
    'ABCD1234!',
    'Example!',
    'Example1',
    'Example1$',
    'Example1 ',
    'Example1!' + 'é'.repeat(33),
  ])
    expect(signupPasswordValid(weak)).toBe(false);
  expect(signupPasswordValid(dto.password)).toBe(true);
  expect(postalCode({ country: '46', postalCode: 'k1a0b1' })).toBe('K1A 0B1');
  expect(() => postalCode({ country: '3', postalCode: 'ABCDE' })).toThrow();
});
it('saves only a bcrypt hash and opens a real talent session for the inserted id', async () => {
  const { submit, query, sessions, site } = setup();
  const { token, user } = await submit();
  expect(user).toEqual({
    accountId: 8,
    kind: 'talent',
    firstName: 'Test',
    lastName: 'Person',
    email: 'test@example.test',
  });
  expect((await sessions.resolve(site, token))?.user).toEqual(user);
  const params = (query.mock.calls[1] as [string, Record<string, string>])[1];
  expect(Object.values(params)).not.toContain(dto.password);
  expect(await verifyPassword(dto.password, params.hash)).toBe(true);
});
it('rejects duplicate records before insert, saying which rule matched', async () => {
  const { submit, query } = setup(true);
  await expect(submit()).rejects.toMatchObject({
    status: 409,
    response: {
      code: 'EMAIL_REGISTERED',
      message:
        'This email address is already registered. Sign in, or reset your password if you have forgotten it.',
    },
  });
  expect(query).toHaveBeenCalledTimes(1);
  expect((query.mock.calls[0] as [string])[0]).toContain(
    'ORDER BY emailTaken DESC',
  );
  await expect(setup('person').submit()).rejects.toMatchObject({
    status: 409,
    response: {
      code: 'PERSON_REGISTERED',
      message:
        'An account with this name and date of birth is already registered. Sign in with that account, or contact us if you need help.',
    },
  });
});
// TEMP(captcha): the missing-key (503) and wrong-host (400) checks are off
// while signup runs without reCAPTCHA. Restore them with the CAPTCHA.
it('refuses signup on other sites', async () => {
  const { service, sites, write } = setup();
  // await expect(setup(false, '').submit()).rejects.toMatchObject({
  //   status: 503,
  // });
  await expect(
    service.signup(sites.get('ikms'), dto, meta),
  ).rejects.toMatchObject({ status: 404 });
  // jest
  //   .mocked(global.fetch)
  //   .mockResolvedValueOnce(
  //     Response.json({ success: true, hostname: 'wrong.example' }),
  //   );
  // await expect(submit()).rejects.toMatchObject({ status: 400 });
  expect(write).not.toHaveBeenCalled();
});
it('rejects tampered choices, dates, confirmations and addresses', async () => {
  for (const change of [
    { agent: '42' },
    { birthDate: '2001-02-29' },
    { birthDate: '2023-01-01' },
    { confirmPassword: 'wrong' },
    { city: 'Tampa' },
    { state: '1037' },
    { state: 'Floridly' },
    { confirmEmail: 'someone@example.test' },
  ]) {
    const { submit, write } = setup();
    await expect(submit(change)).rejects.toMatchObject({ status: 400 });
    expect(write).not.toHaveBeenCalled();
  }
});
it('accepts a real state with a typed city when the postal lookup finds nothing', async () => {
  // GeoNames answers without results (the default fetch mock) and the local
  // view has nothing for the code: the person picked the state by hand.
  const { submit, query, write } = setup(false, 'secret', false);
  await submit({ city: '  Coral   Gables ', state: 'florida' });
  expect(write).toHaveBeenCalled();
  const [, params] = query.mock.calls[1] as [string, Record<string, unknown>];
  expect(params).toMatchObject({
    city: 'Coral Gables',
    state: 'Florida',
    latitude: null,
    longitude: null,
  });
});
it('never offers a typed-in junk state from the local tables', async () => {
  const config = new ConfigService({
    ACCOUNTS_DRIVER: 'database',
    ORDER_DATA_DRIVER: 'database',
  });
  const db = {
    writable: true,
    query: jest.fn().mockResolvedValue([
      { city: 'Miami', state: '1037' },
      { city: 'Miami', state: 'Florida' },
      { city: 'Miami', state: 'Floridly ' },
    ]),
  } as unknown as Database;
  const service = new SignupService(
    db,
    config,
    new AttemptLimiter(),
    new SessionService(new MemorySessionStore(), config),
    { record: jest.fn() },
  );
  await expect(
    service.postal(new Sites(config).get('tts'), meta.ip, {
      country: '3',
      postalCode: '33132',
    }),
  ).resolves.toEqual([{ city: 'Miami', state: 'Florida' }]);
});
it('prefers GeoNames for the US and maps its spellings to the state table', async () => {
  const { service, site } = setup();
  jest.mocked(global.fetch).mockResolvedValueOnce(
    Response.json({
      postalCodes: [
        {
          postalCode: '33132',
          countryCode: 'US',
          placeName: 'Miami',
          adminName1: 'Florida',
        },
        {
          postalCode: '33132',
          countryCode: 'US',
          placeName: 'Miami',
          adminName1: 'Florida',
        },
      ],
    }),
  );
  await expect(
    service.postal(site, meta.ip, { country: '3', postalCode: '33132' }),
  ).resolves.toEqual([{ city: 'Miami', state: 'Florida' }]);
});
it('limits repeated submissions', async () => {
  const { submit } = setup();
  for (let i = 0; i < 10; i++)
    await expect(submit({ confirmEmail: 'wrong' })).rejects.toMatchObject({
      status: 400,
    });
  await expect(submit()).rejects.toMatchObject({ status: 429 });
});

it('limits Canadian fallback results to the requested country and postal prefix', async () => {
  const config = new ConfigService({
    GEONAMES_USERNAME: 'test',
    ACCOUNTS_DRIVER: 'database',
    ORDER_DATA_DRIVER: 'database',
  });
  const db = {
    writable: true,
    query: jest.fn().mockResolvedValue([]),
  } as unknown as Database;
  const service = new SignupService(
    db,
    config,
    new AttemptLimiter(),
    new SessionService(new MemorySessionStore(), config),
    { record: jest.fn() },
  );
  const place = {
    postalCode: 'K1A',
    countryCode: 'CA',
    placeName: 'Ottawa',
    adminName1: 'Ontario',
  };
  jest.mocked(global.fetch).mockResolvedValueOnce(
    Response.json({
      postalCodes: [
        place,
        { ...place, postalCode: 'K1B' },
        { ...place, countryCode: 'US' },
      ],
    }),
  );
  await expect(
    service.postal(new Sites(config).get('tts'), meta.ip, {
      country: '46',
      postalCode: 'k1a0b1',
    }),
  ).resolves.toEqual([{ city: 'Ottawa', state: 'Ontario' }]);
  expect(global.fetch).toHaveBeenCalledWith(
    expect.stringContaining('postalcode=K1A&'),
    expect.anything(),
  );
});

it('binds the classic signup columns in order and activates only the new record', async () => {
  const { submit, query } = setup(false, 'secret', false);
  jest
    .mocked(global.fetch)
    // TEMP(captcha): restore the CAPTCHA reply ahead of the GeoNames one.
    // .mockResolvedValueOnce(
    //   Response.json({ success: true, hostname: 'test.example' }),
    // )
    .mockResolvedValueOnce(
      Response.json({
        postalCodes: [
          {
            postalCode: '33101',
            countryCode: 'US',
            placeName: 'Miami',
            adminName1: 'Florida',
            lat: 25.77,
            lng: -80.19,
          },
        ],
      }),
    );
  await submit({
    stageName2: 'Second',
    stageName3: 'Third',
    twitter: 'handle',
    middleName: 'Middle',
    address2: 'Suite',
  });
  const [sql, params] = query.mock.calls[1] as [
    string,
    Record<string, unknown>,
  ];
  const compact = sql.replace(/\s+/g, '');
  expect(compact).toContain(
    'INSERTINTOdp(idfacility,acccode,firsttime,username,stagename1,stagename2,stagename3,ttsagent,sitelanguage,ttsreminder,dpdatetime,lastname,firstname,middlename,street1,street2,idcountry,idstate,idcity,zipcode,cellularphone,email,gender,idtitle,datebirth,tts,ttstwitter,password)' +
      "VALUES(700,@accCode,0,'TTSWebSiteT',@stageName,@stageName2,@stageName3,@agent,@language,-1,@createdAt,@lastName,@firstName,@middleName,@address,@address2,@country,@sid,@cid,@zip,@phone,@email,@gender,@title,@birthDate,1,@twitter,@hash)",
  );
  expect(compact).toContain(
    'UPDATEdpSETaccactivated=1,accresend=0WHEREiddp=@newId;',
  );
  expect(compact).toContain('SET@newId=SCOPE_IDENTITY();');
  expect(compact).toContain('FROMvcityr');
  expect(compact).toContain(
    'INSERTINTOcity(name,idstate,zipcode,latitude,longitude)VALUES(@city,@sid,@zip,@latitude,@longitude)',
  );
  expect(compact).toContain(
    'INSERTINTOcity(name,idstate,zipcode)VALUES(@city,@sid,@zip)',
  );
  expect(compact).toContain(
    'INSERTINTOstate(name,idcountry,active)VALUES(@state,@country,1)',
  );
  expect(params).toMatchObject({
    country: 3,
    city: 'Miami',
    state: 'Florida',
    zip: '33101',
    latitude: 25.77,
    longitude: -80.19,
    birthDate: '11/13/1995',
    stageName2: 'Second',
    stageName3: 'Third',
    twitter: 'handle',
    middleName: 'Middle',
    address2: 'Suite',
    phone: dto.phone,
    gender: 1,
    title: 1,
    agent: 0,
    language: 'en',
  });
  expect(params.accCode).toMatch(/^[a-z0-9]{5}$/);
  expect(params.createdAt).toMatch(/^\d{1,2}\/\d{1,2}\/\d{4} /);
});
it('provides the dialing prefix from country.condensed', async () => {
  const { site, service } = setup();
  expect((await service.options(site, meta.ip)).countries[0].dial).toBe('+1');
});
