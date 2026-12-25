import { Temporal } from "@js-temporal/polyfill";
import type { ResolvedParticipant } from "../domain/participant.js";
import type {
  MeetingCandidate,
  ParticipantObservation,
  ResolvedSearchAudience,
} from "../domain/search.js";
import type { EngineChoice, EngineExplanation, EngineInterval } from "./engine.js";
import type { TimeZoneTimeline } from "./schedule.js";

const NANOS_PER_MINUTE = 60_000_000_000;
const NANOS_PER_SECOND = 1_000_000_000n;
const MAX_FAST_EPOCH_NANOS = 253_402_300_800_000_000_000n;
const REASONS = {
  day_off: "non-working day",
  pause: "working break",
  hours: "outside working hours",
} as const;

const formatPlainIso = (epochNanoseconds: bigint): string => {
  const seconds = epochNanoseconds / NANOS_PER_SECOND;
  const subSecond = Number(epochNanoseconds % NANOS_PER_SECOND);
  const base = new Date(Number(seconds) * 1000).toISOString().slice(0, 19);
  if (subSecond === 0) return base;
  const fraction = String(subSecond).padStart(9, "0").replace(/0+$/, "");
  return `${base}.${fraction}`;
};

const formatUtcIso = (epochNanoseconds: bigint): string => {
  if (epochNanoseconds < 0n || epochNanoseconds >= MAX_FAST_EPOCH_NANOS) {
    return Temporal.Instant.fromEpochNanoseconds(epochNanoseconds).toString();
  }
  return `${formatPlainIso(epochNanoseconds)}Z`;
};

const formatZonedIso = (
  instantNs: bigint,
  timeZone: string,
  timeline: TimeZoneTimeline | undefined,
): string => {
  if (timeline !== undefined && instantNs >= timeline.startNs && instantNs < timeline.endNs) {
    let offsetNs = timeline.initialOffsetNs;
    let offset = timeline.initialOffset;
    for (const transition of timeline.transitions) {
      if (instantNs >= transition.atNs) {
        offsetNs = transition.offsetNs;
        offset = transition.offset;
      } else {
        break;
      }
    }
    const localNs = instantNs + BigInt(offsetNs);
    if (localNs >= 0n && localNs < MAX_FAST_EPOCH_NANOS) {
      return `${formatPlainIso(localNs)}${offset}[${timeline.timeZoneId}]`;
    }
  }
  return Temporal.Instant.fromEpochNanoseconds(instantNs).toZonedDateTimeISO(timeZone).toString();
};

/** Present engine choices as instants, local times, and minutes, reusing formatting work across results. */
export const createCandidatePresenter = (
  audience: ResolvedSearchAudience,
  origin: Temporal.Instant,
  timelines: ReadonlyMap<string, TimeZoneTimeline>,
) => {
  const originNs = origin.epochNanoseconds;
  const utcCache = new Map<number, string>();
  const utcAt = (offset: number): string => {
    const cached = utcCache.get(offset);
    if (cached !== undefined) return cached;
    const formatted = formatUtcIso(originNs + BigInt(offset));
    utcCache.set(offset, formatted);
    return formatted;
  };
  const interval = ({ start, end }: EngineInterval) => ({
    start: utcAt(start),
    end: utcAt(end),
  });

  return (choice: EngineChoice): MeetingCandidate => {
    const startNs = originNs + BigInt(choice.meeting.start);
    const endNs = originNs + BigInt(choice.meeting.end);
    const length = choice.meeting.end - choice.meeting.start;
    const times = new Map<string, { localStart: string; localEnd: string }>();
    const localTimes = (timeZone: string) => {
      const existing = times.get(timeZone);
      if (existing !== undefined) return existing;
      const timeline = timelines.get(timeZone);
      const local = {
        localStart: formatZonedIso(startNs, timeZone, timeline),
        localEnd: formatZonedIso(endNs, timeZone, timeline),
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
    const requiredConflicts =
      choice.conflicts.length === 0
        ? []
        : (() => {
            const conflictSet = new Set(choice.conflicts);
            return audience.participants
              .filter((_, index) => conflictSet.has(index))
              .map(({ id }) => id);
          })();
    return {
      ...interval(choice.meeting),
      score: choice.score / 10,
      availableWeight: choice.availableWeight,
      totalWeight: choice.totalWeight,
      availableCount: choice.availableCount,
      attendance: choice.availableCount,
      requiredConflicts,
      participants: explained,
    };
  };
};
