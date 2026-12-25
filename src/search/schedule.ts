import { Temporal } from "@js-temporal/polyfill";
import type { ResolvedParticipant } from "../domain/participant.js";
import type { ResolvedSearchAudience } from "../domain/search.js";
import type { CalendarSnapshot } from "./calendars.js";
import type { EngineParticipant, EngineSearch } from "./engine.js";

const NANOS_PER_MINUTE = 60_000_000_000;

export interface SearchWindow {
  readonly windowStart: Temporal.ZonedDateTime;
  readonly windowEnd: Temporal.ZonedDateTime;
}
type Moment = { readonly epochNanoseconds: bigint };

/** Nothing outside the queried range matters, and clamping keeps every offset exact. */
const offsetWithin = (moment: Moment, origin: Moment, from: number, until: number): number => {
  const offset = moment.epochNanoseconds - origin.epochNanoseconds;
  if (offset <= BigInt(from)) return from;
  return offset >= BigInt(until) ? until : Number(offset);
};

/** Resolve one person's local policy into elapsed time, one entry per local day. */
const localDays = (
  { timeZone, workingHours: hours }: ResolvedParticipant,
  { windowStart, windowEnd }: SearchWindow,
): EngineParticipant["days"] => {
  const at = (moment: Moment): number =>
    Number(moment.epochNanoseconds - windowStart.epochNanoseconds);
  const lastDay = windowEnd.withTimeZone(timeZone).toPlainDate();
  const days: EngineParticipant["days"][number][] = [];
  for (
    let day = windowStart.withTimeZone(timeZone).toPlainDate();
    Temporal.PlainDate.compare(day, lastDay) <= 0;
    day = day.add({ days: 1 })
  ) {
    const between = (start: string, end: string) => ({
      start: at(day.toZonedDateTime({ timeZone, plainTime: start })),
      end: at(day.toZonedDateTime({ timeZone, plainTime: end })),
    });
    const works = hours.days.includes(day.dayOfWeek);
    days.push({
      start: at(day.toZonedDateTime({ timeZone })),
      shift: works ? between(hours.start, hours.end) : null,
      pause:
        works && hours.breakStart !== undefined && hours.breakEnd !== undefined
          ? between(hours.breakStart, hours.breakEnd)
          : null,
    });
  }
  return days;
};

/** Express a search in nanoseconds since its window opened, leaving out who takes part. */
export const engineTerms = (
  request: ResolvedSearchAudience["request"],
  { windowStart, windowEnd }: SearchWindow,
  now: Temporal.Instant,
  calendarIds: ReadonlyArray<string>,
  calendars: CalendarSnapshot,
): Omit<EngineSearch, "participants"> => {
  const length = Number(windowEnd.epochNanoseconds - windowStart.epochNanoseconds);
  const buffer = request.bufferMinutes * NANOS_PER_MINUTE;
  const within = (moment: Moment) => offsetWithin(moment, windowStart, -buffer, length + buffer);
  return {
    window: length,
    now: offsetWithin(now, windowStart, 0, length),
    step: request.stepMinutes * NANOS_PER_MINUTE,
    duration: request.durationMinutes * NANOS_PER_MINUTE,
    buffer,
    calendars: calendarIds.map((id) =>
      (calendars.busyByCalendar.get(id) ?? [])
        .map(({ start, end }) => ({ start: within(start), end: within(end) }))
        .filter(({ start, end }) => start < end),
    ),
    minAttendance: request.minAttendance,
    maxResults: request.maxResults,
  };
};

export const prepareParticipant = (
  window: SearchWindow,
  calendarIds: ReadonlyArray<string>,
  calendars: CalendarSnapshot,
) => {
  const daysByPolicy = new Map<string, EngineParticipant["days"]>();
  return (participant: ResolvedParticipant): EngineParticipant => {
    const key = JSON.stringify([participant.timeZone, participant.workingHours]);
    let days = daysByPolicy.get(key);
    if (days === undefined) {
      days = localDays(participant, window);
      daysByPolicy.set(key, days);
    }
    return {
      required: participant.required,
      weight: participant.weight,
      rule: participant.attendanceRule,
      unknown: participant.calendarIds.some(
        (id) => calendars.unknownCalendars.has(id) || !calendars.busyByCalendar.has(id),
      ),
      days,
      calendars: participant.calendarIds.map((id) => calendarIds.indexOf(id)),
    };
  };
};
