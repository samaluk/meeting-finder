import { Command } from "@effect/ui";
import { HtmlLocator, HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { it as effectIt } from "@effect/vitest";
import { Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";
import type {
  MeetingCandidate,
  ResolvedSearchAudience,
  ResolvedParticipant,
} from "../src/contracts.js";
import { Message, LoadMeetingData, initial, isLoading, update, type Model } from "../web/app.js";
import { MeetingFinder } from "../web/component.js";

const commandArgs = (transition: ReturnType<typeof update>, name = LoadMeetingData.name) => {
  const command = transition.commands?.find((command) => command.name === name);
  return command && "args" in command ? (command.args as Record<string, unknown>) : undefined;
};

const person = (id: string, required = true): ResolvedParticipant => ({
  id,
  required,
  weight: 1,
  attendanceRule: { type: "full" },
  timeZone: "UTC",
  workingHours: { start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5] },
  calendarIds: [id],
  memberships: ["source/example"],
});
const candidate: MeetingCandidate = {
  start: "2030-01-07T09:00:00Z",
  end: "2030-01-07T10:00:00Z",
  score: 100,
  availableWeight: 1,
  totalWeight: 1,
  availableCount: 1,
  attendance: 1,
  requiredConflicts: [],
  participants: [
    {
      participantId: "p1@example.test",
      state: "free",
      localStart: "09:00",
      localEnd: "10:00",
      attendanceRule: { type: "full" },
      ruleSatisfied: true,
      availableIntervals: [{ start: "2030-01-07T09:00:00Z", end: "2030-01-07T10:00:00Z" }],
      availableMinutes: 60,
      longestAvailableMinutes: 60,
      longestAvailablePercentage: 100,
    },
  ],
};
const audience: ResolvedSearchAudience = {
  request: {
    startDate: "2030-01-07",
    endDate: "2030-01-08",
    timeZone: "UTC",
    durationMinutes: 60,
    stepMinutes: 15,
    bufferMinutes: 0,
    minAttendance: 1,
    maxResults: 12,
  },
  participants: [],
  sources: [],
  total: 0,
  requiredCount: 0,
  optionalCount: 0,
  overrides: [],
};

describe("web audience and results views", () => {
  effectIt.effect("controls source and attendance selections through native form events", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(MeetingFinder, {});
      const sourceType = HtmlLocator.role("combobox", { name: "Source type" });
      const attendance = HtmlLocator.role("combobox", { name: "Attendance for p1@example.test" });
      const required = HtmlLocator.role("checkbox", { name: "p1@example.test is required" });
      scene
        .given({ ...initial, request: { _tag: "Idle" }, people: [person("p1@example.test")] })
        .change(sourceType, "google_group")
        .expect(sourceType)
        .toHaveValue("google_group")
        .expect(HtmlLocator.label("Source reference"))
        .toHaveAttribute("placeholder", "Space or group")
        .change(attendance, "percentage")
        .expect(attendance)
        .toHaveValue("percentage")
        .type(HtmlLocator.label("Percent for p1@example.test"), "75")
        .expect(HtmlLocator.label("Percent for p1@example.test"))
        .toHaveValue("75")
        .click(required)
        .expect(required)
        .toBeChecked(false);
    }),
  );

  effectIt.effect("filters by accent-insensitive name and applies bulk changes to everyone", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(MeetingFinder, {});
      scene
        .given({
          ...initial,
          request: { _tag: "Idle" },
          people: [person("hidden@example.test"), { ...person("jose@example.test"), name: "José" }],
        })
        .type(HtmlLocator.label("Filter people"), "JOSE")
        .expect(Locator.text("Person · 1 of 2"))
        .toExist()
        .expect(HtmlLocator.label("hidden@example.test is required"))
        .toBeAbsent()
        .expect(HtmlLocator.label("José is required"))
        .toBeChecked()
        .expect(Locator.className("working-rules"))
        .toHaveAttribute("open", false)
        .click(HtmlLocator.role("button", { name: "All optional" }))
        .expect(Locator.text("2 people · 0 required · 2 optional"))
        .toExist()
        .click(HtmlLocator.role("button", { name: "Remove José" }))
        .expect(Locator.text("No one matches this filter"))
        .toExist()
        .type(HtmlLocator.label("Filter people"), "HIDDEN@")
        .expect(HtmlLocator.label("hidden@example.test is required"))
        .toBeChecked(false);
    }),
  );

  effectIt.effect(
    "distinguishes an unsearched audience, an empty search, and a valid proposal",
    () =>
      Effect.gen(function* () {
        const model = { ...initial, people: [person("p1@example.test")] };
        const result = {
          audience,
          timeZone: "UTC",
          searchedAt: "2030-01-07T00:00:00Z",
          candidates: [],
          blockedAlternatives: [],
          evaluatedCount: 1,
          validCount: 0,
          calendarsWithErrors: [],
        };
        const scene = yield* HtmlScene.make(MeetingFinder, {});
        scene
          .given(model)
          .expect(Locator.text("Resolve an audience, then search to see ranked times"))
          .toExist()
          .given({ ...model, searchResult: result })
          .expect(Locator.text("No interval in this window meets the rules"))
          .toExist()
          .given({ ...model, searchResult: { ...result, candidates: [candidate], validCount: 1 } })
          .expect(Locator.inside(Locator.className("option"), Locator.tag("button")))
          .toHaveText("Copy proposal")
          .expect(Locator.text("No interval in this window meets the rules"))
          .toBeAbsent();
      }),
  );

  effectIt.effect("shows blocked alternatives collapsed and never offers to copy them", () =>
    Effect.gen(function* () {
      const required = { ...person("p1@example.test"), name: "Organizer" };
      const optional = person("p2@example.test", false);
      const blocked: MeetingCandidate = {
        ...candidate,
        score: 50,
        totalWeight: 2,
        requiredConflicts: [required.id],
        participants: candidate.participants.flatMap((observation) => [
          { ...observation, participantId: optional.id },
          {
            ...observation,
            state: "busy",
            ruleSatisfied: false,
            availableIntervals: [],
            availableMinutes: 0,
            longestAvailableMinutes: 0,
            longestAvailablePercentage: 0,
          },
        ]),
      };
      const scene = yield* HtmlScene.make(MeetingFinder, {});
      scene
        .given({
          ...initial,
          people: [required, optional],
          searchResult: {
            audience,
            timeZone: "UTC",
            searchedAt: "2030-01-07T00:00:00Z",
            candidates: [],
            blockedAlternatives: Array.from({ length: 6 }, () => blocked),
            evaluatedCount: 6,
            validCount: 0,
            calendarsWithErrors: [],
          },
        })
        .expect(HtmlLocator.role("heading", { name: "Blocked alternatives" }))
        .toExist()
        .expect(Locator.text("Blocked by Organizer"))
        .toHaveCount(5)
        .expect(Locator.className("option"))
        .toHaveCount(5)
        .expect(Locator.and(Locator.className("option"), Locator.attr("open")))
        .toBeAbsent()
        .expect(Locator.inside(Locator.className("option"), Locator.tag("button")))
        .toBeAbsent()
        .expect(Locator.text("No interval in this window meets the rules"))
        .toBeAbsent();
    }),
  );
});

