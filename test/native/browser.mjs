import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "../../web/assets/host.js";
import { WASM_BASE64 } from "../../web/assets/wasm.generated.js";

const binary = resolve(process.argv[2] || "dist/meeting-finder");
const wasm = new WebAssembly.Module(Buffer.from(WASM_BASE64, "base64"));
assert.deepEqual(WebAssembly.Module.imports(wasm), []);
assert.deepEqual(
  WebAssembly.Module.exports(wasm)
    .filter((e) => e.name.startsWith("finder_"))
    .map((e) => e.name)
    .sort(),
  ["finder_editor", "finder_site"],
);
const fixture = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(name, import.meta.url))));
const run = (name, event) => render(wasm, name, event);

for (const value of ["required", "optional", "partial"]) {
  const { result } = run("finder_site", { model: {}, action: { kind: "preset", value } });
  assert.deepEqual(result, fixture("site/" + value + ".json"));
}
let site = run("finder_site", { model: {}, action: { kind: "init" } });
assert.deepEqual(site.result, fixture("site/partial.json"));
assert.equal(site.effect.path, "");
const withoutAlex = run("finder_site", {
  model: site.model,
  action: { kind: "required", value: "false", index: 0 },
});
assert.equal(withoutAlex.result.audience.requiredCount, 1);
assert.equal(withoutAlex.result.audience.participants[0].required, false);
assert.equal(withoutAlex.effect.path, "");
const noRequired = run("finder_site", {
  model: withoutAlex.model,
  action: { kind: "required", value: "false", index: 1 },
});
assert.match(noRequired.html, /Choose at least one required person/);
assert.doesNotMatch(noRequired.html, /data-action='candidate'/);
function installCopy(kind, index = 0) {
  site = run("finder_site", { model: site.model, action: { kind, index } });
  assert.equal(site.html, "");
  return { model: site.model, ...site.effect };
}
const firstInstall = installCopy("copy");
assert.equal(firstInstall.copy, "install-commands");
const secondInstall = installCopy("copy");
assert.deepEqual(installCopy("copyFailed", secondInstall.model.clipboard.attempt).feedback, {
  message: "Clipboard unavailable. Select and copy the commands manually.",
  fallback: "install-commands",
});
assert.equal(installCopy("copySucceeded", firstInstall.model.clipboard.attempt).feedback, null);
const thirdInstall = installCopy("copy");
const fourthInstall = installCopy("copy");
assert.equal(
  installCopy("copySucceeded", fourthInstall.model.clipboard.attempt).feedback.message,
  "Commands copied",
);
assert.equal(installCopy("copyFailed", thirdInstall.model.clipboard.attempt).feedback, null);
const superseded = installCopy("copy");
const latest = installCopy("copy");
assert.equal(installCopy("copySucceeded", superseded.model.clipboard.attempt).feedback, null);
assert.equal(
  installCopy("copyFailed", latest.model.clipboard.attempt).feedback.fallback,
  "install-commands",
);

