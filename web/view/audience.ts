import type { Html } from "@effect/ui/html";
import { isLoading, Message, type DetailField, type Model, type Person } from "../model.js";
import { attendanceLabel, sourceTypeLabel } from "../presentation.js";

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const matchingPeople = (people: Model["people"], filter: string) => {
  const needle = fold(filter);
  return people
    .map((person, index) => ({ person, index }))
    .filter(({ person }) => fold(`${person.name ?? ""} ${person.id}`).includes(needle));
};

const sourcesView = (model: Model, h: Html.H<Message>) =>
  h.div.class("source-box").children(
    h.div.class("source-form").children(
      h.select
        .attr("aria-label", "Source type")
        .value(model.sourceType)
        .on("change", ({ value }) => Message.ChangedSourceType({ value }))
        .children(
          h.option.attr("value", "person").children("Person"),
          h.option.attr("value", "emails").children("Email list"),
          h.option.attr("value", "chat_space").children("Chat space"),
          h.option.attr("value", "google_group").children("Google Group"),
          h.option.attr("value", "contact_group").children("Contacts group"),
        ),
      h.input
        .class("source-ref")
        .attr(
          "placeholder",
          model.sourceType === "person" ? "Emails, comma or space separated" : "Space or group",
        )
        .attr("aria-label", "Source reference")
        .value(model.sourceDraft)
        .on("input", ({ value }) => Message.ChangedSourceDraft({ value })),
      h.label.class("check").children(
        h.input
          .attr("type", "checkbox")
          .checked(model.sourceRequired)
          .on("change", () => Message.ChangedSourceRequired({ value: !model.sourceRequired })),
        "Required",
      ),
      h.label.class("inline-field").children(
        "Weight",
        h.input
          .attr("type", "number")
          .attr("aria-label", "Source weight")
          .value(String(model.sourceWeight))
          .on("input", ({ value }) => Message.ChangedSourceWeight({ value })),
      ),
      h.button.class("button secondary").on("click", Message.AddedSource()).children("Add"),
    ),
    model.sources.length === 0
      ? null
      : h.div
          .class("source-summary")
          .children(
            h.span
              .class("meta")
              .children(
                `${model.sources.length} ${model.sources.length === 1 ? "source" : "sources"}`,
              ),
            h.button
              .class("text-button")
              .on("click", Message.ClearedSources())
              .children("Clear all"),
          ),
    model.sources.length === 0
      ? null
      : h.ul.class("source-list").children(
          ...model.sources.map((source, index) =>
            h.li
              .class(source.required === false ? "chip optional" : "chip")
              .attr(
                "title",
                `${sourceTypeLabel(source.type)} · ${source.required === false ? "optional" : "required"} · weight ${source.weight ?? 1}`,
              )
              .children(
                source.type === "person"
                  ? null
                  : h.span.class("chip-type").children(sourceTypeLabel(source.type)),
                h.span.class("chip-name").children(source.ref),
                (source.weight ?? 1) === 1
                  ? null
                  : h.span.class("chip-type").children(`×${source.weight}`),
                h.button
                  .class("chip-remove")
                  .attr("aria-label", `Remove ${source.ref}`)
                  .on("click", Message.RemovedSource({ index }))
                  .children("×"),
              ),
          ),
        ),
    h.button
      .class("button primary")
      .on("click", Message.ClickedResolve())
      .disabled(isLoading(model) || model.sources.length === 0)
      .children(isLoading(model) ? "Resolving…" : "Resolve audience"),
  );

const detailField = (
  h: Html.H<Message>,
  index: number,
  label: string,
  value: string,
  field: DetailField,
) =>
  h.label.class("field").children(
    label,
    h.input
      .value(value)
      .on("input", ({ value }) => Message.ChangedDetails({ index, field, value })),
  );

const workingRules = (h: Html.H<Message>, person: Person, index: number) => {
  const hours = person.workingHours;
  return h.details.class("working-rules").children(
    h.summary("Calendar and hours"),
    h.div.class("working-grid").children(
      h.label.class("field wide").children(
        "Identity",
        h.input
          .value(person.id)
          .on("input", ({ value }) => Message.ChangedPerson({ index, field: "id", value })),
      ),
      detailField(h, index, "Calendars", person.calendarIds.join(","), "calendarIds"),
      detailField(h, index, "Timezone", person.timeZone, "timeZone"),
      detailField(h, index, "Weekdays, 1–7", hours.days.join(","), "workingHours:days"),
      detailField(h, index, "Day starts", hours.start, "workingHours:start"),
      detailField(h, index, "Day ends", hours.end, "workingHours:end"),
      detailField(h, index, "Break starts", hours.breakStart ?? "", "workingHours:breakStart"),
      detailField(h, index, "Break ends", hours.breakEnd ?? "", "workingHours:breakEnd"),
    ),
  );
};

