import { createRuntime, mountIsland, preloadFeatures } from "./blood-core.min.js";

const byId = (id) => document.getElementById(id);
const root = byId("island");
const install = byId("copy-install");
const status = byId(install ? "copy-status" : "status");

function refresh() {
  for (const field of document.querySelectorAll("textarea[id^=fallback-]")) field.hidden = true;
  for (const time of root.querySelectorAll("time[data-format=day]")) {
    try {
      const day = new Intl.DateTimeFormat(undefined, {
        timeZone: time.dataset.zone, month: "short", day: "numeric", weekday: "short",
      });
      time.textContent = day.format(new Date(time.dateTime));
    } catch {}
  }
}

function copy(index, source) {
  const input = byId("copy-source");
  input.value = index + "\n" + byId(source).textContent;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.value = "";
}

try {
  const { WASM_BASE64 } = await import("./wasm.generated.js");
  const bytes = Uint8Array.from(atob(WASM_BASE64), c => c.charCodeAt(0));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  instance.exports.__wasm_call_ctors();
  await preloadFeatures(install ? "host" : "host,net");
  new MutationObserver(() => {
    refresh();
    const [source, message] = root.dataset.feedback.split("\n");
    status.textContent = message || "";
    if (source) {
      const box = byId("fallback-" + source);
      box.value = byId(source).textContent;
      box.hidden = false;
    }
  }).observe(root, { attributes: true, attributeFilter: ["data-feedback"] });
  root.replaceChildren();
  mountIsland(root, createRuntime(instance.exports), 1, install ? "site" : "editor");
  root.addEventListener("click", event => {
    const button = event.target.closest("button[data-action=copy]");
    if (button) copy(button.dataset.index, "proposal-" + button.dataset.index);
  });
  if (install) {
    const commands = byId("install-commands");
    commands.textContent = byId("fallback-install-commands").value;
    commands.hidden = false;
    install.disabled = false;
    install.onclick = () => copy(0, "install-commands");
  }
} catch {
  if (install) (byId("summary") || root).textContent = "The simulated search could not run. Reload to try again.";
  else status.textContent = "Could not load the editor. Reload to try again.";
}