let model = {};
function dispatch(kind, value = "", index = 0, revision = model.revision ?? 0) {
  const page = run("finder_editor", { model, action: { kind, value, index }, revision });
  model = page.model;
  return page;
}
function respond({ effect }) {
  const args = effect.path.split("/").pop();
  const { mode, request } = JSON.parse(effect.body);
  assert.equal(mode, "demo");
  const output = execFileSync(binary, [args, "--demo", "-"], {
    input: JSON.stringify(request),
    maxBuffer: 10000000,
  });
  return dispatch("response", output.toString());
}
assert.equal(dispatch("init").effect.path, "/api/v1/config");
const team = fixture("requests/team.json");
const config = dispatch("response", JSON.stringify({ mode: "demo", request: team }));
assert.equal(config.effect.path, "/api/v1/resolve");
assert.equal(respond(config).effect.path, "");
assert.equal(model.people.length, 21);
assert.equal(dispatch("copy").effect.copy, "");
const pending = dispatch("search");
assert(!JSON.parse(pending.effect.body).request.sources);
dispatch("duration", "45");
dispatch("response", JSON.stringify(fixture("expected/team.json")), 0, pending.model.revision);
assert.equal(model.results, "");
assert.equal(dispatch("copy").effect.copy, "");
dispatch("filter", "Person 20");
dispatch("all", "false");
assert(model.people.every((p) => !p.required));
dispatch("required", "true", 1);
dispatch("rule", "start", 1);
dispatch("amount", "10", 1);
dispatch("weight", "8", 1);
const download = JSON.parse(dispatch("download").effect.download);
assert.equal(download.participants[1].attendanceRule.minutes, 10);
assert(!download.participants[1].memberships);
assert.equal(download.participants[1].weight, 8);
dispatch("snapshot", JSON.stringify(download));
respond(dispatch("import"));
assert.deepEqual(JSON.parse(dispatch("download").effect.download), download);
dispatch("maxResults", "3");
const found = respond(dispatch("search"));
assert.match(found.html, /Simulated proposal/);
assert.match(found.html, /First 10 minutes/);
assert.equal(dispatch("copy", "", 999).effect.copy, "");
assert.equal(dispatch("copy", "", 0, pending.model.revision).effect.copy, "");
const initial = dispatch("copy");
assert.equal(initial.effect.copy, "proposal-0");
assert.equal(initial.html, "");
const retry = dispatch("copy", "", 1);
assert.equal(retry.effect.copy, "proposal-1");
assert.equal(dispatch("error", "", 0, pending.model.revision).html, "");
assert.equal(dispatch("copySucceeded", "", initial.model.clipboard.attempt).effect.feedback, null);
const refused = dispatch("copyFailed", "", retry.model.clipboard.attempt);
assert.equal(refused.html, "");
assert.deepEqual(refused.effect.feedback, {
  message: "Clipboard unavailable. Select and copy the proposal manually.",
  fallback: "proposal-1",
});
assert.equal(dispatch("copySucceeded", "", initial.model.clipboard.attempt).effect.feedback, null);
assert.equal(dispatch("copySucceeded", "", retry.model.clipboard.attempt).effect.feedback, null);
const accepted = dispatch("copy");
assert.equal(
  dispatch("copySucceeded", "", accepted.model.clipboard.attempt).effect.feedback.message,
  "Proposal copied",
);
const replaced = dispatch("copy");
const searching = dispatch("search");
assert.equal(dispatch("copy").effect.copy, "");
assert.equal(dispatch("copyFailed", "", replaced.model.clipboard.attempt).effect.feedback, null);
assert.match(dispatch("calendars", "p2@example.test,", 1).html, /value='p2@example.test,'/);
dispatch("response", JSON.stringify(fixture("expected/team.json")), 0, searching.model.revision);
assert.equal(model.results, "");
dispatch("calendars", "p2@example.test; work@example.test, spare@example.test", 1);
dispatch("days", "1,x", 1);
assert.equal(dispatch("search").effect.path, "");
assert.match(dispatch("download").html, /Invalid working days/);
dispatch("days", "1,3,5", 1);
dispatch("remove", "", 0);
const edited = JSON.parse(dispatch("download").effect.download).participants[0];
assert.equal(edited.id, "p2@example.test");
assert.deepEqual(edited.calendarIds, [
  "p2@example.test",
  "work@example.test",
  "spare@example.test",
]);
assert.deepEqual(edited.workingHours.days, [1, 3, 5]);
assert.deepEqual(JSON.parse(dispatch("resolve").effect.body).request.participants[0], edited);
dispatch("draft", "a@example.test; b@example.test, a@example.test");
dispatch("addSource");
assert.equal(model.rules.sources.length, 2);
assert.equal(dispatch("search").effect.path, "");
dispatch("snapshot", JSON.stringify(team));
assert.match(dispatch("import").html, /Include participants and no sources/);
dispatch("snapshot", JSON.stringify(fixture("requests/blocked.json")));
respond(dispatch("import"));
const blocked = respond(dispatch("search"));
assert.match(blocked.html, /Blocked alternatives/);
assert.doesNotMatch(blocked.html, /Copy proposal/);
assert.doesNotMatch(blocked.html, /id='proposal-/);
assert.equal(dispatch("copy").effect.copy, "");
dispatch("calendars", "early@example.testx");
dispatch("calendars", "early@example.test");
dispatch("id", "");
dispatch("id", "new@example.test");
dispatch("calendars", "custom@example.test", 1);
dispatch("id", "custom@example.test", 1);
dispatch("id", "renamed@example.test", 1);
const renamed = JSON.parse(dispatch("search").effect.body).request;
assert.deepEqual(
  renamed.participants.map((p) => p.calendarIds),
  [["new@example.test"], ["custom@example.test"]],
);
dispatch("snapshot", JSON.stringify(renamed));
respond(dispatch("import"));
dispatch("id", "custom@example.test", 1);
dispatch("id", "after-import@example.test", 1);
dispatch("add");
dispatch("id", "added@example.test", 2);
const calendarLists = () =>
  JSON.parse(dispatch("download").effect.download).participants.map((p) => p.calendarIds);
assert.deepEqual(calendarLists(), [
  ["new@example.test"],
  ["custom@example.test"],
  ["added@example.test"],
]);
dispatch("calendars", "after-import@example.test", 1);
dispatch("id", "reset@example.test", 1);
dispatch("calendars", "");
dispatch("id", "");
dispatch("id", "empty@example.test");
dispatch("calendars", "partial,", 2);
dispatch("id", "partial", 2);
assert.match(dispatch("id", "finished@example.test", 2).html, /value='partial,'/);
assert.deepEqual(calendarLists(), [[], ["reset@example.test"], ["partial"]]);
const people = Array.from({ length: 100 }, (_, n) => ({ id: "id" + n, name: "Café <img src=x>" }));
dispatch("snapshot", JSON.stringify({ participants: people }));
const large = respond(dispatch("import"));
assert.equal(model.people.length, 100);
assert.equal(large.html.match(/class='person'/g).length, 100);
assert.doesNotMatch(large.html, /<img/);
assert.equal(dispatch("filter", "cafe").html.match(/class='person'/g).length, 100);
console.log("Blood editor and static journeys passed");
