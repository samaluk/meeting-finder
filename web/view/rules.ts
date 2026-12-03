import type { Html } from "@effect/ui/html";
import { Message, type Model, type RuleField } from "../model.js";
const field = (
  h: Html.H<Message>,
  label: string,
  value: string,
  fieldName: RuleField,
  type = "text",
) =>
  h.label.class("field").children(
    label,
    h.input
      .attr("type", type)
      .value(value)
      .on("input", ({ value }) => Message.ChangedRule({ field: fieldName, value })),
  );

export const rulesView = (model: Model, h: Html.H<Message>) =>
  h.section
    .class("rules card")
    .children(
      h.div.class("card-head").children(h.h2("Search rules")),
      h.div
        .class("form-grid")
        .children(
          field(h, "Start date", model.startDate, "startDate", "date"),
          field(h, "End date", model.endDate, "endDate", "date"),
          field(h, "Timezone", model.timeZone, "timeZone"),
          field(h, "Duration, min", String(model.duration), "duration", "number"),
          field(h, "Step, min", String(model.step), "step", "number"),
          field(h, "Buffer, min", String(model.buffer), "buffer", "number"),
          field(h, "Minimum attendance", String(model.minimum), "minimum", "number"),
          field(h, "Max options", String(model.maxResults), "maxResults", "number"),
        ),
    );
