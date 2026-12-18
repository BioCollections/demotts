/** Calendar dates as 'YYYY-MM-DD' strings. No times, no time zones. */
export type IsoDate = string;

export const isIsoDate = (value: unknown): value is IsoDate =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

const toUtc = (date: IsoDate) => new Date(`${date}T00:00:00Z`);

export const addDays = (date: IsoDate, days: number): IsoDate => {
  const utc = toUtc(date);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
};

/** 0 = Sunday ... 6 = Saturday. */
export const weekday = (date: IsoDate): number => toUtc(date).getUTCDay();

/** Today's date where the business is, not where the server or visitor is. */
export function todayIn(timeZone: string, now = new Date()): IsoDate {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** The date `count` working days (Mon-Fri) after `from`. */
export function addWorkingDays(from: IsoDate, count: number): IsoDate {
  let date = from;
  let left = count;
  while (left > 0) {
    date = addDays(date, 1);
    const day = weekday(date);
    if (day !== 0 && day !== 6) left -= 1;
  }
  return date;
}
