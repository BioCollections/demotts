import type { IsoDate } from '../common/dates';
import { classicDate } from '../db/classic-dates';
import type { Database } from '../db/database';
import type { SiteId } from '../site/sites';
import {
  classicAppointment,
  classicCalendar,
  classicEuPrices,
  classicShipping,
} from './classic-facility-rules';
import {
  FacilityDirectory,
  HolidayCalendar,
  type Facility,
  type Holiday,
} from './facility';

interface FacilityRow {
  idctfac: number;
  company: string | null;
  facilitystreet1: string | null;
  facilitystreet2: string | null;
  facilitycity: string | null;
  statecondensed: string | null;
  facilitystatecondensed: string | null;
  facilityzipcode: string | null;
  facilitycountrycondensed: string | null;
  facilitylatitude: number | string | null;
  facilitylongitude: number | string | null;
  telephone: string | null;
  officehours: string | null;
  fee: number | null;
  sfee: number | null;
  status: number | null;
  swabs: number | null;
  tts: number | null;
  ikms: number | null;
  europesite: number | null;
}

const text = (value: string | null) => (value ?? '').trim();
const cents = (amount: number | null) => Math.round((amount ?? 0) * 100);

/** How long a list read from the database is reused. */
const FACILITIES_TTL_MS = 60_000;
const HOLIDAYS_TTL_MS = 10 * 60_000;

export function toFacility(row: FacilityRow): Facility {
  const id = row.idctfac;
  const country = text(row.facilitycountrycondensed).toUpperCase();
  const region = row.europesite === 1 ? 'eu' : 'us';
  // Classic rule: no shipping fee on file means a company-owned site.
  const owned = (row.sfee ?? 0) === 0;
  const sites: SiteId[] = [];
  if (row.tts === 1) sites.push('tts');
  if (row.ikms === 1) sites.push('ikms');
  const appointment = classicAppointment(id);
  const prices = region === 'eu' ? classicEuPrices(id, country) : undefined;
  return {
    id,
    name: text(row.company),
    addressLines: [text(row.facilitystreet1), text(row.facilitystreet2)].filter(
      Boolean,
    ),
    city: text(row.facilitycity),
    state: text(row.statecondensed) || text(row.facilitystatecondensed),
    postalCode: text(row.facilityzipcode),
    country,
    latitude: Number(row.facilitylatitude),
    longitude: Number(row.facilitylongitude),
    phone: text(row.telephone),
    ...(text(row.officehours) ? { hours: text(row.officehours) } : {}),
    sites,
    region,
    owned,
    drawFeeCents: cents(row.fee),
    collectsSwabs: row.swabs === 1,
    // Classic status 2: "0 kits on site".
    kitsOnSite: row.status !== 2,
    ...(region === 'us' && !owned
      ? { shipping: classicShipping(id, country) }
      : {}),
    ...(prices ? { prices } : {}),
    ...(appointment ? { appointment } : {}),
    calendar: classicCalendar(id),
  };
}

/** Facilities from vctfac, with the classic list's filter (jsonlocations.asp). */
export class DbFacilities extends FacilityDirectory {
  private cache: { at: number; rows: Promise<Facility[]> } | null = null;

  constructor(private readonly db: Database) {
    super();
  }

  private all(): Promise<Facility[]> {
    if (!this.cache || Date.now() - this.cache.at > FACILITIES_TTL_MS) {
      const rows = this.db
        .query<FacilityRow>(
          `SELECT idctfac, company, facilitystreet1, facilitystreet2, facilitycity,
                  statecondensed, facilitystatecondensed, facilityzipcode,
                  facilitycountrycondensed, facilitylatitude, facilitylongitude,
                  telephone, officehours, fee, sfee, status, swabs, tts, ikms, europesite
           FROM vctfac
           WHERE state IS NOT NULL AND facilitylatitude IS NOT NULL
             AND (tts = 1 OR ikms = 1)
           ORDER BY company`,
        )
        .then((found) =>
          found
            .map(toFacility)
            .filter(
              (facility) =>
                Number.isFinite(facility.latitude) &&
                Number.isFinite(facility.longitude),
            ),
        );
      const entry = { at: Date.now(), rows };
      this.cache = entry;
      // A failed read is not kept.
      rows.catch(() => {
        if (this.cache === entry) this.cache = null;
      });
    }
    return this.cache.rows;
  }

  /** Every facility either site offers, for showing an existing order. */
  everywhere(): Promise<Facility[]> {
    return this.all();
  }

  async list(site: SiteId): Promise<Facility[]> {
    return (await this.all()).filter((facility) =>
      facility.sites.includes(site),
    );
  }

  async get(site: SiteId, id: number): Promise<Facility | null> {
    return (
      (await this.list(site)).find((facility) => facility.id === id) ?? null
    );
  }
}

/** Holidays from ttshol. wtype 1 closes every facility; other types only stop the courier. */
export class DbHolidays extends HolidayCalendar {
  private readonly cache = new Map<
    string,
    { at: number; rows: Promise<Holiday[]> }
  >();

  constructor(private readonly db: Database) {
    super();
  }

  async between(
    country: string,
    from: IsoDate,
    to: IsoDate,
  ): Promise<Holiday[]> {
    const key = country.toUpperCase();
    let entry = this.cache.get(key);
    if (!entry || Date.now() - entry.at > HOLIDAYS_TTL_MS) {
      const rows = this.db
        .query<{
          wdate: string | null;
          wname: string | null;
          wtype: number | null;
        }>('SELECT wdate, wname, wtype FROM ttshol WHERE wcountry = @country', {
          country: key,
        })
        .then((found) =>
          found.flatMap((row): Holiday[] => {
            // The dates are text; a row that cannot be read is skipped.
            const date = classicDate(row.wdate);
            return date
              ? [
                  {
                    date,
                    name: text(row.wname),
                    ownedFacilitiesClose: row.wtype === 1,
                  },
                ]
              : [];
          }),
        );
      const fresh = { at: Date.now(), rows };
      entry = fresh;
      this.cache.set(key, fresh);
      rows.catch(() => {
        if (this.cache.get(key) === fresh) this.cache.delete(key);
      });
    }
    return (await entry.rows).filter(
      (holiday) => holiday.date >= from && holiday.date <= to,
    );
  }
}