const attendanceAmount = (
  h: Html.H<Message>,
  rule: Person["attendanceRule"],
  index: number,
  label: string,
  duration: number,
) => {
  if (rule.type === "full") return null;
  const percentage = rule.type === "percentage";
  return h.input
    .attr("type", "number")
    .class("amount")
    .attr("min", "1")
    .attr("max", String(percentage ? 100 : duration))
    .attr("aria-label", `${percentage ? "Percent" : "Minutes"} for ${label}`)
    .attr("title", attendanceLabel(rule))
    .value(String(percentage ? rule.percent : rule.minutes))
    .on("input", ({ value }) => Message.ChangedAttendance({ index, field: "amount", value }));
};

const personRow = (model: Model, h: Html.H<Message>, person: Person, index: number) => {
  const label = person.name ?? (person.id || "New person");
  const rule = person.attendanceRule;
  return h.article.class("person").children(
    h.input
      .attr("type", "checkbox")
      .checked(person.required)
      .attr("aria-label", `${label} is required`)
      .on("change", () =>
        Message.ChangedPerson({ index, field: "required", value: String(!person.required) }),
      ),
    h.div
      .class("person-who")
      .attr("title", person.id)
      .children(
        h.span.class("person-name").children(label),
        person.name === undefined ? null : h.span.class("person-id").children(person.id),
      ),
    h.div.class("person-rule").children(
      h.select
        .attr("aria-label", `Attendance for ${label}`)
        .value(rule.type)
        .on("change", ({ value }) => Message.ChangedAttendance({ index, field: "type", value }))
        .children(
          h.option.attr("value", "full").children("Whole meeting"),
          h.option.attr("value", "start").children("At the start"),
          h.option.attr("value", "end").children("At the end"),
          h.option.attr("value", "percentage").children("Continuous %"),
        ),
      attendanceAmount(h, rule, index, label, model.duration),
    ),
    h.input
      .attr("type", "number")
      .class("weight")
      .attr("aria-label", `Weight for ${label}`)
      .value(String(person.weight))
      .on("input", ({ value }) => Message.ChangedPerson({ index, field: "weight", value })),
    h.button
      .class("chip-remove")
      .attr("aria-label", `Remove ${label}`)
      .on("click", Message.RemovedPerson({ index }))
      .children("×"),
    workingRules(h, person, index),
  );
};

export const audienceView = (model: Model, h: Html.H<Message>) => {
  const required = model.people.filter((person) => person.required).length;
  const visible = matchingPeople(model.people, model.filter);
  return h.section.class("audience card").children(
    h.div
      .class("card-head")
      .children(
        h.h2("Audience"),
        h.p
          .class("meta")
          .children(
            `${model.people.length} ${model.people.length === 1 ? "person" : "people"} · ${required} required · ${model.people.length - required} optional`,
          ),
      ),
    sourcesView(model, h),
    h.div.class("audience-tools").children(
      h.input
        .attr("type", "search")
        .attr("placeholder", "Filter people")
        .attr("aria-label", "Filter people")
        .value(model.filter)
        .on("input", ({ value }) => Message.ChangedFilter({ value })),
      h.button
        .class("button ghost small")
        .on("click", Message.SetRequired({ required: true }))
        .children("All required"),
      h.button
        .class("button ghost small")
        .on("click", Message.SetRequired({ required: false }))
        .children("All optional"),
      h.button
        .class("button ghost small")
        .on("click", Message.AddedPerson())
        .children("Add person"),
    ),
    model.people.length === 0
      ? h.div
          .class("empty small")
          .children(h.p("Add sources and resolve them, or load the example"))
      : h.div.class("people").children(
          h.div
            .class("people-head")
            .attr("aria-hidden", "true")
            .children(
              h.span("Req."),
              h.span(
                visible.length === model.people.length
                  ? "Person"
                  : `Person · ${visible.length} of ${model.people.length}`,
              ),
              h.span("Attendance"),
              h.span("Weight"),
              h.span(),
            ),
          ...visible.map(({ person, index }) => personRow(model, h, person, index)),
          visible.length === 0
            ? h.p.class("meta no-match").children("No one matches this filter")
            : null,
        ),
    h.details.class("snapshot-tools").children(
      h.summary("Import or export participants"),
      h.textarea
        .attr("placeholder", "Paste snapshot JSON")
        .attr("aria-label", "Participant snapshot")
        .value(model.snapshotDraft)
        .on("input", ({ value }) => Message.ChangedSnapshot({ value })),
      h.div
        .class("snapshot-actions")
        .children(
          h.button
            .class("button ghost small")
            .on("click", Message.ClickedImport())
            .children("Import"),
          h.button
            .class("button ghost small")
            .on("click", Message.ClickedDownload())
            .children("Download snapshot"),
        ),
    ),
  );
};
