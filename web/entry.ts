import { BrowserHost } from "@effect/ui/html";
import { Effect, Fiber, Layer } from "effect";
import { MeetingFinder } from "./component.js";

const container = document.getElementById("root");
if (container === null) throw new Error("Meeting Finder root element is missing");
container.replaceChildren();
const mounted = Layer.launch(BrowserHost.mount(MeetingFinder, {}, container)).pipe(Effect.runFork);
import.meta.hot?.dispose(async () => {
  await Effect.runPromise(Fiber.interrupt(mounted));
});
