import { TestHost } from "@effect/ui/testing";
import { Effect, Schema } from "effect";
import { it } from "@effect/vitest";
import { expect, it as vitestIt } from "vite-plus/test";
import {
  LoadMeetingData,
  CopyProposal,
  Message,
  ModelSchema,
  formatHttpError,
  initial,
  update,
} from "../web/app.js";

import { MeetingFinder } from "../web/component.js";

it.effect("aborts config before its replacement reaches HTTP and aborts resolve on edit", () =>
  Effect.gen(function* () {
    const previousLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
    const previousFetch = globalThis.fetch;
    const requests: string[] = [];
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: { origin: "http://meeting-finder.test" },
    });
    // oxlint-disable-next-line landmines-testing/no-test-doubles -- TODO: replace the legacy fetch double with MSW.
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(input instanceof Request ? input.url : input).pathname;
      requests.push(`start ${path}`);
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => {
            requests.push(`abort ${path}`);
            reject(new DOMException("The request was aborted", "AbortError"));
          },
          { once: true },
        );
      });
    }) as typeof fetch;
    try {
      const root = yield* TestHost.mount(MeetingFinder, {});
      yield* TestHost.settle;
      expect(requests).toEqual(["start /api/v1/config"]);

      root.send(
        Message.ChangedSnapshot({
          value: JSON.stringify({
            startDate: "2030-01-07",
            endDate: "2030-01-07",
            participants: [{ id: "fixture@example.test" }],
          }),
        }),
      );
      root.send(Message.ClickedImport());
      yield* TestHost.settle;
      expect(requests).toEqual([
        "start /api/v1/config",
        "abort /api/v1/config",
        "start /api/v1/resolve",
      ]);
      expect(root.model()?.request).toEqual({ _tag: "Running", kind: "resolve" });

      root.send(Message.ChangedRule({ field: "duration", value: "90" }));
      yield* TestHost.settle;
      expect(requests).toEqual([
        "start /api/v1/config",
        "abort /api/v1/config",
        "start /api/v1/resolve",
        "abort /api/v1/resolve",
      ]);
      expect(root.model()).toMatchObject({ duration: 90, request: { _tag: "Idle" }, error: null });
    } finally {
      // oxlint-disable-next-line landmines-testing/no-test-doubles -- TODO: remove this restore with the legacy fetch double.
      globalThis.fetch = previousFetch;
      if (previousLocation) Object.defineProperty(globalThis, "location", previousLocation);
      else Reflect.deleteProperty(globalThis, "location");
    }
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("reports schema paths before sending an invalid resolve draft", () =>
  Effect.gen(function* () {
    const result = yield* LoadMeetingData.make({
      kind: "resolve",
      mode: "demo",
      body: {
        participants: [
          { id: "person@example.test", attendanceRule: { type: "percentage", percent: 0 } },
        ],
      },
      revision: 1,
      operation: 2,
    }).effect;
    expect(result._tag).toBe("Failed");
    expect(result).toMatchObject({
      revision: 1,
      operation: 2,
      error: expect.stringContaining("participants[0].attendanceRule.percent"),
    });
  }),
);

vitestIt("shows structured server issue paths with the problem detail", () => {
  const error = formatHttpError({
    detail: "The audience could not be resolved",
    issues: [
      {
        path: ["participants", 0, "attendanceRule", "percent"],
        message: "Must be between 1 and 100",
      },
    ],
  });
  expect(error).toContain("The audience could not be resolved");
  expect(error).toContain("participants[0].attendanceRule.percent");
});

it.effect(
  "reports invalid editable drafts through the search command without rejecting browser state",
  () =>
    Effect.gen(function* () {
      const edited = update(
        initial,
        Message.ChangedRule({ field: "startDate", value: "invalid-date" }),
      );
      const clicked = update(edited.model, Message.ClickedSearch());
      expect(Schema.is(ModelSchema)(clicked.model)).toBe(true);
      const command = clicked.commands?.[0];
      if (command?._tag !== "Effect") throw new Error("Expected a search Effect command");
      const result = yield* command.effect;
      expect(result._tag).toBe("Failed");
      expect(result).toMatchObject({
        revision: clicked.model.revision,
        operation: clicked.model.operation,
        error: expect.stringContaining("startDate"),
      });
      const settled = update(clicked.model, result);
      expect(settled.model.error).toContain("startDate");
      expect(settled.model.request._tag).toBe("Idle");
    }),
);

it.effect("classifies a clipboard failure independently from request failures", () =>
  Effect.gen(function* () {
    const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    // oxlint-disable-next-line landmines-testing/no-test-doubles -- TODO: test clipboard failure through a real browser boundary.
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { clipboard: { writeText: () => Promise.reject(new Error("Clipboard unavailable")) } },
    });
    try {
      const result = yield* CopyProposal.make({ text: "Proposal", revision: 3, operation: 4 })
        .effect;
      expect(result._tag).toBe("CopyFailed");
      if (result._tag === "CopyFailed") expect(result).toMatchObject({ revision: 3, operation: 4 });
    } finally {
      // oxlint-disable-next-line landmines-testing/no-test-doubles -- TODO: remove this restore with the legacy clipboard double.
      if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
      // oxlint-disable-next-line landmines-testing/no-test-doubles -- TODO: remove this cleanup with the legacy clipboard double.
      else Reflect.deleteProperty(globalThis, "navigator");
    }
  }),
);
