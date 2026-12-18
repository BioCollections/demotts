import type { Facility } from './facility';

/*
 * Rules the classic sites hard-code by facility id instead of keeping in the
 * database (request.asp, request_eu.asp, datevisit.asp, datevisit_eu.asp,
 * IKMS datevisit.asp, as of December 2026). They are gathered here so there
 * is one place to change them, until they move into facility columns.
 */

const MON_FRI = [1, 2, 3, 4, 5];

/** Days samples are collected. Anything not listed is Monday to Friday. */
const WEEKDAYS: Record<number, number[]> = {
  // Miami and Los Angeles also open on Saturday mornings.
  4: [1, 2, 3, 4, 5, 6],
  83: [1, 2, 3, 4, 5, 6],
  1120: [1, 2, 3],
  1136: [1, 2, 3],
  1140: [1, 2, 3],
  1141: [1, 2, 3],
  1149: [1, 2],
  1162: [1, 2, 3, 5],
  1176: [4],
};

const CLOSED_DATES: Record<number, string[]> = {
  1136: ['2026-11-24'],
  1162: ['2026-09-10'],
};

const CLOSED_FROM: Record<number, string> = { 1120: '2026-07-31' };

/** Weekend collection events at facilities that are otherwise closed then. */
const EXTRA_OPEN_DATES: Record<number, string[]> = {
  1142: ['2027-04-17', '2027-04-18'],
  1166: [
    '2026-11-07',
    '2026-11-08',
    '2027-04-17',
    '2027-04-18',
    '2027-11-06',
    '2027-11-07',
  ],
};

const BOOK_ONLINE =
  "This facility sees clients by appointment only. Book your time on the facility's website after ordering.";
const APPOINTMENTS: Record<number, { note: string; url: string }> = {
  1161: {
    note: BOOK_ONLINE,
    url: 'https://Curitt.as.me/?appointmentType=95160354',
  },
  1162: {
    note: BOOK_ONLINE,
    url: 'https://Curitt.as.me/?appointmentType=95160363',
  },
};

/** European prices that differ from the catalogue, in euro cents. */
const EU_PRICES: Record<number, Record<string, number>> = {
  1035: { 'eu-gsp': 12000, mgen: 5000 },
  1039: { 'eu-gsp': 12000, mgen: 5000 },
  1051: { 'eu-gsp': 12000, mgen: 5000 },
  1161: { 'eu-gsp': 17500 },
  1162: { 'eu-gsp': 17500 },
  1176: { 'eu-gsp': 15000 },
};
const UK_PRICES = { 'eu-gsp': 19000 };

export function classicCalendar(id: number): Facility['calendar'] {
  return {
    weekdays: WEEKDAYS[id] ?? MON_FRI,
    ...(CLOSED_DATES[id] ? { closedDates: CLOSED_DATES[id] } : {}),
    ...(CLOSED_FROM[id] ? { closedFrom: CLOSED_FROM[id] } : {}),
    ...(EXTRA_OPEN_DATES[id] ? { extraOpenDates: EXTRA_OPEN_DATES[id] } : {}),
  };
}

export const classicAppointment = (id: number): Facility['appointment'] =>
  APPOINTMENTS[id];

export function classicEuPrices(
  id: number,
  country: string,
): Facility['prices'] {
  return (
    EU_PRICES[id] ??
    (country === 'GB' || country === 'UK' ? UK_PRICES : undefined)
  );
}

/**
 * Shipping from a facility the company does not own (datevisit.asp 205-226).
 * United States and Puerto Rico: $35 next business day, $65 Saturday
 * delivery. Elsewhere: $50, or $95 from Medellin, and no Saturday delivery.
 * Phoenix (468) ships free; the classic page charges it only to customers
 * with a reactive hepatitis C result or a sample to redraw, which is not
 * carried over yet.
 */
export function classicShipping(
  id: number,
  country: string,
): NonNullable<Facility['shipping']> {
  if (country === 'US' || country === 'PR') {
    return {
      nextBusinessDayCents: id === 468 ? 0 : 3500,
      saturdayDeliveryCents: 6500,
    };
  }
  return { nextBusinessDayCents: id === 753 ? 9500 : 5000 };
}

/** Classic ct.idbranch for an order at a facility (requestproc.asp 1052-1061). */
export function classicBranch(facilityId: number, region: 'us' | 'eu'): number {
  if (region === 'eu') return 22;
  const branches: Record<number, number> = {
    4: 1,
    83: 3,
    562: 19,
    676: 20,
    864: 23,
    1048: 28,
    867: 24,
  };
  return branches[facilityId] ?? 1;
}
