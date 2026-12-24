import { Temporal } from "@js-temporal/polyfill";
import { Clock, Effect } from "effect";
import type { ResolvedSearchAudience, SearchResult } from "./domain/search.js";
import type { FinderError } from "./errors.js";
import { CalendarAvailability } from "./providers.js";
import { readCalendarSnapshot } from "./search/calendars.js";
import { runEngine, type EngineChoice } from "./search/engine.js";
import { meetingCandidate } from "./search/explanations.js";
import { engineParticipant, engineTerms } from "./search/schedule.js";
import { searchWindow } from "./search/window.js";
export type {
  ParticipantObservation,
  MeetingCandidate,
  CalendarError,
  SearchResult,
} from "./domain/search.js";
/** Time zone work adds up across a large audience, so each item gives cancellation a turn. */
const inTurns = <A, B>(items: ReadonlyArray<A>, convert: (item: A) => B) =>
  Effect.forEach(items, (item) => Effect.map(Effect.yieldNow, () => convert(item)));

export const searchAudience = (
  audience: ResolvedSearchAudience,
): Effect.Effect<SearchResult, FinderError, CalendarAvailability> =>
  Effect.gen(function* () {
    const { timeZone, bufferMinutes } = audience.request;
    const window = yield* searchWindow(audience);
    const { windowStart, windowEnd } = window;
    const calendarIds = [
      ...new Set(audience.participants.flatMap((participant) => participant.calendarIds)),
    ];
    const queryStart = windowStart.subtract({ minutes: bufferMinutes }).toInstant().toString();
    const queryEnd = windowEnd.add({ minutes: bufferMinutes }).toInstant().toString();
    const service = yield* CalendarAvailability;
    const availability = yield* service.query(calendarIds, queryStart, queryEnd);
    const calendars = yield* readCalendarSnapshot(availability, calendarIds, queryStart, queryEnd);
    const now = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis);
    const terms = engineTerms(audience.request, window, now, calendarIds, calendars);
    const participants = yield* inTurns(audience.participants, (participant) =>
      engineParticipant(participant, window, calendarIds, calendars),
    );
    const found = yield* runEngine({ ...terms, participants });
    const present = (choice: EngineChoice) =>
      meetingCandidate(audience, windowStart.toInstant(), choice);
    return {
      timeZone,
      audience,
      searchedAt: now.toString(),
      candidates: yield* inTurns(found.candidates, present),
      blockedAlternatives: yield* inTurns(found.blocked, present),
      evaluatedCount: found.evaluatedCount,
      validCount: found.validCount,
      calendarsWithErrors: calendars.errors,
    };
  }).pipe(Effect.withSpan("meeting-finder.search.evaluate"));