describe("web update contract", () => {
  it("interrupts the current config, resolve, or search when an edit invalidates it", () => {
    const result = update(initial, Message.ChangedRule({ field: "duration", value: "90" }));
    expect(result.commands).toEqual([Command.interrupt(LoadMeetingData)]);
  });

  it("ignores stale resolve success and search errors after a rule edit", () => {
    const resolving = update(
      { ...initial, people: [person("old@example.test")] },
      Message.ClickedResolve(),
    );
    const edited = update(resolving.model, Message.ChangedRule({ field: "duration", value: "90" }));
    const staleResolve = update(
      edited.model,
      Message.Resolved({
        people: [person("stale@example.test")],
        revision: resolving.model.revision,
        operation: resolving.model.operation,
      }),
    );
    expect(staleResolve.model.people[0]?.id).toBe("old@example.test");

    const searching = update(edited.model, Message.ClickedSearch());
    const changed = update(searching.model, Message.ChangedRule({ field: "buffer", value: "20" }));
    const staleError = update(
      changed.model,
      Message.Failed({
        error: "stale",
        revision: searching.model.revision,
        operation: searching.model.operation,
      }),
    );
    expect(staleError.model.error).toBeNull();
  });

  it("clears candidates on edits and cannot copy an invalidated proposal", () => {
    const model = {
      ...initial,
      people: [person("p1@example.test")],
      searchResult: {
        audience,
        timeZone: "UTC",
        searchedAt: "2030-01-07T00:00:00Z",
        candidates: [candidate],
        blockedAlternatives: [],
        evaluatedCount: 1,
        validCount: 1,
        calendarsWithErrors: [],
      },
    };
    const edited = update(model, Message.ChangedRule({ field: "step", value: "30" }));
    expect(edited.model.searchResult).toBeNull();
    expect(edited.model.searchResult).toBeNull();
    const copy = update(edited.model, Message.ClickedCopy({ index: 0 }));
    expect(copy.commands ?? []).toHaveLength(0);
  });

  it("applies bulk required changes to the complete audience despite filtering", () => {
    const model = {
      ...initial,
      people: [person("one@example.test"), person("two@example.test", false)],
    };
    const filtered = update(model, Message.ChangedFilter({ value: "one" }));
    const allOptional = update(filtered.model, Message.SetRequired({ required: false }));
    expect(allOptional.model.people.every((participant) => !participant.required)).toBe(true);
  });

  it("adds one person source per pasted address and clears them together", () => {
    const pasted = update(
      {
        ...initial,
        sourceType: "person",
        sourceDraft: "a@example.test, b@example.test\nb@example.test",
      },
      Message.AddedSource(),
    );
    expect(pasted.model.sources.map((source) => source.ref)).toEqual([
      "a@example.test",
      "b@example.test",
    ]);
    const group = update(
      { ...pasted.model, sourceType: "google_group", sourceDraft: "team@example.test" },
      Message.AddedSource(),
    );
    expect(group.model.sources).toHaveLength(3);
    expect(update(group.model, Message.ClearedSources()).model.sources).toEqual([]);
  });
  it("searches a prepared snapshot without sending sources", () => {
    const model = {
      ...initial,
      sources: [{ type: "person" as const, ref: "stale@example.test" }],
      people: [person("p1@example.test")],
    };
    const removed = update(model, Message.RemovedSource({ index: 0 }));
    const search = update(removed.model, Message.ClickedSearch());
    const body = commandArgs(search)?.body as Record<string, unknown>;
    expect(body.sources).toBeUndefined();
    const { memberships: _memberships, ...expected } = person("p1@example.test");
    expect(body.participants).toEqual([expected]);
  });

  it("imports a participant snapshot without changing meeting rules", () => {
    const model = {
      ...initial,
      startDate: "2030-01-01",
      endDate: "2030-01-03",
      step: 30,
      maxResults: 5,
      snapshotDraft: JSON.stringify({ participants: [person("imported@example.test")] }),
    };
    const imported = update(model, Message.ClickedImport());
    expect(imported.model.people).toHaveLength(0);
    expect(commandArgs(imported)?.body).toMatchObject({
      participants: [expect.objectContaining({ id: "imported@example.test" })],
    });
    expect(imported.model.startDate).toBe("2030-01-01");
    expect(imported.model.step).toBe(30);
    expect(imported.model.maxResults).toBe(5);
  });

  it("preserves nested schema paths when a snapshot has an invalid attendance rule", () => {
    const result = update(
      {
        ...initial,
        snapshotDraft: JSON.stringify({
          participants: [
            { id: "p1@example.test", attendanceRule: { type: "percentage", percent: 0 } },
          ],
        }),
      },
      Message.ClickedImport(),
    );
    expect(result.model.error).toContain("participants.0.attendanceRule.percent");
  });

  it("exports only the participant snapshot fields", () => {
    const model = {
      ...initial,
      sources: [{ type: "person" as const, ref: "source@example.test" }],
      overrides: [{ id: "p1@example.test", required: false }],
      people: [person("p1@example.test")],
    };
    const result = update(model, Message.ClickedDownload());
    const text = commandArgs(result, "ExportSnapshot")?.text as string;
    const snapshot = JSON.parse(text) as {
      sources?: unknown;
      overrides?: unknown;
      participants: Array<Record<string, unknown>>;
    };
    expect(snapshot.sources).toBeUndefined();
    expect(snapshot.overrides).toBeUndefined();
    expect(snapshot.participants[0]?.memberships).toBeUndefined();
  });

  it("does not offer blocked alternatives as copy commands", () => {
    const model = {
      ...initial,
      searchResult: {
        audience,
        timeZone: "UTC",
        searchedAt: "2030-01-07T00:00:00Z",
        candidates: [],
        blockedAlternatives: [candidate],
        evaluatedCount: 1,
        validCount: 0,
        calendarsWithErrors: [],
      },
      people: [person("p1@example.test")],
    };
    const result = update(model, Message.ClickedCopy({ index: 0 }));
    expect(result.commands ?? []).toHaveLength(0);
  });

  it("hydrates prepared participants from config without starting a search", () => {
    const result = update(
      initial,
      Message.Configured({
        revision: 0,
        operation: 0,
        mode: "demo",
        config: {
          timeZone: "America/Santiago",
          participants: [{ id: "prepared@example.test", required: true, weight: 7 }],
        },
      }),
    );
    expect(result.model.mode).toBe("demo");
    expect(result.model.people).toHaveLength(0);
    expect(result.commands ?? []).toHaveLength(1);
    expect(commandArgs(result)?.body).toMatchObject({
      participants: [{ id: "prepared@example.test", required: true, weight: 7 }],
    });
  });

  it("copies conflicts and demo status for a valid proposal", () => {
    const result = update(
      {
        ...initial,
        mode: "demo",
        people: [person("p1@example.test")],
        searchResult: {
          audience,
          timeZone: "UTC",
          searchedAt: "2030-01-07T00:00:00Z",
          candidates: [candidate],
          blockedAlternatives: [],
          evaluatedCount: 1,
          validCount: 1,
          calendarsWithErrors: [],
        },
      },
      Message.ClickedCopy({ index: 0 }),
    );
    const text = commandArgs(result, "CopyProposal")?.text as string;
    expect(text).toContain("Conflicts: None");
    expect(text).toContain("Simulated: true");
  });

  it("retains search metadata, including evaluated and provider-error details", () => {
    const running = update(initial, Message.ClickedSearch());
    const result = update(
      running.model,
      Message.ReceivedSearch({
        result: {
          audience,
          timeZone: "UTC",
          searchedAt: "2030-01-07T12:00:00Z",
          candidates: [candidate],
          blockedAlternatives: [],
          evaluatedCount: 24,
          validCount: 7,
          calendarsWithErrors: [{ calendarId: "broken@example.test", detail: "timeout" }],
        },
        revision: running.model.revision,
        operation: running.model.operation,
      }),
    );
    expect(result.model.searchResult?.evaluatedCount).toBe(24);
    expect(result.model.searchResult?.validCount).toBe(7);
    expect(result.model.searchResult?.calendarsWithErrors[0]?.calendarId).toBe(
      "broken@example.test",
    );
  });

  it("imports its own downloaded snapshot with the same participants and meeting rules", () => {
    const prepared = {
      ...initial,
      startDate: "2030-01-07",
      endDate: "2030-01-08",
      duration: 90,
      buffer: 20,
      step: 30,
      maxResults: 5,
      people: [person("p1@example.test")],
    };
    const downloaded = update(prepared, Message.ClickedDownload());
    const text = commandArgs(downloaded, "ExportSnapshot")?.text as string;
    const imported = update({ ...initial, snapshotDraft: text }, Message.ClickedImport());
    expect(imported.model.error).toBeNull();
    expect(imported.model).toMatchObject({
      startDate: "2030-01-07",
      endDate: "2030-01-08",
      duration: 90,
      buffer: 20,
      step: 30,
      maxResults: 5,
    });
    expect(commandArgs(imported)?.body).toEqual(JSON.parse(text));
    expect(JSON.parse(text).participants[0].memberships).toBeUndefined();
  });

  it("rejects source-only imports and ignores errors from the initial revision after edits", () => {
    const imported = update(
      {
        ...initial,
        snapshotDraft: JSON.stringify({ sources: [{ type: "person", ref: "p1@example.test" }] }),
      },
      Message.ClickedImport(),
    );
    expect(imported.model.error).toContain("participant snapshot");
    expect(imported.commands ?? []).toHaveLength(0);
    const edited = update(initial, Message.ChangedRule({ field: "duration", value: "30" }));
    const stale = update(
      edited.model,
      Message.Failed({ error: "obsolete", revision: 0, operation: 1 }),
    );
    expect(stale.model.error).toBeNull();
  });

  it("keeps source defaults and aliases when resolving prepared configuration again", () => {
    const config = {
      sources: [{ type: "chat_space" as const, ref: "spaces/example" }],
      participantDefaults: { timeZone: "UTC" },
      groupAliases: { "groups/team": "team@example.test" },
    };
    const configured = update(
      initial,
      Message.Configured({ config, mode: "demo", revision: 0, operation: 0 }),
    );
    const again = update(configured.model, Message.ClickedResolve());
    expect(commandArgs(again)?.body).toMatchObject(config);
  });
});

