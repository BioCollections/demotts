import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { getCountryCallingCode, isSupportedCountry } from 'libphonenumber-js';
import { toClassicDate, toClassicDateTime } from '../db/classic-dates';
import { ConfigService } from '@nestjs/config';
import { isIsoDate, todayIn } from '../common/dates';
import { Database } from '../db/database';
import type { Site } from '../site/sites';
import { AttemptLimiter } from './attempt-limiter';
import { RecaptchaVerifier } from './captcha';
import type { RequestMeta } from './auth.service';
import type { PostalDto, SignupDto } from './dto/signup.dto';
import { LoginAudit } from './login-audit';
import { canonicalRegion, hasRegions, REGIONS } from './regions';
import { hashPassword, passwordProblem } from './password';
import { SessionService } from './session.service';
import { AccountDirectory } from '../accounts/account-directory';
import { MemoryAccountDirectory } from '../accounts/memory-account-directory';
import { SampleState } from '../common/sample-state';
import {
  FIRST_SAMPLE_SIGNUP_ID,
  SAMPLE_AGENTS,
  SAMPLE_COUNTRIES,
  SAMPLE_LANGUAGES,
  SAMPLE_TITLES,
  samplePlaces,
} from './sample-signup';

type Choice = { id: string; name: string };
type Place = {
  city: string;
  state: string;
  latitude?: number | null;
  longitude?: number | null;
};
type SavedTalent = {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
};
const codeAlphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
const EMAIL_REGISTERED = {
  code: 'EMAIL_REGISTERED',
  message:
    'This email address is already registered. Sign in, or reset your password if you have forgotten it.',
};
const PERSON_REGISTERED = {
  code: 'PERSON_REGISTERED',
  message:
    'An account with this name and date of birth is already registered. Sign in with that account, or contact us if you need help.',
};
function coordinate(value: unknown, max: number) {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= max
    ? value
    : null;
}
type PostalResult = {
  countryCode: string;
  postalCode: string;
  placeName: string;
  adminName1: string;
  lat?: number;
  lng?: number;
};

