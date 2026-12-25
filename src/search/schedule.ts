import type { Temporal } from "@js-temporal/polyfill";
import type { ResolvedParticipant, WorkingHours } from "../domain/participant.js";
import type { ResolvedSearchAudience } from "../domain/search.js";
import type { CalendarSnapshot } from "./calendars.js";
import type { EngineParticipant, EngineSearch } from "./engine.js";

const NANOS_PER_MINUTE = 60_000_000_000;
const NANOS_PER_SECOND = 1_000_000_000;
const DAY_NANOS = 86_400_000_000_000n;
const TRANSITION_MARGIN_NANOS = 7_200_000_000_000n;

export interface SearchWindow {
  readonly windowStart: Temporal.ZonedDateTime;
  readonly windowEnd: Temporal.ZonedDateTime;
}

export interface TimeZoneTransition {
  readonly atNs: bigint;
  readonly offsetNs: number;
  readonly offset: string;
}

interface LocalDayAnchor {
  readonly startOffset: number;
  readonly dayOfWeek: number;
  readonly plainDate: Temporal.PlainDate | null;
}

export interface TimeZoneTimeline {
  readonly timeZone: string;
  readonly timeZoneId: string;
  readonly startNs: bigint;
  readonly endNs: bigint;
  readonly initialOffsetNs: number;
  readonly initialOffset: string;
  readonly transitions: ReadonlyArray<TimeZoneTransition>;
  readonly days: ReadonlyArray<LocalDayAnchor>;
}

const offsetWithin = (
  momentNs: bigint,
  originNs: bigint,
  from: number,
  fromNs: bigint,
  until: number,
  untilNs: bigint,
): number => {
  const offset = momentNs - originNs;
  if (offset <= fromNs) return from;
  return offset >= untilNs ? until : Number(offset);
};

const parseClockTimeNanos = (value: string): number => {
  const parts = value.split(":");
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  const seconds = parts[2] === undefined ? 0 : Number(parts[2]);
  return (hours * 3600 + minutes * 60 + seconds) * NANOS_PER_SECOND;
};

const buildTimeZoneTimeline = (
  timeZone: string,
  { windowStart, windowEnd }: SearchWindow,
  originNs: bigint,
): TimeZoneTimeline => {
  const firstDay = windowStart.withTimeZone(timeZone).toPlainDate();
  const lastDay = windowEnd.withTimeZone(timeZone).toPlainDate();
  const startZdt = firstDay.toZonedDateTime({ timeZone });
  const endZdt = lastDay.add({ days: 1 }).toZonedDateTime({ timeZone });
  const startNs = startZdt.epochNanoseconds;
  const endNs = endZdt.epochNanoseconds;

  const transitions: TimeZoneTransition[] = [];
  const dayCount = firstDay.until(lastDay).days + 1;
  const startOffsetNs = startZdt.offsetNanoseconds;
  const endOffsetNs = endZdt.offsetNanoseconds;
  let hasOffsetChange =
    startOffsetNs !== endOffsetNs || endNs - startNs !== BigInt(dayCount) * DAY_NANOS;
  if (!hasOffsetChange && dayCount > 15) {
    const midZdt = firstDay.add({ days: Math.floor(dayCount / 2) }).toZonedDateTime({ timeZone });
    hasOffsetChange = midZdt.offsetNanoseconds !== startOffsetNs;
  }
  if (hasOffsetChange) {
    let cursor = startZdt;
    for (;;) {
      const next = cursor.getTimeZoneTransition("next");
      if (next === null || next.epochNanoseconds >= endNs) break;
      transitions.push({
        atNs: next.epochNanoseconds,
        offsetNs: next.offsetNanoseconds,
        offset: next.offset,
      });
      cursor = next;
    }
  }

  const firstDaySkippedMidnight =
    startZdt.hour !== 0 ||
    startZdt.minute !== 0 ||
    startZdt.second !== 0 ||
    startZdt.nanosecond !== 0;

  const days: LocalDayAnchor[] = [];
  let dayStartNs = startNs;
  let dayOfWeek = firstDay.dayOfWeek;
  for (let index = 0; index < dayCount; index++) {
    const nearTransition = transitions.some(
      (t) =>
        t.atNs >= dayStartNs - TRANSITION_MARGIN_NANOS &&
        t.atNs <= dayStartNs + DAY_NANOS + TRANSITION_MARGIN_NANOS,
    );
    if (!nearTransition && !(index === 0 && firstDaySkippedMidnight)) {
      days.push({
        startOffset: Number(dayStartNs - originNs),
        dayOfWeek,
        plainDate: null,
      });
      dayStartNs += DAY_NANOS;
      dayOfWeek = (dayOfWeek % 7) + 1;
    } else {
      const day = firstDay.add({ days: index });
      const actualStartNs =
        index === 0 ? startNs : day.toZonedDateTime({ timeZone }).epochNanoseconds;
      days.push({
        startOffset: Number(actualStartNs - originNs),
        dayOfWeek: day.dayOfWeek,
        plainDate: day,
      });
      dayStartNs = day.add({ days: 1 }).toZonedDateTime({ timeZone }).epochNanoseconds;
      dayOfWeek = (day.dayOfWeek % 7) + 1;
    }
  }

  return {
    timeZone,
    timeZoneId: startZdt.timeZoneId,
    startNs,
    endNs,
    initialOffsetNs: startZdt.offsetNanoseconds,
    initialOffset: startZdt.offset,
    transitions,
    days,
  };
};