describe("web request lifecycle", () => {
  const token = ({ revision, operation }: Model) => ({ revision, operation });
  const result = {
    audience,
    timeZone: "UTC",
    searchedAt: "2030-01-07T00:00:00Z",
    candidates: [candidate],
    blockedAlternatives: [],
    evaluatedCount: 1,
    validCount: 1,
    calendarsWithErrors: [],
  };
  const startSearch = (model: Model) => update(model, Message.ClickedSearch());

  it("settles only a response matching the active request kind and token, once", () => {
    const started = update(initial, Message.ClickedResolve());
    expect(commandArgs(started)).toMatchObject({ kind: "resolve", ...token(started.model) });
    const wrongSearch = update(
      started.model,
      Message.ReceivedSearch({
        ...token(started.model),
        result,
      }),
    );
    expect(wrongSearch.model).toBe(started.model);
    const completed = update(
      started.model,
      Message.Resolved({
        ...token(started.model),
        people: [person("current@example.test")],
      }),
    );
    expect(completed.model.people[0]?.id).toBe("current@example.test");
    const lateFailure = update(
      completed.model,
      Message.Failed({
        ...token(completed.model),
        error: "already completed",
      }),
    );
    expect(lateFailure.model).toBe(completed.model);
  });

  it("imports a snapshot while searching and rejects the replaced search's response", () => {
    const running = startSearch({ ...initial, searchResult: result });
    const draft = update(
      running.model,
      Message.ChangedSnapshot({
        value: JSON.stringify({
          participants: [{ id: "imported@example.test", required: false }],
          durationMinutes: 45,
        }),
      }),
    );
    const imported = update(draft.model, Message.ClickedImport());
    expect(imported.model.searchResult).toBeNull();
    expect(commandArgs(imported)).toMatchObject({ kind: "resolve" });
    const obsolete = update(
      imported.model,
      Message.ReceivedSearch({
        ...token(running.model),
        result,
      }),
    );
    expect(obsolete.model).toBe(imported.model);
    expect(commandArgs(imported)?.body).toMatchObject({
      participants: [{ id: "imported@example.test", required: false }],
      durationMinutes: 45,
    });
  });

  it("ignores startup configuration after an edit and after configuration has settled", () => {
    const config = Message.Configured({
      revision: 0,
      operation: 0,
      mode: "demo",
      config: { durationMinutes: 45 },
    });
    const edited = update(initial, Message.ChangedRule({ field: "duration", value: "90" }));
    expect(update(edited.model, config).model).toBe(edited.model);
    const configured = update(initial, config);
    expect(configured.model.duration).toBe(45);
    expect(isLoading(configured.model)).toBe(false);
    expect(update(configured.model, config).model).toBe(configured.model);
  });

  it("keeps a search running when copying a prior proposal fails", () => {
    const running = startSearch({ ...initial, searchResult: result });
    const copying = update(running.model, Message.ClickedCopy({ index: 0 }));
    expect(commandArgs(copying, "CopyProposal")).toBeDefined();
    const failed = update(
      copying.model,
      Message.CopyFailed({
        ...token(copying.model),
        error: "Clipboard unavailable",
      }),
    );
    expect(failed.model.error).toBe("Clipboard unavailable");
    expect(failed.model.request).toEqual(running.model.request);
    expect(isLoading(failed.model)).toBe(true);
    const completed = update(
      failed.model,
      Message.ReceivedSearch({
        ...token(running.model),
        result: { ...result, evaluatedCount: 12 },
      }),
    );
    expect(completed.model.searchResult?.evaluatedCount).toBe(12);
    expect(isLoading(completed.model)).toBe(false);
    expect(completed.model.error).toBeNull();
    const edited = update(running.model, Message.ChangedMode());
    expect(
      update(
        edited.model,
        Message.CopyFailed({
          ...token(running.model),
          error: "obsolete clipboard failure",
        }),
      ).model.error,
    ).toBeNull();
  });

  it("derives loading for config, search, completion and edits", () => {
    expect(isLoading(initial)).toBe(true);
    const clicked = update(initial, Message.ClickedSearch());
    expect(isLoading(clicked.model)).toBe(true);
    const failed = update(
      clicked.model,
      Message.Failed({
        ...token(clicked.model),
        error: "Search unavailable",
      }),
    );
    expect(isLoading(failed.model)).toBe(false);
    expect(failed.model.error).toBe("Search unavailable");
    const edited = update(clicked.model, Message.ChangedMode());
    expect(isLoading(edited.model)).toBe(false);
  });
});

