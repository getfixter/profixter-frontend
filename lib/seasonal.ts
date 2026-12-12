/**
 * Seasonal decoration switches. Plain module (no "use client") so tests and
 * server code can import it.
 *
 * WINTER SNOW (app/components/seasonal/Snowfall.tsx)
 *
 * The snow shows while the calendar date IN NEW YORK is before
 * SNOW_LAST_DAY_EXCLUSIVE, and is off from 12:00 AM New York time on that
 * date. Compared as a New York date string, so it is right whatever the
 * visitor's own time zone and across the DST change (EST/EDT) without anyone
 * having to work out an offset.
 *
 * To move the end of winter, change this one date. To turn the snow off now,
 * set it to today or earlier.
 */
export const SNOW_LAST_DAY_EXCLUSIVE = "2027-03-20";
export const SNOW_TIME_ZONE = "America/New_York";

/** "YYYY-MM-DD" for the given instant, in New York. */
export function newYorkDate(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SNOW_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isSnowSeason(now: Date = new Date()): boolean {
  return newYorkDate(now) < SNOW_LAST_DAY_EXCLUSIVE;
}
