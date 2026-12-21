import { HttpError } from '../lib/errors.js';

/** Africa/Lagos is UTC+1 all year (no DST). */
export const LAGOS_OFFSET_MS = 3_600_000;
const DAY = 864e5;

/** Today's date in Lagos as YYYY-MM-DD. */
export function lagosDate(d = new Date()) {
  return new Date(d.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC instant for 00:00 Lagos on a YYYY-MM-DD date. */
export const lagosMidnight = (ymd) => new Date(`${ymd}T00:00:00+01:00`);

const addDays = (ymd, n) => lagosDate(new Date(lagosMidnight(ymd).getTime() + n * DAY));

/**
 * A reporting period in Lagos days, inclusive of both ends, plus the equally long period
 * just before it (for "% change"). Defaults to month-to-date. At most 366 days.
 */
export function resolvePeriod({ from, to } = {}, now = new Date()) {
  const today = lagosDate(now);
  const end = to || today;
  const start = from || `${end.slice(0, 7)}-01`;
  if (start > end)
    throw new HttpError(422, 'VALIDATION_ERROR', 'The start date must be before the end date.', {
      fields: { from: 'Must be on or before the end date' },
    });
  const startAt = lagosMidnight(start);
  const endAt = lagosMidnight(addDays(end, 1)); // exclusive
  const days = Math.round((endAt - startAt) / DAY);
  if (days > 366)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Choose a period of a year or less.', {
      fields: { from: 'A year or less' },
    });
  const prevStartAt = new Date(startAt.getTime() - days * DAY);
  return {
    from: start,
    to: end,
    days,
    startAt,
    endAt,
    prev: {
      from: lagosDate(prevStartAt),
      to: addDays(start, -1),
      startAt: prevStartAt,
      endAt: startAt,
    },
    /** Every Lagos day in the period, for filling gaps in daily series. */
    dayList: Array.from({ length: days }, (_, i) => addDays(start, i)),
  };
}

/** SQL for the Lagos calendar day of a UTC timestamp column. */
export const lagosDay = (col) => `DATE(${col} + INTERVAL 1 HOUR)`;

/** % change, rounded to 1 dp; null when there's nothing to compare against. */
export function pctChange(now, before) {
  if (!before) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}
