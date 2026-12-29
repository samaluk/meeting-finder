import { decodeBase64, mountWasm } from "./blood-dom.min.js";

const byId = (id) => document.getElementById(id);
const root = byId("island");
const install = byId("copy-install");
const status = byId(install ? "copy-status" : "status");
const formats = new Map();
let app;

function refresh() {
  status.textContent = "";
  for (const field of document.querySelectorAll("textarea[id^=fallback-]")) field.hidden = true;
  for (const time of root.querySelectorAll("time[data-zone]")) {
    const { zone, format } = time.dataset;
    const key = zone + ":" + format;
    if (!formats.has(key)) {
      const style = format === "clock" ? { timeStyle: "short" }
        : format === "day" ? { month: "short", day: "numeric", weekday: "short" }
        : { dateStyle: "medium", timeStyle: "short" };
      try {
        formats.set(key, new Intl.DateTimeFormat(undefined, { timeZone: zone, ...style }));
      } catch {
        formats.set(key, null);
      }
    }
    const formatter = formats.get(key);
    if (formatter) time.textContent = formatter.format(new Date(time.dateTime));
  }
}

document.body.addEventListener("bw-port", async ({ detail }) => {
  const [op, arg, text] = detail.split("\n");
  if (op === "refresh") return refresh();
  if (op === "feedback") {
    status.textContent = text;
    if (arg) {
      const box = byId("fallback-" + arg);
      box.value = byId(arg).textContent;
      box.hidden = false;
    }
  }
  if (op === "copy") {
    refresh();
    try {
      await navigator.clipboard.writeText(byId(text).textContent);
    } catch {
      return app.notify(15, 0, "copyFailed\n" + arg);
    }
    app.notify(15, 0, "copySucceeded\n" + arg);
  }
  if (op === "download") {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([arg], { type: "application/json" }));
    link.download = "meeting-finder.snapshot.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
});

root.addEventListener("input", (e) => { if (e.isComposing) e.stopPropagation(); }, true);
root.addEventListener("compositionend", (e) => e.target.dispatchEvent(new Event("input", { bubbles: true })));

try {
  const { WASM_BASE64 } = await import("./wasm.generated.js");
  app = await mountWasm(decodeBase64(WASM_BASE64), root, { state: install ? "site" : "editor" });
  if (install) {
    const commands = byId("install-commands");
    commands.textContent = byId("fallback-install-commands").value;
    commands.hidden = false;
    install.disabled = false;
    install.onclick = () => app.notify(15, 0, "copy\n0");
  }
} catch {
  if (install) byId("summary").textContent = "The simulated search could not run. Reload to try again.";
  else status.textContent = "Could not load the editor. Reload to try again.";
}
