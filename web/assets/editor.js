import { mount } from "./host.js";
import { WASM_BASE64 } from "./wasm.generated.js";

const status = document.getElementById("status");
await mount(WASM_BASE64, "finder_editor", document.getElementById("root"), status, {
  async request(path, body, signal) {
    const options = body
      ? { method: "POST", body, headers: { "Content-Type": "application/json" } }
      : {};
    const response = await fetch(path, { ...options, signal });
    return { ok: response.ok, text: await response.text() };
  },
  download(text) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = "meeting-finder.snapshot.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },
}).catch(() => {
  status.textContent = "Could not load the editor. Reload to try again.";
});