export function signupPasswordValid(password: string) {
  return (
    !passwordProblem(password) &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9\s]/.test(password) &&
    !/[{}&$?`~\p{Cc}]/u.test(password)
  );
}

function bounds(today: string) {
  const ago = (years: number) => {
    const date = String(Number(today.slice(0, 4)) - years) + today.slice(4);
    return isIsoDate(date) ? date : String(date).slice(0, -2) + '28';
  };
  return { min: ago(80), max: ago(18) };
}

export function postalCode(dto: PostalDto) {
  const code = dto.postalCode.toUpperCase();
  if (dto.country === '3' && !/^\d{5}$/.test(code))
    throw new BadRequestException('Enter a five-digit ZIP code.');
  if (dto.country === '46') {
    if (!/^[A-Z]\d[A-Z] ?\d[A-Z]\d$/.test(code))
      throw new BadRequestException('Enter a Canadian postal code.');
    return code.slice(0, 3) + ' ' + code.slice(-3);
  }
  return code;
}

@Injectable()
export class SignupService {
  private readonly captcha: RecaptchaVerifier;
  private readonly key: string;
  constructor(
    private readonly db: Database,
    private readonly config: ConfigService,
    private readonly limiter: AttemptLimiter,
    private readonly sessions: SessionService,
    private readonly audit: LoginAudit,
    // Demo build: where sample sign-ups are kept (see sample-signup.ts).
    private readonly accounts?: AccountDirectory,
    private readonly state?: SampleState,
  ) {
    const secret = config.get<string>('SIGNUP_RECAPTCHA_SECRET')?.trim();
    this.key = secret
      ? config.get<string>('SIGNUP_RECAPTCHA_SITE_KEY')?.trim() || ''
      : '';
    this.captcha = new RecaptchaVerifier(secret || '');
  }

  /** Demo build: registration runs on the sample data, in memory. */
  private get sample(): boolean {
    return (
      this.config.get<string>('ACCOUNTS_DRIVER')?.trim() === 'memory' &&
      this.config.get<string>('ORDER_DATA_DRIVER')?.trim() === 'memory' &&
      this.accounts instanceof MemoryAccountDirectory &&
      this.state !== undefined
    );
  }

  private check(site: Site, ip: string, operation: string, limit: number) {
    if (site.id !== 'tts') throw new NotFoundException();
    if (
      !this.sample &&
      (!this.db.writable ||
        this.config.get<string>('ACCOUNTS_DRIVER')?.trim() !== 'database' ||
        this.config.get<string>('ORDER_DATA_DRIVER')?.trim() !== 'database')
    )
      throw new ServiceUnavailableException(
        'Registration is temporarily unavailable.',
      );
    const key = 'signup:' + operation + ':' + ip;
    if (this.limiter.retryAfterMs(key, limit))
      throw new HttpException(
        'Too many requests. Try again in 15 minutes.',
        429,
      );
    this.limiter.hit(key, 900000);
  }

  private timeZone() {
    return (
      this.config.get<string>('BUSINESS_TIME_ZONE')?.trim() ||
      'America/New_York'
    );
  }

  private dates() {
    return bounds(todayIn(this.timeZone()));
  }

  private async choices() {
    if (this.sample)
      return {
        countries: SAMPLE_COUNTRIES,
        titles: SAMPLE_TITLES,
        languages: SAMPLE_LANGUAGES,
        agents: SAMPLE_AGENTS,
      };
    const [countries, titles, languages, agents] = await Promise.all([
      this.db.query<Choice & { code: string }>(
        'SELECT CONVERT(varchar(10),idcountry) id, RTRIM(name) name, UPPER(RTRIM(condensed)) code FROM country WHERE geonames=1 OR idcountry=3 ORDER BY name',
      ),
      this.db.query<Choice>(
        'SELECT CONVERT(varchar(10),idtitle) id, RTRIM(name) name FROM title WHERE idtitle IN (1,2,3,4,5,18) ORDER BY name',
      ),
      this.db.query<Choice>(
        'SELECT RTRIM(lang) id, RTRIM(name) name FROM lang WHERE tts=1 ORDER BY name',
      ),
      this.db.query<Choice>(
        'SELECT CONVERT(varchar(10),idctaccept) id, RTRIM(name) name FROM vctaccept WHERE deactivated=0 AND idctaccepttype=1 AND iduser<>0 ORDER BY name',
      ),
    ]);
    return {
      countries: countries.map(({ id, name, code }) => ({
        id,
        name,
        dial:
          code && isSupportedCountry(code)
            ? '+' + getCountryCallingCode(code)
            : '',
      })),
      titles,
      languages,
      agents: [{ id: '0', name: 'None' }, ...agents],
    };
  }

  async options(site: Site, ip: string) {
    this.check(site, ip, 'options', 60);
    return {
      ...(await this.choices()),
      ...this.dates(),
      siteKey: this.key,
      // For typing an address by hand when the postal lookup finds nothing.
      regions: REGIONS,
    };
  }

  async postal(site: Site, ip: string, dto: PostalDto) {
    this.check(site, ip, 'postal', 120);
    return (await this.places(dto)).map(({ city, state }) => ({ city, state }));
  }

  /**
   * Cities and states for a postal code. For the US and Canada GeoNames is
   * asked first, as classic signup_search.asp did, because the local tables
   * hold years of typed-in junk ("1037" as a state, "Miaml" as a city); the
   * local view is the fallback, and only rows whose state is a real one
   * (REGIONS) are returned. An empty answer means "enter it by hand".
   */
  private async places(dto: PostalDto): Promise<Place[]> {
    const zip = postalCode(dto);
    if (this.sample) return samplePlaces(dto.country, zip);
    const country = Number(dto.country);
    if (hasRegions(dto.country)) {
      const remote = await this.geonames(dto.country, zip).catch(() => null);
      if (remote?.length) return remote;
    }
    const local = await this.db.query<Place>(
      `SELECT DISTINCT TOP 100 RTRIM(name) city, RTRIM(state) state
          FROM vcityr WHERE idcountry=@country AND zipcode=@zip
          AND name<>'' AND state<>'' ORDER BY state,city`,
      { country, zip },
    );
    if (!hasRegions(dto.country)) return local;
    return local.flatMap((p) => {
      const state = canonicalRegion(dto.country, p.state);
      return state ? [{ ...p, state }] : [];
    });
  }

  /** Null when GeoNames is not configured; throws when it cannot answer. */
  private async geonames(
    country: '3' | '46',
    zip: string,
  ): Promise<Place[] | null> {
    const username = this.config.get<string>('GEONAMES_USERNAME')?.trim();
    if (!username) return null;
    const code = country === '3' ? 'US' : 'CA';
    // GeoNames returns Canadian forward sortation areas, not full postal codes.
    const lookup = code === 'CA' ? zip.slice(0, 3) : zip;
    const params = new URLSearchParams({
      username,
      postalcode: lookup,
      country: code,
      maxRows: '50',
    });
    try {
      const response = await fetch(
        'https://secure.geonames.org/postalCodeSearchJSON?' + params.toString(),
        { signal: AbortSignal.timeout(5000) },
      );
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { postalCodes?: PostalResult[] };
      if (!data.postalCodes) throw new Error();
      const seen = new Set<string>();
      return data.postalCodes.flatMap((p) => {
        const state = p.adminName1 && canonicalRegion(country, p.adminName1);
        const city = p.placeName?.trim();
        const key = city + '|' + state;
        if (
          p.countryCode !== code ||
          p.postalCode.toUpperCase().trim() !== lookup ||
          !city ||
          !state ||
          seen.has(key)
        )
          return [];
        seen.add(key);
        return [
          {
            city,
            state,
            latitude: coordinate(p.lat, 90),
            longitude: coordinate(p.lng, 180),
          },
        ];
      });
    } catch {
      throw new ServiceUnavailableException(
        'Postal lookup is unavailable. Please try again.',
      );
    }
  }

  async signup(site: Site, d: SignupDto, meta: RequestMeta) {
    this.check(site, meta.ip, 'create', 10);
    // TEMP(captcha): signup works without reCAPTCHA keys for now.
    // if (!this.key)
    //   throw new ServiceUnavailableException(
    //     'Registration verification is unavailable.',
    //   );
    const email = d.email.toLowerCase();
    if (
      email !== d.confirmEmail.toLowerCase() ||
      d.password !== d.confirmPassword
    )
      throw new BadRequestException(
        'Check your email and password confirmations.',
      );
    if (!signupPasswordValid(d.password))
      throw new BadRequestException(
        'Your password must meet all password requirements.',
      );
    const { min, max } = this.dates();
    if (!isIsoDate(d.birthDate) || d.birthDate < min || d.birthDate > max)
      throw new BadRequestException(
        'Check your date of birth. The allowed range is 18 to 80 years.',
      );
    const zip = postalCode(d);
    // TEMP(captcha): disabled while localhost is not an allowed reCAPTCHA
    // domain. Restore before production, together with the key check above,
    // the DTO field and the widget in signup-form.tsx.
    // if (
    //   !(await this.captcha.verify(
    //     d.captchaToken,
    //     meta.ip,
    //     site.origins.map((origin) => new URL(origin).hostname),
    //   ))
    // )
    //   throw new BadRequestException('Complete the CAPTCHA again.');
    const { countries, titles, languages, agents } = await this.choices();
    const has = (items: Choice[], id: string) =>
      items.some((item) => item.id === id);
    if (
      !has(countries, d.country) ||
      !has(titles, d.title) ||
      !has(languages, d.language) ||
      !has(agents, d.agent)
    )
      throw new BadRequestException(
        'Check the country, title, language and agent.',
      );
    // US and Canada: a city and state from the postal lookup, or, when the
    // lookup finds nothing for the code, a real state or province (REGIONS)
    // with the city typed in. Elsewhere both are typed freely, as in classic.
    const city = d.city.trim().replace(/\s+/g, ' ');
    let state = d.state;
    let place: Place | undefined;
    if (hasRegions(d.country)) {
      const region = canonicalRegion(d.country, d.state);
      if (!region)
        throw new BadRequestException('Select your state or province.');
      state = region;
      const places = await this.places(d);
      place = places.find((p) => p.city === city && p.state === region);
      if (places.length && !place)
        throw new BadRequestException(
          'Select a city and state matching your postal code.',
        );
    }
    const hash = await hashPassword(d.password);
    const identity = {
      firstName: d.firstName,
      lastName: d.lastName,
      email,
      birthDate: toClassicDate(d.birthDate),
    };
    const saved = this.sample
      ? this.saveSample(d, email, hash, city, state, zip)
      : await this.db.write(async (tx) => {
          const [duplicate] = await tx.query<{ emailTaken: number }>(
            `SELECT TOP 1 CASE WHEN email=@email THEN 1 ELSE 0 END emailTaken FROM dp WITH (UPDLOCK,HOLDLOCK)
 WHERE email=@email OR (firstname=@firstName AND lastname=@lastName AND datebirth=@birthDate)
 ORDER BY emailTaken DESC`,
            identity,
          );
          // Classic signup.asp says which rule matched: the email first, then
          // the name and date of birth.
          if (duplicate)
            throw new ConflictException(
              duplicate.emailTaken
                ? {
                    code: 'EMAIL_REGISTERED',
                    message:
                      'This email address is already registered. Sign in, or reset your password if you have forgotten it.',
                  }
                : {
                    code: 'PERSON_REGISTERED',
                    message:
                      'An account with this name and date of birth is already registered. Sign in with that account, or contact us if you need help.',
                  },
            );
          const [row] = await tx.query<SavedTalent>(
            `
        DECLARE @sid int, @cid int, @newId int;
        -- Lowest id: the original row, not a later typed-in duplicate.
        SELECT TOP 1 @sid=idstate FROM state WITH (UPDLOCK,HOLDLOCK)
          WHERE idcountry=@country AND name=@state ORDER BY idstate;

        IF @country IN (3,46)
        BEGIN
          IF @sid IS NULL THROW 50001, 'Unknown state or province', 1;
          SELECT TOP 1 @cid=idcity FROM vcityr WITH (UPDLOCK,HOLDLOCK)
            WHERE name=@city AND zipcode=@zip AND idstate=@sid AND idcountry=@country
            ORDER BY idcity;
          IF @cid IS NULL
          BEGIN
            INSERT INTO city (name,idstate,zipcode,latitude,longitude)
              VALUES (@city,@sid,@zip,@latitude,@longitude);
            SET @cid=SCOPE_IDENTITY();
          END;
        END
        ELSE
        BEGIN
          IF @sid IS NULL
          BEGIN
            INSERT INTO state (name,idcountry,active) VALUES (@state,@country,1);
            SET @sid=SCOPE_IDENTITY();
          END;
          SELECT TOP 1 @cid=idcity FROM city WITH (UPDLOCK,HOLDLOCK)
            WHERE name=@city AND zipcode=@zip AND idstate=@sid;
          IF @cid IS NULL
          BEGIN
            INSERT INTO city (name,idstate,zipcode) VALUES (@city,@sid,@zip);
            SET @cid=SCOPE_IDENTITY();
          END;
        END;

        INSERT INTO dp (idfacility,acccode,firsttime,username,stagename1,stagename2,stagename3,
          ttsagent,sitelanguage,ttsreminder,dpdatetime,lastname,firstname,middlename,street1,street2,
          idcountry,idstate,idcity,zipcode,cellularphone,email,gender,idtitle,datebirth,tts,ttstwitter,password)
        VALUES (700,@accCode,0,'TTSWebSiteT',@stageName,@stageName2,@stageName3,
          @agent,@language,-1,@createdAt,@lastName,@firstName,@middleName,@address,@address2,
          @country,@sid,@cid,@zip,@phone,@email,@gender,@title,@birthDate,1,@twitter,@hash);
        SET @newId=SCOPE_IDENTITY();

        -- Apply accact.asp's successful activation only to the row we just created.
        UPDATE dp SET accactivated=1,accresend=0 WHERE iddp=@newId;
        SELECT iddp AS id, email, firstname AS firstName, lastname AS lastName
          FROM dp WHERE iddp=@newId AND accactivated=1 AND ttscrew=0 AND ttsblocked=0
          AND password=@hash AND DATALENGTH(password)>=60;`,
            {
              ...identity,
              hash,
              accCode: Array.from(
                { length: 5 },
                () => codeAlphabet[randomInt(codeAlphabet.length)],
              ).join(''),
              createdAt: toClassicDateTime(new Date(), this.timeZone()),
              latitude: place?.latitude ?? null,
              longitude: place?.longitude ?? null,
              zip,
              country: Number(d.country),
              state,
              city,
              stageName: d.stageName,
              stageName2: d.stageName2,
              stageName3: d.stageName3,
              agent: Number(d.agent),
              language: d.language,
              middleName: d.middleName,
              address: d.address,
              address2: d.address2,
              phone: d.phone,
              gender: Number(d.gender),
              title: Number(d.title),
              twitter: d.twitter,
            },
          );
          if (!row?.id)
            throw new ServiceUnavailableException(
              'Registration could not be saved.',
            );
          return row;
        });
    const user = {
      kind: 'talent' as const,
      accountId: saved.id,
      email: saved.email.trim().toLowerCase(),
      firstName: saved.firstName.trim(),
      lastName: saved.lastName.trim(),
    };
    const token = await this.sessions.start(site, user, meta);
    await this.audit.record({
      ...meta,
      site: site.id,
      kind: user.kind,
      email,
      accountId: saved.id,
      success: true,
    });
    return { token, user };
  }

  /** Demo build: the new talent, kept in memory until the backend restarts. */
  private saveSample(
    d: SignupDto,
    email: string,
    hash: string,
    city: string,
    state: string,
    zip: string,
  ): SavedTalent {
    const accounts = this.accounts as MemoryAccountDirectory;
    const sample = this.state as SampleState;
    if (accounts.emailTaken(email))
      throw new ConflictException(EMAIL_REGISTERED);
    const same = (a: string, b: string) =>
      a.trim().toLowerCase() === b.trim().toLowerCase();
    const people = sample.allSignups();
    if (
      people.some(
        (p) =>
          same(p.firstName, d.firstName) &&
          same(p.lastName, d.lastName) &&
          p.birthDate === d.birthDate,
      )
    )
      throw new ConflictException(PERSON_REGISTERED);
    const id = FIRST_SAMPLE_SIGNUP_ID + people.length;
    accounts.add({
      kind: 'talent',
      id,
      email,
      firstName: d.firstName,
      lastName: d.lastName,
      password: hash,
      activated: true,
    });
    const agent = SAMPLE_AGENTS.find((a) => a.id === d.agent && a.id !== '0');
    sample.register({
      accountId: id,
      email,
      firstName: d.firstName,
      lastName: d.lastName,
      title: SAMPLE_TITLES.find((t) => t.id === d.title)?.name ?? '',
      sex: d.gender === '1' ? 'Male' : 'Female',
      birthDate: d.birthDate,
      stageNames: [d.stageName, d.stageName2, d.stageName3].filter(Boolean),
      twitter: d.twitter || null,
      address: {
        lines: [d.address, d.address2].filter(Boolean),
        city,
        state,
        postalCode: zip,
        country: SAMPLE_COUNTRIES.find((c) => c.id === d.country)?.name ?? '',
      },
      countryId: Number(d.country),
      phone: d.phone,
      agent: agent ? { id: Number(agent.id), name: agent.name } : null,
      language: d.language,
    });
    return { id, email, firstName: d.firstName, lastName: d.lastName };
  }
}
