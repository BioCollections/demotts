import { isIsoDate, type IsoDate } from '../common/dates';

/*
 * The talent search of the Producer/Agent dashboard (classic jsonpdash.asp):
 * how what was typed is understood, and how fast one account may search.
 */

export const SEARCH_MIN_LENGTH = 3;
export const SEARCH_MAX_LENGTH = 50;

export type SearchTerm =
  /** A TTS ID # or a "date of birth + initials" key, both matched from the start. */
  | { kind: 'number'; text: string }
  | { kind: 'birth-date'; date: IsoDate; typed: string }
  /** First, last or stage name, or the "date of birth + initials" key. */
  | { kind: 'name'; text: string };

/**
 * Null when there is nothing to search for: too short, too long, or a `%`
 * (classic ends the request on one, so nobody can list everyone).
 */
export function readSearch(input: string): SearchTerm | null {
  const text = input.trim();
  if (
    text.length < SEARCH_MIN_LENGTH ||
    text.length > SEARCH_MAX_LENGTH ||
    text.includes('%')
  ) {
    return null;
  }
  if (/^\d+$/.test(text)) return { kind: 'number', text };
  const date = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (date) {
    const pad = (part: string) => part.padStart(2, '0');
    const iso = `${date[3]}-${pad(date[1])}-${pad(date[2])}`;
    return isIsoDate(iso)
      ? { kind: 'birth-date', date: iso, typed: text }
      : null;
  }
  return { kind: 'name', text };
}

/** `text%` for LIKE ... ESCAPE '\', with the typed text taken literally. */
export const startsWith = (text: string) =>
  `${text.replace(/[\\%_[]/g, '\\$&')}%`;

/**
 * How many searches one account may make. Reaching any of these disables the
 * account and alerts staff, exactly as jsonpdash.asp does (lines 117-123): it
 * is what stops someone from walking through the whole talent list.
 */
export const SEARCH_LIMITS: readonly { seconds: number; searches: number }[] = [
  { seconds: 5, searches: 3 },
  { seconds: 60, searches: 10 },
  { seconds: 600, searches: 30 },
  { seconds: 3600, searches: 50 },
  { seconds: 4 * 3600, searches: 100 },
  { seconds: 24 * 3600, searches: 300 },
];

/** Accounts the classic page never limits (jsonpdash.asp 115). */
export const SEARCH_LIMIT_EXEMPT: readonly number[] = [3357, 3494, 3505];

const DAY_MS = 24 * 3600 * 1000;

/**
 * Counts each account's searches of the last day, in memory. Enough for one
 * backend process; the classic page counts rows of ttslogsearch instead.
 */
export class SearchThrottle {
  private readonly times = new Map<number, number[]>();

  /**
   * Notes one search and says whether the account has now searched too much:
   * the search that reaches a limit is the one that trips it, as in classic.
   */
  record(userId: number, now = Date.now()): boolean {
    const kept = (this.times.get(userId) ?? []).filter(
      (time) => now - time < DAY_MS,
    );
    kept.push(now);
    this.times.set(userId, kept);
    if (this.times.size > 20_000) this.sweep(now);
    return SEARCH_LIMITS.some(
      ({ seconds, searches }) =>
        kept.filter((time) => now - time < seconds * 1000).length >= searches,
    );
  }

  forget(userId: number): void {
    this.times.delete(userId);
  }

  private sweep(now: number): void {
    for (const [userId, times] of this.times) {
      if (times.every((time) => now - time >= DAY_MS))
        this.times.delete(userId);
    }
  }
}
