import { Effect, Schema } from "effect";
import { AttendanceRuleSchema } from "../domain/participant.js";
import { ENGINE_WASM_BASE64 } from "./engine/wasm.generated.js";

/** Room for one explanation with a few free portions. A bigger answer costs a second call. */
const EXPLANATION_BYTES = 512;

/** Nanoseconds since the search window opened. A window is short enough to keep them exact. */
const IntervalSchema = Schema.Struct({ start: Schema.Int, end: Schema.Int });
export type EngineInterval = Schema.Schema.Type<typeof IntervalSchema>;

const EngineSearchSchema = Schema.Struct({
  window: Schema.Int,
  now: Schema.Int,
  step: Schema.Int,
  duration: Schema.Int,
  buffer: Schema.Int,
  minAttendance: Schema.Int,
  maxResults: Schema.Int,
  calendars: Schema.Array(Schema.Array(IntervalSchema)),
  participants: Schema.Array(
    Schema.Struct({
      required: Schema.Boolean,
      weight: Schema.Int,
      rule: AttendanceRuleSchema,
      unknown: Schema.Boolean,
      days: Schema.Array(
        Schema.Struct({
          start: Schema.Int,
          shift: Schema.NullOr(IntervalSchema),
          pause: Schema.NullOr(IntervalSchema),
        }),
      ),
      calendars: Schema.Array(Schema.Int),
    }),
  ),
});
export type EngineSearch = Schema.Schema.Type<typeof EngineSearchSchema>;
export type EngineParticipant = EngineSearch["participants"][number];

const EngineChoiceSchema = Schema.Struct({
  meeting: IntervalSchema,
  score: Schema.Int,
  availableWeight: Schema.Int,
  totalWeight: Schema.Int,
  availableCount: Schema.Int,
  conflicts: Schema.Array(Schema.Int),
  participants: Schema.Array(
    Schema.Struct({
      observation: Schema.Struct({
        state: Schema.Literals(["free", "busy", "outside_hours", "unknown"]),
        reason: Schema.NullOr(Schema.Literals(["day_off", "pause", "hours"])),
        attendance: Schema.NullOr(IntervalSchema),
        available: Schema.Int,
        longest: Schema.Int,
      }),
      portions: Schema.Array(IntervalSchema),
    }),
  ),
});
export type EngineChoice = Schema.Schema.Type<typeof EngineChoiceSchema>;
export type EngineExplanation = EngineChoice["participants"][number];

const EngineAnswerSchema = Schema.Union([
  Schema.Struct({
    found: Schema.Struct({
      findings: Schema.Struct({
        evaluatedCount: Schema.Int,
        validCount: Schema.Int,
        candidates: Schema.Array(EngineChoiceSchema),
        blocked: Schema.Array(EngineChoiceSchema),
      }),
    }),
  }),
  Schema.Struct({
    malformed: Schema.Struct({ offset: Schema.Int, expected: Schema.String }),
  }),
]);
const encodeSearch = Schema.encodeEffect(Schema.fromJsonString(EngineSearchSchema));
const decodeAnswer = Schema.decodeUnknownEffect(Schema.fromJsonString(EngineAnswerSchema));

let compiled: Promise<WebAssembly.Module> | undefined;
const compile = (): Promise<WebAssembly.Module> =>
  (compiled ??= WebAssembly.compile(
    Uint8Array.from(atob(ENGINE_WASM_BASE64), (character) => character.charCodeAt(0)),
  ));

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
  const request = yield* encodeSearch(search);
  const module = yield* Effect.promise(compile);
  const expectedBytes = EXPLANATION_BYTES * search.maxResults * (search.participants.length + 1);
  const answer = yield* Effect.sync(() =>
    call(new WebAssembly.Instance(module), new TextEncoder().encode(request), expectedBytes),
  );
  const decoded = yield* decodeAnswer(new TextDecoder().decode(answer));
  if ("found" in decoded) return decoded.found.findings;
  const { offset, expected } = decoded.malformed;
  return yield* Effect.die(new Error(`engine expected ${expected} at byte ${offset}`));
}, Effect.orDie);
