import { SignupService } from '../src/auth/signup.service';
import { SessionService } from '../src/auth/session.service';
import { Test, TestingModule } from '@nestjs/testing';
import { AccountDirectory } from '../src/accounts/account-directory';
import { FacilityData } from '../src/adf/data';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { readFileSync } from 'fs';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';
import { LogMailer, type OutgoingMail } from './../src/mail/mailer';

process.env.BCRYPT_COST = '4';
// These tests run on sample data, whatever the local env file points at.
process.env.DB_HOST = '';
process.env.ACCOUNTS_DRIVER = 'memory';
process.env.ORDER_DATA_DRIVER = 'memory';
process.env.PAYMENT_PROVIDER = 'fake';
process.env.CLASSIC_BRIDGE_DRIVER = 'sample';
// Never the real relay, whatever .env.development says: mail is captured below.
process.env.MAIL_DRIVER = 'log';

interface Seed {
  kind: string;
  email: string;
  password: string;
}
const seed = JSON.parse(readFileSync('dev-accounts.json', 'utf8')) as Seed[];
const talent = seed.find((account) => account.email === 'talent@example.test')!;
const producer = seed.find((account) => account.kind === 'producer')!;

describe('Public sites API (e2e)', () => {
  let app: NestExpressApplication;
  let server: App;
  let mail: OutgoingMail[];

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    server = app.getHttpServer();
    mail = [];
    jest.spyOn(LogMailer.prototype, 'send').mockImplementation((message) => {
      mail.push(message);
      return Promise.resolve();
    });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  const api = (site: 'tts' | 'ikms') => {
    const agent = request.agent(server);
    agent.set('x-site', site);
    return agent;
  };

  it('guards public signup and carries its Talent cookie straight to the dashboard', async () => {
    const tts = api('tts');
    await api('ikms').get('/api/auth/signup/options').expect(404);
    await tts.get('/api/auth/signup/options').expect(503);
    await tts
      .post('/api/auth/signup')
      .set('Origin', 'https://wrong.example')
      .send({})
      .expect(403);
    await tts.post('/api/auth/signup').send({}).expect(400);
    // Use a seeded dashboard in place of the registration transaction.
    const sessions = app.get(SessionService);
    const user = {
      kind: 'talent' as const,
      accountId: (talent as Seed & { id: number }).id,
      firstName: 'Test',
      lastName: 'Person',
      email: talent.email,
    };
    jest
      .spyOn(app.get(SignupService), 'signup')
      .mockImplementation(async (site, _, meta) => ({
        user,
        token: await sessions.start(site, user, meta),
      }));
    await tts
      .post('/api/auth/signup')
      .send({
        email: talent.email,
        confirmEmail: talent.email,
        password: 'Example1!',
        confirmPassword: 'Example1!',
        title: '1',
        firstName: 'Test',
        lastName: 'Person',
        birthDate: '1995-11-13',
        gender: '1',
        stageName: 'Example',
        agent: '0',
        language: 'en',
        phone: '+13055550100',
        address: 'Example St',
        country: '3',
        postalCode: '33101',
        city: 'Miami',
        state: 'Florida',
        consent: true,
        captchaToken: 'example',
      })
      .expect(201)
      .expect('set-cookie', /tts_session=.*HttpOnly/)
      .expect({ user });
    await tts.get('/api/auth/me').expect(200).expect({ user });
    await tts.get('/api/dashboard').expect(200);
    expect(mail).toHaveLength(0);
  });

  const facility = seed.find((a) => a.kind === 'facility')!;
  async function signIn(who = facility) {
    const tts = api('tts');
    await tts
      .post('/api/auth/login')
      .send({ kind: who.kind, email: who.email, password: who.password })
      .expect(200);
    return tts;
  }
  it('restricts ADF routes to a facility session on TTS', async () => {
    await api('tts').get('/api/facility').expect(401);
    await (await signIn(talent)).get('/api/facility').expect(403);
    const tts = await signIn();
    await tts
      .get('/api/facility')
      .expect('Cache-Control', 'private, no-store')
      .expect(200);
    await tts
      .post('/api/facility/social')
      .set('Origin', 'https://example.invalid')
      .send({ handle: '@demo' })
      .expect(403);
    await tts
      .post('/api/facility/social')
      .send({ handle: '@demo', accountId: 468 })
      .expect(201);
    expect((await tts.get('/api/facility')).body).toMatchObject({
      profile: { handle: '@demo' },
      shipping: false,
    });
    await tts
      .post('/api/facility/labels')
      .send({ saturday: false })
      .expect(403);
    await tts
      .post('/api/facility/advice')
      .send({ waybill: '123456789' })
      .expect(403);
  });
  it('scopes documents and missing kits and limits duplicate requests', async () => {
    const tts = await signIn();
    await tts
      .post('/api/facility/documents/101')
      .send({})
      .expect(201)
      .expect('Content-Type', /pdf/);
    const pending = await tts
      .post('/api/facility/documents/102')
      .send({})
      .expect(404);
    expect(pending.body).toMatchObject({ code: 'DOCUMENTS_PENDING' });
    await tts.post('/api/facility/documents/103').send({}).expect(404);
    await tts.post('/api/facility/documents/0').send({}).expect(400);
    await tts.get('/api/facility/kits?page=-1').expect(400);
    await tts
      .post('/api/facility/social')
      .send({ handle: 'x'.repeat(17000) })
      .expect(413);
    const training = await tts
      .get('/api/facility?section=training')
      .expect(200);
    expect(training.body).not.toHaveProperty('rows');
    expect(training.body).not.toHaveProperty('profile');
    for (const ids of [[303], [999], [301, 301], ['300'], []]) {
      await tts.post('/api/facility/kits/missing').send({ ids }).expect(400);
    }
    await tts
      .post('/api/facility/kits/missing')
      .send({ ids: [300] })
      .expect(201);
    await tts.post('/api/facility/kits/request').send({}).expect(201);
    await tts.post('/api/facility/kits/request').send({}).expect(429);
  });
  it('requires the current password and ends the session after changing it', async () => {
    const tts = await signIn();
    const password = 'Changed-Password-1234';
    await tts
      .post('/api/facility/password')
      .send({ current: 'incorrect', password })
      .expect(400);
    await tts
      .post('/api/facility/password')
      .send({ current: facility.password, password })
      .expect(201);
    await tts.get('/api/facility').expect(401);
    await signIn({ ...facility, password });
  });
  it('rechecks Saturday eligibility and restricts access on first sign-in', async () => {
    const accounts = app.get(AccountDirectory);
    const owner = await accounts.findByEmail('facility', facility.email, 'tts');
    if (!owner) throw new Error('Missing facility fixture');
    jest
      .spyOn(accounts, 'findByEmail')
      .mockResolvedValue({ ...owner, id: 468 });
    const tts = await signIn();
    const data = app.get(FacilityData);
    const profile = await data.profile({
      accountId: 468,
      email: owner.email,
      kind: 'facility',
      firstName: 'Sample',
      lastName: '',
    });
    profile.first = true;
    expect((await tts.get('/api/facility').expect(200)).body).toEqual({
      first: true,
      sample: true,
      passwords: true,
    });
    await tts.get('/api/facility/kits').expect(403);
    await tts.post('/api/facility/documents/101').send({}).expect(403);
    // facility.asp lets a first-time user carry on after seeing the password page.
    await tts.post('/api/facility/welcome').send({}).expect(201);
    expect(profile.first).toBe(false);
    expect((await tts.get('/api/facility').expect(200)).body).toMatchObject({
      shipping: true,
      summary: { saturday: true },
    });
    jest.spyOn(data, 'summary').mockResolvedValueOnce({
      count: 0,
      kits: 3,
      saturday: false,
      previous: null,
    });
    await tts.post('/api/facility/labels').send({ saturday: true }).expect(403);
    await tts
      .post('/api/facility/labels')
      .send({ saturday: true })
      .expect(201)
      .expect('Content-Type', /pdf/);
    await tts
      .post('/api/facility/labels')
      .send({ saturday: false })
      .expect(429);
    const advice = await tts
      .post('/api/facility/advice')
      .send({ waybill: '1234 5678 9012' })
      .expect(201);
    expect(advice.body).toMatchObject({ waybill: '123456789012' });
  });
  it('/api/health needs no site and no session', () => {
    return request(server)
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('tells each site which accounts can sign in', async () => {
    const tts = await api('tts').get('/api/auth/options').expect(200);
    expect(tts.body).toEqual({
      available: true,
      loginKinds: ['talent', 'producer', 'crew', 'facility'],
      captcha: false,
    });
    const ikms = await api('ikms').get('/api/auth/options').expect(200);
    expect((ikms.body as { loginKinds: string[] }).loginKinds).toEqual([
      'talent',
    ]);
  });

  it('requires a known site', async () => {
    await request(server).get('/api/auth/options').expect(400);
    await request(server)
      .get('/api/auth/options')
      .set('x-site', 'other')
      .expect(400);
    await request(server).post('/api/auth/logout').expect(400);
  });

  it('signs in, keeps the session in an httpOnly cookie, and signs out', async () => {
    const tts = api('tts');
    await tts.get('/api/auth/me').expect(401);

    const login = await tts
      .post('/api/auth/login')
      .send({ email: ' Talent@Example.test ', password: talent.password })
      .expect(200);
    expect(login.body).toEqual({
      user: expect.objectContaining({
        kind: 'talent',
        email: 'talent@example.test',
      }) as unknown,
    });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toMatch(
      /^tts_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax$/,
    );
    expect(JSON.stringify(login.body)).not.toContain(talent.password);

    const me = await tts.get('/api/auth/me').expect(200);
    // Nothing per-person may be kept by the browser or a proxy.
    expect(me.headers['cache-control']).toBe('private, no-store');
    // The same cookie jar is not signed in on the other site.
    await tts.get('/api/auth/me').set('x-site', 'ikms').expect(401);

    const logout = await tts.post('/api/auth/logout').expect(200);
    // The browser is told to drop the cookie (same name, path and flags, expired).
    expect(String(logout.headers['set-cookie'])).toMatch(
      /^tts_session=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax$/,
    );
    await tts.get('/api/auth/me').expect(401);
    // The old token is dead on the server, not just forgotten by the browser.
    await request(server)
      .get('/api/auth/me')
      .set('x-site', 'tts')
      .set('Cookie', cookie.split(';')[0])
      .expect(401);
  });

  it('ends the earlier session when someone signs in again on the same browser', async () => {
    const tts = api('tts');
    const first = await tts
      .post('/api/auth/login')
      .send({ email: talent.email, password: talent.password })
      .expect(200);
    const firstCookie = String(first.headers['set-cookie']).split(';')[0];
    await tts
      .post('/api/auth/login')
      .send({ email: talent.email, password: talent.password })
      .expect(200);
    await tts.get('/api/auth/me').expect(200);
    await request(server)
      .get('/api/auth/me')
      .set('x-site', 'tts')
      .set('Cookie', firstCookie)
      .expect(401);
  });

  it('rejects bad input and wrong credentials without detail', async () => {
    const tts = api('tts');
    await tts
      .post('/api/auth/login')
      .send({ email: 'not-an-email', password: 'x' })
      .expect(400);
    const wrong = await tts
      .post('/api/auth/login')
      .send({ email: talent.email, password: 'wrong-password' })
      .expect(401);
    const unknown = await tts
      .post('/api/auth/login')
      .send({ email: 'nobody@example.test', password: 'wrong-password' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
    // Producers exist on TTS only.
    await api('ikms')
      .post('/api/auth/login')
      .send({
        email: producer.email,
        password: producer.password,
        kind: 'producer',
      })
      .expect(400);
  });

  it('refuses a write that a browser sends from another origin', async () => {
    const body = { email: talent.email, password: talent.password };
    await api('tts')
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send(body)
      .expect(403);
    await api('tts')
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3022')
      .send(body)
      .expect(403);
    await api('tts')
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3021')
      .send(body)
      .expect(200);
  });

  it('resets a password through the emailed link', async () => {
    const ikms = api('ikms');
    await ikms
      .post('/api/auth/password/forgot')
      .send({ email: 'nobody@example.test' })
      .expect(200, { ok: true });
    await ikms
      .post('/api/auth/password/forgot')
      .send({ email: talent.email })
      .expect(200, { ok: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toContain('http://localhost:3022/reset-password#');
    const token = /reset-password#(\S+)/.exec(mail[0].text)![1];

    await ikms
      .post('/api/auth/password/reset/check')
      .send({ token })
      .expect(200, { valid: true });
    await ikms
      .post('/api/auth/password/reset')
      .send({ token, password: 'short' })
      .expect(400);
    await ikms
      .post('/api/auth/password/reset')
      .send({ token, password: 'Brand-new-pass-9' })
      .expect(200);
    await ikms
      .post('/api/auth/password/reset/check')
      .send({ token })
      .expect(200, { valid: false });

    await ikms
      .post('/api/auth/login')
      .send({ email: talent.email, password: talent.password })
      .expect(401);
    await ikms
      .post('/api/auth/login')
      .send({ email: talent.email, password: 'Brand-new-pass-9' })
      .expect(200);
  });

  it('orders a test: priced on the server, placed once, shown only to its owner', async () => {
    const member = seed.find((a) => a.email === 'member@example.test')!;
    const signIn = async (account: Seed) => {
      const agent = api('tts');
      await agent
        .post('/api/auth/login')
        .send({
          email: account.email,
          password: account.password,
          kind: account.kind,
        })
        .expect(200);
      return agent;
    };

    await api('tts').get('/api/order/options').expect(401);
    // Producers sign in to the same site but cannot order.
    const asProducer = await signIn(producer);
    await asProducer.get('/api/order/options').expect(403);

    const tts = await signIn(talent);
    const options = await tts.get('/api/order/options').expect(200);
    const { today, facilities } = options.body as {
      today: string;
      facilities: { id: number; owned: boolean }[];
    };
    const facilityId = facilities.find((facility) => facility.owned)!.id;

    const days = await tts
      .get(`/api/order/facilities/${facilityId}/availability`)
      .query({ from: today, days: 30 })
      .expect(200);
    const visitDate = (days.body as { date: string; open: boolean }[]).find(
      (day) => day.open,
    )!.date;

    const selection = { facilityId, visitDate, items: ['gsp'] };
    const quote = await tts
      .post('/api/order/quote')
      .send(selection)
      .expect(200);
    expect(quote.body).toMatchObject({ totalCents: 15500, problems: [] });

    const order = {
      ...selection,
      consent: true,
      idempotencyKey: 'e2e-order-key-0001',
      paymentToken: 'fake-approve',
      reminderDays: 14,
    };
    // The browser's idea of the price is only ever compared, never charged.
    const changed = await tts
      .post('/api/order')
      .send({ ...order, expectedTotalCents: 100 })
      .expect(409);
    expect(changed.body).toMatchObject({ code: 'PRICE_CHANGED' });
    await tts
      .post('/api/order')
      .send({ ...order, expectedTotalCents: 15500, consent: false })
      .expect(400);

    const placed = await tts
      .post('/api/order')
      .send({ ...order, expectedTotalCents: 15500 })
      .expect(201);
    const { id, reference } = placed.body as { id: number; reference: string };
    expect(placed.body).toMatchObject({
      status: 'confirmed',
      totalCents: 15500,
    });
    expect(JSON.stringify(placed.body)).not.toContain('e2e-order-key-0001');
    expect(mail.some((message) => message.subject.includes(reference))).toBe(
      true,
    );

    // The same submission again is the same order, not a second charge.
    const again = await tts
      .post('/api/order')
      .send({ ...order, expectedTotalCents: 15500 })
      .expect(201);
    expect((again.body as { id: number }).id).toBe(id);
    const history = await tts.get('/api/order/history').expect(200);
    expect(history.body).toHaveLength(1);

    await tts.get(`/api/order/${id}`).expect(200);
    const other = await signIn(member);
    await other.get(`/api/order/${id}`).expect(404);
    // Signed in on TTS is not signed in on the other site.
    await tts.get(`/api/order/${id}`).set('x-site', 'ikms').expect(401);
  });

  it('keeps the account open without a questionnaire or ID: only ordering waits', async () => {
    const signIn = async (email: string) => {
      const account = seed.find((a) => a.email === email)!;
      const agent = api('tts');
      await agent
        .post('/api/auth/login')
        .send({ email, password: account.password, kind: account.kind })
        .expect(200);
      return agent;
    };
    // A 1 by 1 PNG, and a script that only calls itself a picture.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    const script = Buffer.from('<%@ Language=VBScript %><% Execute x %>');

    await api('tts').get('/api/questionnaire').expect(401);
    await api('tts').get('/api/identity/government-id').expect(401);
    await api('tts').get('/api/identity/picture/image').expect(401);
    const asProducer = await signIn(producer.email);
    await asProducer.get('/api/questionnaire').expect(403);
    await asProducer.get('/api/identity/clear-id').expect(403);

    // No questionnaire on file: the dashboard still answers, ordering says why not.
    const tts = await signIn('nomhq@example.test');
    const dashboard = await tts.get('/api/dashboard').expect(200);
    expect((dashboard.body as { needs: string[] }).needs).toContain('mhq');
    const blocked = await tts.get('/api/order/options').expect(200);
    expect(
      (blocked.body as { blockers: { code: string }[] }).blockers.map(
        (blocker) => blocker.code,
      ),
    ).toEqual(['MHQ_REQUIRED']);

    const form = await tts.get('/api/questionnaire').expect(200);
    const { questions } = form.body as {
      canSave: boolean;
      questions: { id: number; kind: string; options: { id: number }[] }[];
    };
    expect(form.body).toMatchObject({ status: 'none', canSave: true });
    const answers = questions.map((question) =>
      question.options.length === 0
        ? { questionId: question.id, text: 'None' }
        : { questionId: question.id, optionIds: [question.options[0].id] },
    );
    await tts
      .post('/api/questionnaire')
      .field('answers', JSON.stringify(answers))
      .field('accepted', 'false')
      .expect(400);
    await tts
      .post('/api/questionnaire')
      .field('answers', JSON.stringify(answers))
      .field('accepted', 'true')
      .attach('attachment', script, 'report.pdf')
      .expect(400);
    await tts
      .post('/api/questionnaire')
      .field('answers', JSON.stringify(answers))
      .field('accepted', 'true')
      .attach('attachment', png, 'report.png')
      .expect(200);
    const open = await tts.get('/api/order/options').expect(200);
    expect((open.body as { blocker?: unknown }).blocker).toBeUndefined();
    const after = await tts.get('/api/dashboard').expect(200);
    expect((after.body as { needs: string[] }).needs).not.toContain('mhq');

    // An expired ID: uploading a current one is all ordering was waiting for.
    const other = await signIn('modified@example.test');
    const types = await other.get('/api/identity/government-id').expect(200);
    expect(types.body).toMatchObject({ onFile: { valid: false } });
    await other
      .post('/api/identity/government-id')
      .field('documentTypeId', '1')
      .attach('image', script, 'id.jpg')
      .expect(400);
    const needsDate = await other
      .post('/api/identity/government-id')
      .field('documentTypeId', '2')
      .attach('image', png, 'id.png')
      .expect(200);
    expect(needsDate.body).toMatchObject({ outcome: 'needs-expiry' });
    const year = new Date().getFullYear() + 2;
    const saved = await other
      .post('/api/identity/government-id/expiry')
      .send({ expiresOn: `${year}-01-31`, idNumber: 'P1' })
      .expect(200);
    expect(saved.body).toMatchObject({ outcome: 'saved' });
    const now = await other.get('/api/order/options').expect(200);
    expect(
      (now.body as { blockers: { code: string }[] }).blockers.map(
        (blocker) => blocker.code,
      ),
    ).toEqual(['MHQ_REQUIRED']);

    // The picture is private and served as what it is; a new one goes to review.
    const image = await other.get('/api/identity/picture/image').expect(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['cache-control']).toBe('private, no-store');
    expect(image.headers['x-content-type-options']).toBe('nosniff');
    await other
      .post('/api/identity/picture')
      .attach('image', script, 'me.png')
      .expect(400);
    await other
      .post('/api/identity/picture')
      .attach('image', png, 'me.asp')
      .expect(200);
    const clearId = await other.get('/api/identity/clear-id').expect(200);
    expect(clearId.body).toMatchObject({ status: 'none', canRequest: true });
    await other.post('/api/identity/clear-id/request').expect(200);
    await other.post('/api/identity/clear-id/request').expect(409);
    await other.post('/api/identity/clear-id/install').expect(409);
  });
});
