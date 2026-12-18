import {
  classicDate,
  fromClassicDateTime,
  toClassicDate,
  toClassicDateTime,
} from './classic-dates';

describe('classic date text', () => {
  it('reads every format found in the tables', () => {
    expect(classicDate('12/31/2026')).toBe('2026-12-31');
    expect(classicDate('8/5/2026')).toBe('2026-08-05');
    expect(classicDate('2026/07/03')).toBe('2026-07-03');
    expect(classicDate('2026-03-29')).toBe('2026-03-29');
    expect(classicDate('12/31/2020 19:53:44')).toBe('2020-12-31');
    expect(classicDate('12/16/2026 11:54:35 AM')).toBe('2026-12-16');
    expect(classicDate(' 01/01/1900 ')).toBe('1900-01-01');
  });

  it('gives null for anything that is not a date', () => {
    for (const value of [
      '',
      '   ',
      'N/A',
      '13/45/2026',
      '2026-02-30',
      null,
      7,
    ]) {
      expect(classicDate(value)).toBeNull();
    }
  });

  it('reads a date column value without shifting the day', () => {
    expect(classicDate(new Date(2026, 11, 1, 0, 0, 0))).toBe('2026-12-01');
  });

  it('reads a date and time as Eastern wall-clock time', () => {
    const zone = 'America/New_York';
    expect(
      fromClassicDateTime('12/16/2026 11:48:15', zone)?.toISOString(),
    ).toBe('2026-12-16T16:48:15.000Z');
    expect(
      fromClassicDateTime('7/4/2026 12:03:09 AM', zone)?.toISOString(),
    ).toBe('2026-07-04T04:03:09.000Z');
    expect(
      fromClassicDateTime('12/16/2026 12:12:58 PM', zone)?.toISOString(),
    ).toBe('2026-12-16T17:12:58.000Z');
    expect(fromClassicDateTime('nonsense', zone)).toBeNull();
  });

  it('writes the formats the classic pages write', () => {
    expect(toClassicDate('2026-08-05')).toBe('08/05/2026');
    expect(
      toClassicDateTime(new Date('2026-12-16T16:54:05Z'), 'America/New_York'),
    ).toBe('12/16/2026 11:54:05 AM');
    expect(
      toClassicDateTime(new Date('2026-07-04T04:03:09Z'), 'America/New_York'),
    ).toBe('7/4/2026 12:03:09 AM');
  });
});
