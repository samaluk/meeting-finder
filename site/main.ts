import { mount } from "../web/assets/host.js";

const element = (id: string) => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing landing page element: ${id}`);
  return found;
};

const commands = element("install-commands");
commands.textContent = element("fallback-install-commands").textContent;
try {
  const { WASM_BASE64 } = await import("../web/assets/wasm.generated.js");
  await mount(WASM_BASE64, "finder_site", element("demo"), element("copy-status"));
  commands.hidden = false;
  element("copy-install").removeAttribute("disabled");
} catch {
  element("summary").textContent = "The simulated search could not run. Reload to try again.";
}
