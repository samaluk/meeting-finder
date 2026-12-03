import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { isLoading, Message, type Candidate, type Model } from "../model.js";
import {
  formatInstant,
  formatRange,
  observationText,
  orderedObservations,
} from "../presentation.js";

const nameOf = (model: Model, id: string) =>
  model.people.find((person) => person.id === id)?.name ?? id;

/** Large audiences: explain who misses the rule in full, list everyone else by name. */
const attendance = (model: Model, h: Html.H<Message>, candidate: Candidate) => {
  const observations = orderedObservations(model.people, candidate);
  const unmet = observations.filter((observation) => !observation.ruleSatisfied);
  const met = observations.filter((observation) => observation.ruleSatisfied);
  return h.div
    .class("attendance")
    .children(
      unmet.length === 0
        ? null
        : h.div(
            h.h4.class("unmet").children(`Rule not met · ${unmet.length}`),
            h.ul
              .class("attendees")
              .children(
                ...unmet.map((attendee) =>
                  h.li(
                    h.span.class("attendee-name").children(nameOf(model, attendee.participantId)),
                    h.span(observationText(attendee, model.timeZone)),
                  ),
                ),
              ),
          ),
      met.length === 0
        ? null
        : h.div(
            h.h4.class("met").children(`Rule met · ${met.length}`),
            h.ul
              .class("name-list")
              .children(
                ...met.map((attendee) =>
                  h.li
                    .attr("title", observationText(attendee, model.timeZone))
                    .children(nameOf(model, attendee.participantId)),
                ),
              ),
          ),
    );
};

const fitLabel = (model: Model, candidate: Candidate, blocked: boolean) => {
  if (blocked) {
    const conflicts = (candidate.requiredConflicts ?? []).map((id) => nameOf(model, id));
    return `Blocked by ${conflicts.join(", ") || "a required attendee"}`;
  }
  const total = candidate.participants.length;
  const missing = total - candidate.attendance;
  return missing === 0 ? `All ${total} rules met` : `${missing} of ${total} miss their rule`;
};

const optionRow = (
  model: Model,
  h: Html.H<Message>,
  candidate: Candidate,
  copyIndex: number | null,
) => {
  const range = formatRange(candidate.start, candidate.end, model.timeZone);
  const blocked = copyIndex === null;
  return h.details.class(blocked ? "option blocked" : "option").children(
    h.summary(
      h.span.class("day").children(range.day),
      h.span.class("time").children(range.time),
      h.span.class("fit").children(fitLabel(model, candidate, blocked)),
      h.span.class("score").children(blocked ? "–" : `${candidate.score ?? 0}%`),
    ),
    h.div.class("option-body").children(
      h.div.class("option-meta").children(
        h.span
          .class("meta")
          .children(
            blocked
              ? "Review only. This interval cannot be copied as a valid proposal"
              : `Weight ${candidate.availableWeight ?? 0} of ${candidate.totalWeight ?? 0}`,
          ),
        blocked
          ? null
          : h.button
              .class("button ghost small")
              .on("click", Message.ClickedCopy({ index: copyIndex }))
              .children("Copy proposal"),
      ),
      attendance(model, h, candidate),
    ),
  );
};

const emptyResults = (h: Html.H<Message>, message: string) =>
  h.div.class("empty").children(h.p(message));

const resultOptions = (model: Model, h: Html.H<Message>): View.Children<Message, never> => {
  const result = model.searchResult;
  if (result === null)
    return [emptyResults(h, "Resolve an audience, then search to see ranked times")];
  const { candidates } = result;
  const blocked = (result.blockedAlternatives ?? []).slice(0, 5);
  if (candidates.length === 0 && blocked.length === 0) {
    return [emptyResults(h, "No interval in this window meets the rules")];
  }
  const options: Array<View.Content<Message, never>> = [];
  if (candidates.length > 0) {
    options.push(
      h.div
        .class("options")
        .children(...candidates.map((candidate, index) => optionRow(model, h, candidate, index))),
    );
  }
  if (blocked.length > 0) {
    options.push(
      h.h3("Blocked alternatives"),
      h.div
        .class("options")
        .children(...blocked.map((candidate) => optionRow(model, h, candidate, null))),
    );
  }
  return options;
};

const resultFoot = (
  h: Html.H<Message>,
  result: NonNullable<Model["searchResult"]>,
  timeZone: string,
) => {
  const calendars = result.calendarsWithErrors.map((entry) => entry.calendarId);
  return h.p
    .class("meta result-foot")
    .children(
      `Searched ${formatInstant(result.searchedAt, timeZone)}`,
      ...(calendars.length > 0 ? [` · Calendar data unavailable for ${calendars.join(", ")}`] : []),
    );
};

export const resultsView = (model: Model, h: Html.H<Message>) => {
  const result = model.searchResult;
  const loading = isLoading(model);
  return h.section.class("results card").children(
    h.div.class("card-head").children(
      h.div(
        h.h2("Options"),
        h.p
          .class("meta")
          .children(
            result === null
              ? `No search yet · times in ${model.timeZone}`
              : `${result.candidates.length} shown · ${result.validCount} valid of ${result.evaluatedCount} intervals · ${model.timeZone}`,
          ),
      ),
      h.button
        .class("button primary")
        .on("click", Message.ClickedSearch())
        .disabled(loading || model.people.length === 0)
        .children(loading ? "Searching…" : "Search availability"),
    ),
    h.div.class("results-scroll").children(...resultOptions(model, h)),
    result === null ? null : resultFoot(h, result, model.timeZone),
  );
};
