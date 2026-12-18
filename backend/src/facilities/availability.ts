import {
  addDays,
  addWorkingDays,
  weekday,
  type IsoDate,
} from '../common/dates';
import type { Facility, Holiday } from './facility';

/**
 * A facility with no kits on site needs them sent first. The classic check
 * accepts dates 3 to 5 days out depending on the weekday, which is three
 * working days.
 */
export const NO_KITS_LEAD_WORKING_DAYS = 3;

export type ShippingMethod = 'next-business-day' | 'saturday-delivery';

export interface DayAvailability {
  date: IsoDate;
  open: boolean;
  /** Why the day cannot be chosen. Shown under the calendar. */
  reason?: string;
  /** Shipping methods offered for a visit on this day; empty when nothing ships. */
  shipping: ShippingMethod[];
}

export interface AvailabilityInput {
  facility: Facility;
  today: IsoDate;
  from: IsoDate;
  days: number;
  /** Holidays in the facility's country, covering the range. */
  holidays: Holiday[];
  /** US holidays covering the range plus three days: the lab and its courier follow them. */
  labHolidays: Holiday[];
  /** Last day that can be booked. */
  lastDate?: IsoDate;
  /**
   * A producer credit code pays for next-business-day shipping only, so days
   * that need Saturday delivery are not available with one.
   */
  nextBusinessDayShippingOnly?: boolean;
}

const DAY_NAMES = [
  'Sundays',
  'Mondays',
  'Tuesdays',
  'Wednesdays',
  'Thursdays',
  'Fridays',
  'Saturdays',
];
const dayName = (day: number) => DAY_NAMES[day];

const closed = (date: IsoDate, reason: string): DayAvailability => ({
  date,
  open: false,
  reason,
  shipping: [],
});

/**
 * Which days a visit can be booked, and how samples can ship on each. Pure:
 * the same answer drives the calendar in the browser and the check when an
 * order is placed, so a day the calendar offers is never refused later.
 */
export function availability(input: AvailabilityInput): DayAvailability[] {
  const { facility, today, holidays, labHolidays } = input;
  const { calendar } = facility;
  const earliest = facility.kitsOnSite
    ? today
    : addWorkingDays(today, NO_KITS_LEAD_WORKING_DAYS);
  const holidayOn = new Map(holidays.map((holiday) => [holiday.date, holiday]));
  const labClosedOn = new Set(labHolidays.map((holiday) => holiday.date));
  const ships = !facility.owned && !!facility.shipping;

  return Array.from({ length: input.days }, (_, offset) => {
    const date = addDays(input.from, offset);
    const day = weekday(date);

    if (date < today) return closed(date, 'In the past');
    if (input.lastDate && date > input.lastDate) {
      return closed(date, 'Not open for booking yet');
    }
    if (calendar.closedFrom && date >= calendar.closedFrom) {
      return closed(date, 'This facility is no longer collecting');
    }
    if (date < earliest) {
      return closed(
        date,
        'Collection kits must be sent to this facility first',
      );
    }
    if (calendar.closedDates?.includes(date))
      return closed(date, 'Closed this day');

    const holiday = holidayOn.get(date);
    if (holiday && (!facility.owned || holiday.ownedFacilitiesClose)) {
      return closed(date, `Closed for ${holiday.name}`);
    }
    if (
      !calendar.weekdays.includes(day) &&
      !calendar.extraOpenDates?.includes(date)
    ) {
      return closed(date, `Does not collect on ${dayName(day)}`);
    }
    if (!ships) return { date, open: true, shipping: [] };

    // Samples from an associated facility travel to the lab. A Friday sample
    // sent next-business-day arrives Monday; if the lab is closed that Monday
    // it would sit over a long weekend.
    const beforeLongWeekend = day === 5 && labClosedOn.has(addDays(date, 3));
    const saturday = facility.shipping?.saturdayDeliveryCents !== undefined;
    const shipping: ShippingMethod[] = [];
    if (!beforeLongWeekend) shipping.push('next-business-day');
    // Saturday delivery makes sense for samples drawn Thursday or Friday.
    if (
      saturday &&
      (day === 4 || day === 5) &&
      !input.nextBusinessDayShippingOnly
    ) {
      shipping.push('saturday-delivery');
    }
    if (shipping.length === 0) {
      return closed(
        date,
        'Samples drawn this day would not reach the lab before the holiday weekend',
      );
    }
    return { date, open: true, shipping };
  });
}
