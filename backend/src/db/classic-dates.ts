import { isIsoDate, type IsoDate } from '../common/dates';

/**
 * The classic tables keep dates as text, typed by several generations of
 * pages: '12/31/2026', '8/5/2026', '2026/07/03', '2026-03-29', and any of
 * those followed by a time. This reads the date part of all of them.
 * Returns null for anything else (empty, '01/01/1900' placeholders are
 * returned as written; callers decide what a placeholder means).
 */
export function classicDate(value: unknown): IsoDate | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : // Columns of type date/datetime arrive as local wall-clock values.
        `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  let match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D|$)/.exec(text);
  let iso: string | null = null;
  if (match) {
    iso = `${match[3]}-${pad(+match[1])}-${pad(+match[2])}`;
  } else {
    match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\D|$)/.exec(text);
    if (match) iso = `${match[1]}-${pad(+match[2])}-${pad(+match[3])}`;
  }
  return iso && isIsoDate(iso) ? iso : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Reads a classic date-and-time text ('12/16/2026 11:48:15',
 * '12/16/2026 12:12:58 PM') as wall-clock time in the business time zone.
 */
export function fromClassicDateTime(
  value: unknown,
  timeZone: string,
): Date | null {
  const date = classicDate(value);
  if (!date || typeof value !== 'string') return null;
  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?\s*$/i.exec(
    value.trim(),
  );
  let hour = time ? +time[1] : 0;
  const meridiem = time?.[4]?.toUpperCase();
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  const wall = `${date}T${pad(hour)}:${time ? time[2] : '00'}:${time?.[3] ?? '00'}`;
  // Find the instant whose wall-clock reading in the zone is `wall`.
  const guess = new Date(`${wall}Z`);
  if (Number.isNaN(guess.getTime())) return null;
  const shown = new Date(
    `${new Intl.DateTimeFormat('sv-SE', {
      timeZone,
      dateStyle: 'short',
      timeStyle: 'medium',
    })
      .format(guess)
      .replace(' ', 'T')}Z`,
  );
  return new Date(guess.getTime() - (shown.getTime() - guess.getTime()));
}

/** 'MM/DD/YYYY', the format most classic pages write and compare. */
export function toClassicDate(date: IsoDate): string {
  const [year, month, day] = date.split('-');
  return `${month}/${day}/${year}`;
}

/**
 * 'M/D/YYYY h:mm:ss AM', what VBScript's Now() produces on the classic server,
 * in the business time zone. Columns such as ct.datetimeq hold this.
 */
export function toClassicDateTime(now: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.month}/${parts.day}/${parts.year} ${parts.hour}:${parts.minute}:${parts.second} ${parts.dayPeriod}`;
}