/** Resolve one person's local policy into elapsed time, one entry per local day. */
const localDays = (
  timeline: TimeZoneTimeline,
  hours: WorkingHours,
  originNs: bigint,
): EngineParticipant["days"] => {
  const { timeZone } = timeline;
  const startNanos = parseClockTimeNanos(hours.start);
  const endNanos = parseClockTimeNanos(hours.end);
  const hasBreak = hours.breakStart !== undefined && hours.breakEnd !== undefined;
  const breakStartNanos = hasBreak ? parseClockTimeNanos(hours.breakStart) : 0;
  const breakEndNanos = hasBreak ? parseClockTimeNanos(hours.breakEnd) : 0;
  let dayMask = 0;
  for (const weekday of hours.days) dayMask |= 1 << weekday;

  const at = (moment: Temporal.ZonedDateTime): number => Number(moment.epochNanoseconds - originNs);
  const days: EngineParticipant["days"][number][] = [];
  for (const anchor of timeline.days) {
    const works = (dayMask & (1 << anchor.dayOfWeek)) !== 0;
    if (!works) {
      days.push({ start: anchor.startOffset, shift: null, pause: null });
      continue;
    }
    if (anchor.plainDate === null) {
      days.push({
        start: anchor.startOffset,
        shift: { start: anchor.startOffset + startNanos, end: anchor.startOffset + endNanos },
        pause: hasBreak
          ? { start: anchor.startOffset + breakStartNanos, end: anchor.startOffset + breakEndNanos }
          : null,
      });
      continue;
    }
    const day = anchor.plainDate;
    const between = (start: string, end: string) => ({
      start: at(day.toZonedDateTime({ timeZone, plainTime: start })),
      end: at(day.toZonedDateTime({ timeZone, plainTime: end })),
    });
    days.push({
      start: anchor.startOffset,
      shift: between(hours.start, hours.end),
      pause:
        hours.breakStart !== undefined && hours.breakEnd !== undefined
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
  const originNs = windowStart.epochNanoseconds;
  const length = Number(windowEnd.epochNanoseconds - originNs);
  const buffer = request.bufferMinutes * NANOS_PER_MINUTE;
  const from = -buffer;
  const until = length + buffer;
  const fromNs = BigInt(from);
  const untilNs = BigInt(until);
  return {
    window: length,
    now: offsetWithin(now.epochNanoseconds, originNs, 0, 0n, length, BigInt(length)),
    step: request.stepMinutes * NANOS_PER_MINUTE,
    duration: request.durationMinutes * NANOS_PER_MINUTE,
    buffer,
    calendars: calendarIds.map((id) => {
      const raw = calendars.busyByCalendar.get(id);
      if (raw === undefined || raw.length === 0) return [];
      const intervals: Array<{ start: number; end: number }> = [];
      for (const { start, end } of raw) {
        const s = offsetWithin(start.epochNanoseconds, originNs, from, fromNs, until, untilNs);
        const e = offsetWithin(end.epochNanoseconds, originNs, from, fromNs, until, untilNs);
        if (s < e) intervals.push({ start: s, end: e });
      }
      return intervals;
    }),
    minAttendance: request.minAttendance,
    maxResults: request.maxResults,
  };
};

export const prepareSearchSchedule = (
  window: SearchWindow,
  calendarIds: ReadonlyArray<string>,
  calendars: CalendarSnapshot,
) => {
  const originNs = window.windowStart.epochNanoseconds;
  const timelines = new Map<string, TimeZoneTimeline>();
  const daysByPolicy = new Map<string, EngineParticipant["days"]>();
  const calendarIndex = new Map<string, number>(calendarIds.map((id, index) => [id, index]));

  const timelineFor = (timeZone: string): TimeZoneTimeline => {
    const existing = timelines.get(timeZone);
    if (existing !== undefined) return existing;
    const created = buildTimeZoneTimeline(timeZone, window, originNs);
    timelines.set(timeZone, created);
    return created;
  };

  const toEngineParticipant = (participant: ResolvedParticipant): EngineParticipant => {
    const key = JSON.stringify([participant.timeZone, participant.workingHours]);
    let days = daysByPolicy.get(key);
    if (days === undefined) {
      const timeline = timelineFor(participant.timeZone);
      days = localDays(timeline, participant.workingHours, originNs);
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
      calendars: participant.calendarIds.map((id) => calendarIndex.get(id) ?? -1),
    };
  };

  return { timelines, toEngineParticipant };
};
