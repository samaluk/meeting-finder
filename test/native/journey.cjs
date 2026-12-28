const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { checkClipboard } = require("./clipboard.cjs");

async function checkProposalCopy(page) {
  const action = (kind) => page.locator(`[data-action="${kind}"]`).first();
  const status = page.locator("#status");
  await page.locator(".person").first().waitFor();
  await action("maxResults").fill("3");
  await action("search").click();
  const proposals = [];
  for (const index of [0, 1]) {
    const option = page.locator("#option-" + index);
    await option.locator("summary").click();
    const text = await option.locator("#proposal-" + index).textContent();
    assert.match(text, /^Simulated proposal · .*2030.*\(America\/Santiago\)\nAttendance /);
    assert.doesNotMatch(text, /2030-01-07T/);
    assert.match(
      text,
      /Required\n[\s\S]+Optional\n[\s\S]+Conflicts: .*\nNo event, invitation, or message was sent\.$/,
    );
    proposals.push({ button: option.locator("[data-action=copy]"), text });
  }
  assert.notEqual(proposals[0].text, proposals[1].text);
  await checkClipboard(page, proposals[0], proposals[1], status, "Proposal copied");
  assert.equal(await page.locator(".option[open]").count(), 2);
  const ime = await page.context().newCDPSession(page);
  await action("filter").focus();
  await ime.send("Input.imeSetComposition", {
    text: "Person 2",
    selectionStart: 8,
    selectionEnd: 8,
  });
  const composing = await action("filter").elementHandle();
  await proposals[0].button.evaluate((button) => button.click());
  await status.filter({ hasText: "Proposal copied" }).waitFor();
  assert(await composing.evaluate((el) => document.activeElement === el));
  assert.equal(await page.locator(".person").count(), 21);
  await ime.send("Input.insertText", { text: "Person 20" });
  await ime.detach();
  assert.equal(await action("filter").inputValue(), "Person 20");
  assert.equal(await page.locator(".person").count(), 1);
  await action("filter").fill("");
  await proposals[0].button.evaluate((button) => {
    button.click();
    document.querySelector("[data-action=search]").click();
  });
  await page.locator(".option").first().waitFor();
  assert.equal(await status.textContent(), "");
  assert.equal(await page.locator("textarea[readonly]:visible").count(), 0);
  await page.locator("#option-0 summary").click();
  await page.locator("#person-0 summary").click();
  await action("copy").evaluate(async (button) => {
    button.click();
    const id = document.querySelector("[data-action=id]");
    id.value = "changed@example.test";
    id.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("[data-action=id]").select();
    await navigator.clipboard.readText();
  });
  assert.equal(await status.textContent(), "");
  assert.equal(await page.locator(".option").count(), 0);
  assert.equal(
    await action("id").evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    "changed@example.test",
  );
}

async function checkCalendarRename(page, url) {
  const field = (row, name) => page.locator(`#person-${row} [data-action="${name}"]`);
  await page.locator("#person-0 summary").click();
  await field(0, "calendars").fill("p@example.test");
  const id = field(0, "id");
  await id.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Delete");
  assert.equal(await id.inputValue(), "p@example.test");
  await page.keyboard.type("0");
  assert.equal(await id.inputValue(), "p0@example.test");
  await page.locator("#person-1 summary").click();
  const calendars = field(1, "calendars");
  await calendars.press("End");
  await page.keyboard.type("x");
  assert.equal(await calendars.inputValue(), "p2@example.testx");
  await page.keyboard.press("Backspace");
  assert.equal(await calendars.inputValue(), "p2@example.test");
  await field(1, "id").fill("new@example.test");
  await page.locator("#person-2 summary").click();
  await field(2, "calendars").fill("p3@example.test; other@example.test");
  await field(2, "id").fill("third@example.test");
  const visible = await page
    .locator("[data-action=calendars]")
    .evaluateAll((inputs) => inputs.slice(0, 4).map((input) => input.value));
  const posted = page.waitForRequest(url + "/api/v1/search");
  await page.locator("[data-action=search]").click();
  const search = (await posted).postDataJSON().request;
  await page.locator("#snapshot summary").click();
  const pending = page.waitForEvent("download");
  await page.locator("[data-action=download]").click();
  const snapshot = JSON.parse(fs.readFileSync(await (await pending).path()));
  const expected = [
    ["p0@example.test", ["p@example.test"]],
    ["new@example.test", ["new@example.test"]],
    ["third@example.test", ["p3@example.test", "other@example.test"]],
    ["p4@example.test", ["p4@example.test"]],
  ];
  const entries = (request) => request.participants.slice(0, 4).map((p) => [p.id, p.calendarIds]);
  assert.deepEqual(
    { visible, search: entries(search), snapshot: entries(snapshot) },
    { visible: expected.map(([, ids]) => ids.join("; ")), search: expected, snapshot: expected },
  );
}

