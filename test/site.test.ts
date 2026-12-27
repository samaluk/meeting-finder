import { describe, expect, it } from "vite-plus/test";
import { Schema } from "effect";
import { SearchResultSchema } from "../src/domain/search.js";
import { render } from "../site/simulation.js";

const scenario = async (value: string) =>
  Schema.decodeUnknownSync(SearchResultSchema)((await render({ kind: "preset", value })).result);

describe("public simulated demo through Blood WebAssembly", () => {
  it("labels everyone-required alternatives as blocked", async () => {
    const result = await scenario("required");
    expect(result.candidates).toEqual([]);
    expect(result.blockedAlternatives.length).toBeGreaterThan(0);
    expect(
      result.blockedAlternatives.every((candidate) => candidate.requiredConflicts.length > 0),
    ).toBe(true);
  });
  it("offers valid times with optional absences and honest coverage", async () => {
    const result = await scenario("optional");
    expect(result.candidates[0]).toMatchObject({
      start: "2030-01-07T13:00:00Z",
      availableWeight: 6,
      totalWeight: 14,
      requiredConflicts: [],
    });
    expect(result.candidates[0]?.score).toBe(42.9);
  });
  it("counts anchored commitments but rejects fragmented and unknown availability", async () => {
    const result = await scenario("partial");
    const candidate = result.candidates[0];
    expect(candidate).toMatchObject({
      start: "2030-01-07T13:00:00Z",
      availableWeight: 12,
      totalWeight: 14,
    });
    expect(
      candidate?.participants.find((p) => p.participantId === "casey@example.test")?.ruleSatisfied,
    ).toBe(true);
    expect(
      candidate?.participants.find((p) => p.participantId === "devon@example.test")?.ruleSatisfied,
    ).toBe(true);
    expect(
      candidate?.participants.find((p) => p.participantId === "ellis@example.test"),
    ).toMatchObject({ ruleSatisfied: false, longestAvailableMinutes: 15 });
    expect(
      candidate?.participants.find((p) => p.participantId === "finley@example.test"),
    ).toMatchObject({ state: "unknown", ruleSatisfied: false });
  });
});

describe("static demo interactions", () => {
  it("preserves the selected blocked alternative until a policy changes", async () => {
    const initial = await render({ kind: "preset", value: "required" });
    const second = await render({ kind: "candidate", index: 1 }, initial.model);
    expect(second.candidates).toContain("data-candidate='1' aria-pressed='true'");
    expect(second.candidates).toContain("This is not a valid proposal");
    const edited = await render({ kind: "weight", index: 0, value: "7" }, second.model);
    expect(edited.model.preset).toBe("");
    expect(edited.candidates).toContain("data-candidate='0' aria-pressed='true'");
    const rejected = await render({ kind: "weight", index: 0, value: "11" }, edited.model);
    expect(rejected.model).toEqual(edited.model);
    expect(
      Schema.decodeUnknownSync(SearchResultSchema)(rejected.result).audience.participants[0]
        ?.weight,
    ).toBe(7);
  });

  it("keeps the controls usable when all participants are optional", async () => {
    const initial = await render({ kind: "preset", value: "optional" });
    const first = await render({ kind: "required", index: 0, value: "false" }, initial.model);
    const none = await render({ kind: "required", index: 1, value: "false" }, first.model);
    expect(none.result).toBeNull();
    expect(none.candidates).toBe("");
    expect(none.summary).toContain("at least one required person");
    const restored = await render({ kind: "required", index: 0, value: "true" }, none.model);
    expect(restored.summary).toContain("weighted coverage");
    const partial = await render({ kind: "rule", index: 2, value: "start" }, restored.model);
    expect(
      Schema.decodeUnknownSync(SearchResultSchema)(partial.result).audience.participants[2]
        ?.attendanceRule,
    ).toEqual({ type: "start", minutes: 15 });
    expect(partial.rows).toContain("Calendar unknown, never counted");
  });
});