describe("web attendance policies", () => {
  it("edits per-person rules, invalidates results, and preserves policies in search and download", () => {
    const model = {
      ...initial,
      people: [person("one@example.test"), person("two@example.test")],
      searchResult: {
        audience,
        timeZone: "UTC",
        searchedAt: "2030-01-07T00:00:00Z",
        candidates: [candidate],
        blockedAlternatives: [],
        evaluatedCount: 1,
        validCount: 1,
        calendarsWithErrors: [],
      },
    };
    const selected = update(
      model,
      Message.ChangedAttendance({ index: 0, field: "type", value: "percentage" }),
    );
    const edited = update(
      selected.model,
      Message.ChangedAttendance({ index: 0, field: "amount", value: "75" }),
    );
    expect(edited.model.people.map((p) => p.attendanceRule)).toEqual([
      { type: "percentage", percent: 75 },
      { type: "full" },
    ]);
    expect(edited.model.searchResult).toBeNull();
    expect(edited.model.revision).toBeGreaterThan(model.revision);
    const search = update(edited.model, Message.ClickedSearch());
    const body = commandArgs(search)?.body as {
      participants: ResolvedParticipant[];
    };
    expect(body.participants[0]?.attendanceRule).toEqual({ type: "percentage", percent: 75 });
    const download = update(edited.model, Message.ClickedDownload());
    const snapshot = JSON.parse(commandArgs(download, "ExportSnapshot")?.text as string);
    expect(snapshot.participants[0].attendanceRule).toEqual({ type: "percentage", percent: 75 });
    const imported = update(
      { ...initial, snapshotDraft: JSON.stringify(snapshot) },
      Message.ClickedImport(),
    );
    expect(imported.model.error).toBeNull();
    expect(commandArgs(imported)?.body).toMatchObject({
      participants: [{ attendanceRule: { type: "percentage", percent: 75 } }, {}],
    });
    const stale = update(
      edited.model,
      Message.Failed({
        error: "old response",
        revision: model.revision,
        operation: model.operation,
      }),
    );
    expect(stale.model.error).toBeNull();
  });

  it("copies a partial attendee's rule and actual free portion without describing full attendance", () => {
    const partial = {
      ...candidate,
      participants: [
        {
          ...candidate.participants[0]!,
          state: "busy" as const,
          attendanceRule: { type: "start" as const, minutes: 20 },
          availableIntervals: [{ start: "2030-01-07T09:00:00Z", end: "2030-01-07T09:20:00Z" }],
          longestAvailableMinutes: 20,
          longestAvailablePercentage: 100 / 3,
        },
      ],
    };
    const copied = update(
      {
        ...initial,
        timeZone: "UTC",
        searchResult: {
          audience,
          timeZone: "UTC",
          searchedAt: "2030-01-07T00:00:00Z",
          candidates: [partial],
          blockedAlternatives: [],
          evaluatedCount: 1,
          validCount: 1,
          calendarsWithErrors: [],
        },
      },
      Message.ClickedCopy({ index: 0 }),
    );
    const text = commandArgs(copied, "CopyProposal")?.text as string;
    expect(text).toContain("First 20 minutes: met");
    expect(text).toContain("9:20");
    expect(text).not.toContain("Free for whole meeting");
  });
});
