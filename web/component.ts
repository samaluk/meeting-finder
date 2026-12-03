import { Html } from "@effect/ui/html";
import { init, update } from "./app.js";
import { Message, ModelSchema } from "./model.js";
import { view } from "./view.js";

export const MeetingFinder = Html.component({
  name: "MeetingFinder",
  model: ModelSchema,
  message: Message,
}).make({
  init: ($) => {
    const { model, commands } = init();
    return $.set(model).run(...commands);
  },
  update: ($, message) => {
    const { model, commands } = update($.model, message);
    return $.set(model).run(...(commands ?? []));
  },
  view: (h, model) => view(model, h),
});
