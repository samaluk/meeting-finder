# ADR 0007: Search and rank in one Blood engine

Status: accepted

## Context

Search walked the grid in TypeScript and built a full explanation, with Temporal arithmetic, for every slot and participant, then discarded all but a few. The rules were spread over interval, attendance, and candidate modules that mixed time zone work with scheduling arithmetic. Cost grew with slots times participants, and the arithmetic could only be tested through the facade.

## Decision

`src/search/engine/rules/` holds one [Blood](https://github.com/anomalyco/blood) package that owns the grid, buffers, attendance rules, scoring, ranking, overlap selection, and blocked alternatives. It is a pure function from a `Search` to `Findings`. It weighs every slot, then explains only the meetings it returns.

TypeScript keeps everything the engine must not know. `search/schedule.ts` resolves each participant's local days, hours, and breaks with Temporal and hands over nanoseconds since the window opened. Each distinct calendar crosses the boundary once. Participants refer to their blocking calendars by index. The offsets stay exact as JSON numbers because a window lasts at most 31 days. `search/explanations.ts` turns the answer back into instants, local times, and minutes. `search/engine.ts` owns the WebAssembly call. The public search contract does not change.

The engine compiles to a WebAssembly module committed as `src/search/engine/wasm.generated.ts`, so installs, the CLI, the local server, and the Vercel build need no Blood toolchain. `scripts/engine.sh check` tests the rules, rebuilds the module, and fails unless it matches the committed bytes. It runs in `hk check --all` and therefore in CI. `src/search/engine/toolchain/` pins Blood and the WASI SDK by checksum.

Each search runs in a fresh instance. A malformed request or a trap is a defect in this repository, not a `FinderError` a caller could act on.

## Consequences

Generated schedules compare the engine with a second implementation, written from the specification, that inspects one tick at a time and never sorts. Failures shrink and print a replay token.

Three details affect compatibility.

- A score exactly halfway between two tenths rounds up. The previous `toFixed` call rounded the nearest binary fraction, so 0.15 could print as 0.1. The two methods can differ only when total weight is divisible by 2000.
- The grid advances in elapsed minutes from the start of the window, as it did before. After a clock change, slots keep their spacing in real time rather than their local minute. This only shows when the step does not divide the clock change.
- A local day is assumed to end when the next one starts. Zones that once set clocks back just after midnight, such as `America/St_Johns` until 2011, break that assumption. Past meetings are never offered, so a live search cannot reach those dates.

Request encoding, the WebAssembly call, and answer decoding run synchronously. In a 31-day search with a five-minute step, 100 participants and 150 busy blocks each, the event loop stalled for about 300 ms. More blocks or an unusually fragmented answer can extend that delay. Time zone conversion and presentation yield to cancellation between participants and between meetings. The public page needs `'wasm-unsafe-eval'` in its script policy, which permits WebAssembly compilation but not JavaScript `eval`.
