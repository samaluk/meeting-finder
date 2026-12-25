import type { Temporal } from "@js-temporal/polyfill";
import type { ResolvedParticipant } from "../domain/participant.js";
import type {
  MeetingCandidate,
  ParticipantObservation,
  ResolvedSearchAudience,
} from "../domain/search.js";
import type { EngineChoice, EngineExplanation, EngineInterval } from "./engine.js";

const NANOS_PER_MINUTE = 60_000_000_000;
const REASONS = {
  day_off: "non-working day",
  pause: "working break",
  hours: "outside working hours",
} as const;

/** Present an engine choice as instants, local times, and minutes. */
export const meetingCandidate = (
  audience: ResolvedSearchAudience,
  origin: Temporal.Instant,
  choice: EngineChoice,
): MeetingCandidate => {
  const instant = (offset: number) => origin.add({ nanoseconds: offset });
  const interval = ({ start, end }: EngineInterval) => ({
    start: instant(start).toString(),
    end: instant(end).toString(),
  });
  const start = instant(choice.meeting.start);
  const end = instant(choice.meeting.end);
  const length = choice.meeting.end - choice.meeting.start;
  const times = new Map<string, { localStart: string; localEnd: string }>();
  const localTimes = (timeZone: string) => {
    const existing = times.get(timeZone);
    if (existing !== undefined) return existing;
    const local = {
      localStart: start.toZonedDateTimeISO(timeZone).toString(),
      localEnd: end.toZonedDateTimeISO(timeZone).toString(),
    };
    times.set(timeZone, local);
    return local;
  };
  const observe = (
    participant: ResolvedParticipant,
    { observation, portions }: EngineExplanation,
  ): ParticipantObservation => ({
    participantId: participant.id,
    attendanceRule: participant.attendanceRule,
    ruleSatisfied: observation.attendance !== null,
    availableIntervals: portions.map(interval),
    availableMinutes: observation.available / NANOS_PER_MINUTE,
    longestAvailableMinutes: observation.longest / NANOS_PER_MINUTE,
    longestAvailablePercentage: (observation.longest * 100) / length,
    ...(observation.attendance === null
      ? {}
      : { attendanceInterval: interval(observation.attendance) }),
    state: observation.state,
    ...localTimes(participant.timeZone),
    ...(observation.reason === null ? {} : { reason: REASONS[observation.reason] }),
  });
  const explained = audience.participants.map((participant, index) => {
    const explanation = choice.participants[index];
    if (explanation === undefined) throw new Error(`engine did not explain ${participant.id}`);
    return observe(participant, explanation);
  });
  return {
    ...interval(choice.meeting),
    score: choice.score / 10,
    availableWeight: choice.availableWeight,
    totalWeight: choice.totalWeight,
    availableCount: choice.availableCount,
    attendance: choice.availableCount,
    requiredConflicts: audience.participants
      .filter((_, index) => choice.conflicts.includes(index))
      .map(({ id }) => id),
    participants: explained,
  };
};
