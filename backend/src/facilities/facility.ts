import type { IsoDate } from '../common/dates';
import type { SiteId } from '../site/sites';

/** Decides catalogue, currency, shipping and payment provider. Classic: vctfac.europesite. */
export type Region = 'us' | 'eu';

/**
 * A place where samples are drawn (classic vctfac).
 *
 * The classic pages hard-code many rules by facility id, in both JavaScript
 * and ASP: which weekdays a site collects, one-off closures, shipping prices,
 * who needs an appointment. Here every such rule is a field on the facility,
 * so a change is a data change, and the browser and server cannot disagree.
 */
export interface Facility {
  id: number;
  name: string;
  addressLines: string[];
  city: string;
  /** State or province code; empty where the country has none. */
  state: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  latitude: number;
  longitude: number;
  phone: string;
  /** Free text, as the facility describes its hours. */
  hours?: string;
  /** Sites that offer this facility (classic tts / ikms flags). */
  sites: SiteId[];
  region: Region;
  /**
   * Company-owned site (classic sfee = 0, category "TTS"). Samples do not
   * need shipping. Otherwise an associated draw facility ("ADF").
   */
  owned: boolean;
  /**
   * Collection fee the facility itself charges at the visit, in its own
   * currency's minor units. Shown to the customer, never charged online.
   */
  drawFeeCents: number;
  /** Throat and rectal swabs can be collected here (classic swabs = 1). */
  collectsSwabs: boolean;
  /**
   * False when collection kits must be sent to the facility first (classic
   * status = 2): the earliest visit is NO_KITS_LEAD_WORKING_DAYS away.
   */
  kitsOnSite: boolean;
  /**
   * How samples get to the lab from a facility that is not owned, with prices
   * in minor units. Absent: nothing to ship or choose.
   */
  shipping?: {
    nextBusinessDayCents: number;
    /** Offered for visits late in the week; the only option before a Monday holiday. */
    saturdayDeliveryCents?: number;
  };
  /**
   * Prices that differ at this facility, by catalogue item id, in minor
   * units. Classic: the European price table keyed by facility id.
   */
  prices?: Record<string, number>;
  /** The visit must be booked with the facility separately. */
  appointment?: { note: string; url?: string };
  /** Shown when the facility is chosen, e.g. an upcoming closure. */
  notice?: string;
  calendar: {
    /** Weekdays samples are collected, 0 = Sunday ... 6 = Saturday. */
    weekdays: number[];
    /** One-off closed days. */
    closedDates?: IsoDate[];
    /** Closed for good from this date. */
    closedFrom?: IsoDate;
    /** One-off open days that would otherwise be closed (weekend events). */
    extraOpenDates?: IsoDate[];
  };
}

/** Where facilities come from. Classic: vctfac joined to vctfacpricingcurrent. */
export abstract class FacilityDirectory {
  /** Facilities a site offers. Classic filter: tts = 1 or ikms = 1, with coordinates. */
  abstract list(site: SiteId): Promise<Facility[]>;
  abstract get(site: SiteId, id: number): Promise<Facility | null>;
}

export interface Holiday {
  date: IsoDate;
  name: string;
  /**
   * Whether company-owned facilities close too (classic ttshol.wtype = 1).
   * Other holidays only stop associated facilities, because the courier
   * does not run.
   */
  ownedFacilitiesClose: boolean;
}

/** Classic table ttshol, by facility country. */
export abstract class HolidayCalendar {
  abstract between(
    country: string,
    from: IsoDate,
    to: IsoDate,
  ): Promise<Holiday[]>;
}
