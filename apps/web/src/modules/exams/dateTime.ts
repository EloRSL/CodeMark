const TIME_ZONE = 'Europe/Ljubljana';

/** The `max` of a date and time field: without it the browser lets the year have six digits. */
export const LAST_TIME = '9999-12-31T23:59';

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function localParts(epochMs: number): Record<string, string> {
  return Object.fromEntries(
    dateTimeFormatter
      .formatToParts(new Date(epochMs))
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, value]),
  );
}

const monthName = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, month: 'long' });

/** An exam's day for a person, in Ljubljana time: `15. 12. 2026`, in English `15 December 2026` (#179). */
export function formatExamDay(value: string, language: string): string {
  const instant = Date.parse(value);
  const parts = localParts(instant);
  if (language.startsWith('en'))
    return `${Number(parts.day)} ${monthName.format(instant)} ${parts.year}`;
  return `${Number(parts.day)}. ${Number(parts.month)}. ${parts.year}`;
}

export function formatExamTime(value: string): string {
  const parts = localParts(Date.parse(value));
  return `${parts.hour}:${parts.minute}`;
}

/** An exam's day and time for a person, without seconds: `15. 12. 2026 10:00`. */
export function formatExamDateTime(value: string, language: string): string {
  return `${formatExamDay(value, language)} ${formatExamTime(value)}`;
}

export function formatLjubljanaDateTime(value: string): string {
  const parts = localParts(Date.parse(value));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The UTC instant of a Ljubljana wall-clock time, or undefined when that time never happens. */
function ljubljanaInstant(value: string): number | undefined {
  const match = /^(\d{4,6})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new RangeError('Expected a local date and time');

  const [, year, month, day, hour, minute] = match;
  const localAsUtc = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
  );

  const offsets = new Set<number>();
  for (const hours of [-36, -12, 0, 12, 36]) {
    const sample = localParts(localAsUtc + hours * 60 * 60 * 1000);
    const representedAsUtc = Date.UTC(
      Number(sample.year),
      Number(sample.month) - 1,
      Number(sample.day),
      Number(sample.hour),
      Number(sample.minute),
    );
    offsets.add(representedAsUtc - (localAsUtc + hours * 60 * 60 * 1000));
  }

  const candidates = [...offsets]
    .map((offset) => localAsUtc - offset)
    .filter((candidate) => formatLjubljanaDateTime(new Date(candidate).toISOString()) === value)
    .sort((a, b) => a - b);

  // Ambiguous fall-back times use the earlier instant. Spring-forward gaps and impossible dates
  // (2026-02-30) have no candidate.
  return candidates[0];
}

/** Whether a well-formed local date and time happens in Ljubljana (not in a spring-forward gap). */
export function existsInLjubljana(value: string): boolean {
  return ljubljanaInstant(value) !== undefined;
}

export function parseLjubljanaDateTime(value: string): string {
  const epochMs = ljubljanaInstant(value);
  if (epochMs === undefined) throw new RangeError('The local date and time is invalid');
  return new Date(epochMs).toISOString();
}
