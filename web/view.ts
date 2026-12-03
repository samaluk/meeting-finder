import type { Html } from "@effect/ui/html";
import { Message, type Model } from "./model.js";
import { rulesView } from "./view/rules.js";
import { audienceView } from "./view/audience.js";
import { resultsView } from "./view/results.js";
export const view = (model: Model, h: Html.H<Message>) =>
  h.div(
    h.header.class("topbar").children(
      h.a
        .attr("href", "/")
        .class("brand")
        .children(
          h.span.class("mark").attr("aria-hidden", "true").children("m/f"),
          "meeting-finder",
        ),
      h.button
        .class(`mode ${model.mode}`)
        .attr(
          "aria-label",
          model.mode === "demo"
            ? "Demo mode, simulated calendars. Switch mode"
            : "Live mode, Google calendars. Switch mode",
        )
        .on("click", Message.ChangedMode())
        .children(model.mode === "demo" ? "Demo mode" : "Live mode"),
    ),
    h.main
      .class("shell")
      .children(
        h.div
          .class("page-head")
          .children(
            h.div(
              h.h1("Find a meeting time"),
              h.p
                .class("page-lede")
                .children(
                  model.mode === "demo"
                    ? "Simulated calendars. Nothing is read from Google"
                    : "Reads free/busy through your gws login. Nothing is booked or sent",
                ),
            ),
            h.button
              .class("button secondary")
              .on("click", Message.ClickedExample())
              .children("Load example"),
          ),
        model.error === null
          ? null
          : h.div.class("notice error").attr("role", "alert").children(model.error),
        rulesView(model, h),
        h.div.class("workspace").children(audienceView(model, h), resultsView(model, h)),
      ),
  );