const server = spawn(
  path.resolve(process.argv[2] || "dist/meeting-finder"),
  ["serve", "--port", "0", "--demo", "--config", "test/native/requests/team.json"],
  { env: { PATH: "/nonexistent", HOME: "/nonexistent" } },
);
(async () => {
  const [chunk] = await require("node:events").once(server.stderr, "data");
  const url = String(chunk).trim().split(" ").pop();
  console.log(url);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    for (const width of [1366, 390]) {
      const page = await browser.newPage({
        viewport: { width, height: 850 },
        locale: width < 500 ? "es-CL" : "en-US",
        timezoneId: "America/Santiago",
        permissions: ["clipboard-read", "clipboard-write"],
      });
      const failures = [];
      page.setDefaultTimeout(4000);
      page.on("pageerror", (err) => {
        failures.push(err);
        console.error(err);
      });
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          failures.push(msg.text());
          console.error(msg.text());
        }
      });
      await page.route("**/*", (route) =>
        route
          .request()
          .url()
          .startsWith(url + "/")
          ? route.continue()
          : route.abort(),
      );
      try {
        await page.goto(url);
        await checkProposalCopy(page);
        await page.reload();
        await checkCalendarRename(page, url);
        await page.reload();
        const action = (k) => page.locator('[data-action="' + k + '"]').first();
        const rows = page.locator(".person");
        await rows.first().waitFor();
        assert.equal(await rows.count(), 21);
        assert.equal(await page.locator(".option").count(), 0);
        await action("search").click();
        await page.locator(".option").first().waitFor();
        assert.equal(await page.locator(".option[open]").count(), 0);
        await page.locator(".option summary").first().click();
        await action("copy").click();
        const text = await page.evaluate(() => navigator.clipboard.readText());
        assert.match(text, /Simulated proposal/);
        assert.match(text, /America\/Santiago/);
        await page.locator("#person-0 summary").click();
        await action("calendars").press("End");
        await page.keyboard.type(",");
        assert.equal(await page.locator(".option").count(), 0);
        assert.equal(await action("calendars").inputValue(), "p1@example.test,");
        await page.keyboard.type("other@example.test");
        await action("days").selectText();
        await page.keyboard.type("1,3,5");
        assert.equal(await action("days").inputValue(), "1,3,5");
        const posted = page.waitForRequest(url + "/api/v1/search");
        await action("search").click();
        const participant = (await posted).postDataJSON().request.participants[0];
        assert.deepEqual(participant.calendarIds, ["p1@example.test", "other@example.test"]);
        assert.deepEqual(participant.workingHours.days, [1, 3, 5]);
        await page.locator(".option").first().waitFor();
        await page.locator("#person-0 summary").click();
        await action("filter").fill("Person 20");
        assert.equal(await rows.count(), 1);
        await page.getByText("All optional", { exact: true }).click();
        assert.equal(await page.locator(".option").count(), 0);
        await action("filter").fill("");
        assert.equal(await page.locator("[data-action=required]:checked").count(), 0);
        await action("required").check();
        await action("rule").selectOption("percentage");
        await action("amount").fill("75");
        await page.locator("#person-0 summary").click();
        await action("start").fill("10:00");
        await page.evaluate(() =>
          navigator.clipboard.writeText("p1@example.test; pasted@example.test"),
        );
        await action("calendars").selectText();
        await page.keyboard.press("Control+v");
        await page.locator("#snapshot summary").click();
        const pending = page.waitForEvent("download");
        await action("download").click();
        const snapshot = JSON.parse(fs.readFileSync(await (await pending).path()));
        assert.equal(snapshot.participants.length, 21);
        assert.equal(snapshot.sources, undefined);
        assert.equal(snapshot.participants[0].attendanceRule.percent, 75);
        assert.equal(snapshot.participants[0].workingHours.start, "10:00");
        assert.deepEqual(snapshot.participants[0].workingHours.days, [1, 3, 5]);
        assert.deepEqual(snapshot.participants[0].calendarIds, [
          "p1@example.test",
          "pasted@example.test",
        ]);
        const blocked = JSON.parse(fs.readFileSync("test/native/requests/blocked.json"));
        blocked.participants[0].name = "Álex <img src=x>";
        await action("snapshot").fill(JSON.stringify(blocked));
        await action("import").click();
        await page.waitForFunction(() => document.querySelectorAll(".person").length === 2);
        await action("filter").fill("alex");
        assert.equal(await rows.count(), 1);
        assert.equal(await page.locator("img").count(), 0);
        await action("search").click();
        await page.locator(".option.blocked").first().waitFor();
        assert.equal(await action("copy").count(), 0);
        await action("example").click();
        await page.waitForFunction(() => document.querySelectorAll(".person").length === 21);
        const big = JSON.parse(fs.readFileSync("test/native/requests/team.json"));
        delete big.sources;
        delete big.overrides;
        big.participants = Array.from({ length: 100 }, (_, i) => ({
          id: "p" + i + "@example.test",
          required: i < 3,
        }));
        big.maxResults = 12;
        await action("snapshot").fill(JSON.stringify(big));
        await action("import").click();
        await page.waitForFunction(() => document.querySelectorAll(".person").length === 100);
        await action("search").click();
        await page.locator(".option").first().waitFor({ timeout: 10000 });
        assert.equal(await page.locator(".option").count(), 12);
        await action("filter").click();
        await page.keyboard.type("p98");
        assert.equal(await rows.count(), 1);
        assert.equal(await action("filter").inputValue(), "p98");
        assert.deepEqual(failures, []);
        console.log(
          "passed",
          width,
          await page.evaluate(() => document.documentElement.scrollWidth),
        );
      } catch (e) {
        console.log((await page.locator("body").innerText()).slice(0, 1300));
        throw e;
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
})()
  .finally(() => server.kill())
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
