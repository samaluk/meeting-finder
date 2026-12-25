import { Effect } from "effect";
import type { AttendanceRule } from "../domain/participant.js";
import { ENGINE_WASM_BASE64 } from "./engine/wasm.generated.js";

/** Room for one explanation with a few free portions. A bigger answer costs a second call. */
const EXPLANATION_BYTES = 512;

/** Nanoseconds since the search window opened. A window is short enough to keep them exact. */
export interface EngineInterval {
  readonly start: number;
  readonly end: number;
}

export interface EngineParticipant {
  readonly required: boolean;
  readonly weight: number;
  readonly rule: AttendanceRule;
  readonly unknown: boolean;
  readonly days: ReadonlyArray<{
    readonly start: number;
    readonly shift: EngineInterval | null;
    readonly pause: EngineInterval | null;
  }>;
  readonly calendars: ReadonlyArray<number>;
}

export interface EngineSearch {
  readonly window: number;
  readonly now: number;
  readonly step: number;
  readonly duration: number;
  readonly buffer: number;
  readonly minAttendance: number;
  readonly maxResults: number;
  readonly calendars: ReadonlyArray<ReadonlyArray<EngineInterval>>;
  readonly participants: ReadonlyArray<EngineParticipant>;
}

export interface EngineExplanation {
  readonly observation: {
    readonly state: "free" | "busy" | "outside_hours" | "unknown";
    readonly reason: "day_off" | "pause" | "hours" | null;
    readonly attendance: EngineInterval | null;
    readonly available: number;
    readonly longest: number;
  };
  readonly portions: ReadonlyArray<EngineInterval>;
}

export interface EngineChoice {
  readonly meeting: EngineInterval;
  readonly score: number;
  readonly availableWeight: number;
  readonly totalWeight: number;
  readonly availableCount: number;
  readonly conflicts: ReadonlyArray<number>;
  readonly participants: ReadonlyArray<EngineExplanation>;
}

export interface EngineFindings {
  readonly evaluatedCount: number;
  readonly validCount: number;
  readonly candidates: ReadonlyArray<EngineChoice>;
  readonly blocked: ReadonlyArray<EngineChoice>;
}

type EngineAnswer =
  | { readonly found: { readonly findings: EngineFindings } }
  | { readonly malformed: { readonly offset: number; readonly expected: string } };

const isEngineAnswer = (value: unknown): value is EngineAnswer => {
  if (typeof value !== "object" || value === null) return false;
  if ("found" in value && typeof value.found === "object" && value.found !== null) {
    return "findings" in value.found;
  }
  if ("malformed" in value && typeof value.malformed === "object" && value.malformed !== null) {
    return "offset" in value.malformed && "expected" in value.malformed;
  }
  return false;
};

let compiled: Promise<WebAssembly.Module> | undefined;
const compile = (): Promise<WebAssembly.Module> =>
  (compiled ??= WebAssembly.compile(
    Uint8Array.from(atob(ENGINE_WASM_BASE64), (character) => character.charCodeAt(0)),
  ));

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const call = (
  instance: WebAssembly.Instance,
  request: Uint8Array,
  expectedBytes: number,
): Uint8Array => {
  const { memory, ...functions } = instance.exports;
  if (!(memory instanceof WebAssembly.Memory)) throw new Error("engine exports no memory");
  const invoke = (name: string, ...args: ReadonlyArray<number>): number => {
    const target = functions[name];
    if (typeof target !== "function") throw new Error(`engine does not export ${name}`);
    return Number(Reflect.apply(target, undefined, args)) >>> 0;
  };
  const allocate = (bytes: number): number => {
    const pointer = invoke("blood_alloc", bytes, 16);
    if (pointer === 0) throw new Error(`engine could not allocate ${bytes} bytes`);
    return pointer;
  };
  invoke("__wasm_call_ctors");
  const input = allocate(request.length);
  new Uint8Array(memory.buffer).set(request, input);
  const answer = (capacity: number): Uint8Array => {
    const output = allocate(capacity);
    const length = invoke("meeting_search", input, request.length, output, capacity);
    return length <= capacity
      ? new Uint8Array(memory.buffer).slice(output, output + length)
      : answer(length);
  };
  return answer(expectedBytes);
};

/** Each search gets a fresh instance, so no search can see or break another one. */
export const runEngine = Effect.fn("meeting-finder.search.engine")(function* (
  search: EngineSearch,
) {
  const request = JSON.stringify(search);
  const module = yield* Effect.promise(compile);
  const expectedBytes = EXPLANATION_BYTES * search.maxResults * (search.participants.length + 1);
  const answer = yield* Effect.sync(() =>
    call(new WebAssembly.Instance(module), textEncoder.encode(request), expectedBytes),
  );
  const decoded: unknown = JSON.parse(textDecoder.decode(answer));
  if (!isEngineAnswer(decoded)) {
    return yield* Effect.die(new Error("engine returned an unexpected response shape"));
  }
  if ("found" in decoded) return decoded.found.findings;
  const { offset, expected } = decoded.malformed;
  return yield* Effect.die(new Error(`engine expected ${expected} at byte ${offset}`));
}, Effect.orDie);
