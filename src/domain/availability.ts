import { Temporal } from "@js-temporal/polyfill";

export type InstantPoint = {
  readonly epochNanoseconds: bigint;
  toString(): string;
};

/** Calendar evidence uses elapsed instants, independently of local working rules. */
export type InstantInterval = {
  readonly start: InstantPoint;
  readonly end: InstantPoint;
};

const NANOS_PER_MILLISECOND = 1_000_000n;
const NANOS_PER_SECOND = 1_000_000_000n;
const MAX_FAST_EPOCH_NANOS = 253_402_300_800_000_000_000n;

const digit = (value: string, index: number): number => {
  const code = value.charCodeAt(index) - 48;
  return code >= 0 && code <= 9 ? code : -1;
};

const twoDigits = (value: string, index: number): number => {
  const a = digit(value, index);
  const b = digit(value, index + 1);
  return a < 0 || b < 0 ? -1 : a * 10 + b;
};

const fourDigits = (value: string, index: number): number => {
  const hi = twoDigits(value, index);
  const lo = twoDigits(value, index + 2);
  return hi < 0 || lo < 0 ? -1 : hi * 100 + lo;
};

const daysInMonth = (year: number, month: number): number => {
  if (month === 2) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
};

const formatEpochNanoseconds = (epochNanoseconds: bigint): string => {
  if (epochNanoseconds < 0n || epochNanoseconds >= MAX_FAST_EPOCH_NANOS) {
    return Temporal.Instant.fromEpochNanoseconds(epochNanoseconds).toString();
  }
  const seconds = epochNanoseconds / NANOS_PER_SECOND;
  const subSecond = Number(epochNanoseconds % NANOS_PER_SECOND);
  const base = new Date(Number(seconds) * 1000).toISOString().slice(0, 19);
  if (subSecond === 0) return `${base}Z`;
  const fraction = String(subSecond).padStart(9, "0").replace(/0+$/, "");
  return `${base}.${fraction}Z`;
};

class InstantValue implements InstantPoint {
  readonly epochNanoseconds: bigint;
  constructor(epochNanoseconds: bigint) {
    this.epochNanoseconds = epochNanoseconds;
  }
  toString(): string {
    return formatEpochNanoseconds(this.epochNanoseconds);
  }
}

const parseFastInstant = (value: string): InstantPoint | undefined => {
  const len = value.length;
  if (len < 17) return undefined;
  if (value.charCodeAt(4) !== 45 || value.charCodeAt(7) !== 45) return undefined;
  const sep = value.charCodeAt(10);
  if (sep !== 84 && sep !== 116 && sep !== 32) return undefined;
  if (value.charCodeAt(13) !== 58) return undefined;

  const year = fourDigits(value, 0);
  const month = twoDigits(value, 5);
  const day = twoDigits(value, 8);
  const hour = twoDigits(value, 11);
  const minute = twoDigits(value, 14);
  if (
    year < 1970 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return undefined;
  }

  let pos = 16;
  let second = 0;
  let nanos = 0;
  if (pos < len && value.charCodeAt(pos) === 58) {
    if (pos + 2 >= len) return undefined;
    second = twoDigits(value, pos + 1);
    if (second < 0 || second > 59) return undefined;
    pos += 3;
    if (pos < len && value.charCodeAt(pos) === 46) {
      pos += 1;
      let scale = 100_000_000;
      let count = 0;
      while (pos < len && count < 9) {
        const d = digit(value, pos);
        if (d < 0) break;
        nanos += d * scale;
        scale /= 10;
        count += 1;
        pos += 1;
      }
      if (count === 0) return undefined;
    }
  }

  let offsetMinutes = 0;
  if (pos === len - 1) {
    const z = value.charCodeAt(pos);
    if (z !== 90 && z !== 122) return undefined;
  } else {
    const sign = value.charCodeAt(pos);
    if (sign !== 43 && sign !== 45) return undefined;
    const offHour = twoDigits(value, pos + 1);
    let minPos = pos + 3;
    if (minPos < len && value.charCodeAt(minPos) === 58) minPos += 1;
    if (minPos + 2 !== len) return undefined;
    const offMinute = twoDigits(value, minPos);
    if (offHour < 0 || offHour > 23 || offMinute < 0 || offMinute > 59) return undefined;
    const magnitude = offHour * 60 + offMinute;
    offsetMinutes = sign === 43 ? magnitude : -magnitude;
  }

  const epochMs = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * 60_000;
  return new InstantValue(BigInt(epochMs) * NANOS_PER_MILLISECOND + BigInt(nanos));
};

const instant = (value: unknown): InstantPoint | undefined => {
  if (typeof value !== "string") return undefined;
  const fast = parseFastInstant(value);
  if (fast !== undefined) return fast;
  try {
    const parsed = Temporal.Instant.from(value);
    return new InstantValue(parsed.epochNanoseconds);
  } catch {
    return undefined;
  }
};

/** Retain known blocks, but any missing or malformed evidence makes a calendar unknown. */
export const readBusyIntervals = (
  raw: unknown,
): { readonly intervals: ReadonlyArray<InstantInterval>; readonly invalidCount: number } => {
  if (!Array.isArray(raw)) return { intervals: [], invalidCount: 1 };
  const intervals: InstantInterval[] = [];
  let invalidCount = 0;
  for (const entry of raw) {
    const object = typeof entry === "object" && entry !== null && !Array.isArray(entry);
    const start = object ? instant(entry.start) : undefined;
    const end = object ? instant(entry.end) : undefined;
    if (start !== undefined && end !== undefined && end.epochNanoseconds > start.epochNanoseconds)
      intervals.push({ start, end });
    else invalidCount++;
  }
  return { intervals, invalidCount };
};

type Coverage = { readonly timeMin: unknown; readonly timeMax: unknown };
export type CoverageIssue = "invalid-instants" | "empty" | "short";

/** Every response must cover the complete positive requested interval. */
export const readCoverage = (
  coverage: Coverage,
  requested: Coverage,
):
  | { readonly valid: true; readonly interval: InstantInterval }
  | { readonly valid: false; readonly issue: CoverageIssue } => {
  const start = instant(coverage.timeMin);
  const end = instant(coverage.timeMax);
  const requestedStart = instant(requested.timeMin);
  const requestedEnd = instant(requested.timeMax);
  if (!start || !end || !requestedStart || !requestedEnd)
    return { valid: false, issue: "invalid-instants" };
  if (
    end.epochNanoseconds <= start.epochNanoseconds ||
    requestedEnd.epochNanoseconds <= requestedStart.epochNanoseconds
  )
    return { valid: false, issue: "empty" };
  if (
    start.epochNanoseconds > requestedStart.epochNanoseconds ||
    end.epochNanoseconds < requestedEnd.epochNanoseconds
  )
    return { valid: false, issue: "short" };
  return { valid: true, interval: { start, end } };
};
