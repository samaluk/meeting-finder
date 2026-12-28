import { render } from "./simulation.js";

const element = (id: string) => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing landing page element: ${id}`);
  return found;
};
const people = element("people");
const summary = element("summary");
const candidates = element("candidates");
const presets = document.querySelectorAll<HTMLButtonElement>("[data-preset]");
let model: unknown;

const status = element("copy-status");
const manualInstruction = status.textContent;
const copy = element("copy-install");
const fallback = element("fallback-install-commands");
const commands = element("install-commands");
commands.textContent = fallback.textContent;

async function writeClipboard(source: string, attempt: number) {
  try {
    await navigator.clipboard.writeText(element(source).textContent ?? "");
  } catch {
    dispatch("copyFailed", "", attempt);
    return;
  }
  dispatch("copySucceeded", "", attempt);
}

const dispatch = (kind: string, value?: string, index?: number) => {
  try {
    const page = render({ kind, value: value ?? "", index: index ?? 0 }, model);
    model = page.model;
    if (page.feedback) {
      status.textContent = page.feedback.message;
      if (page.feedback.fallback) {
        commands.hidden = true;
        fallback.hidden = false;
      }
      return;
    }
    if (!page.copy && !page.rows) return;
    copy.removeAttribute("disabled");
    status.textContent = "";
    commands.hidden = false;
    fallback.hidden = true;
    if (page.copy) {
      void writeClipboard(page.copy, page.model.clipboard.attempt);
      return;
    }
    const focused = document.activeElement;
    const control =
      focused instanceof HTMLElement
        ? ["required", "weight", "rule", "candidate"].find(
            (key) => focused.dataset[key] !== undefined,
          )
        : undefined;
    people.innerHTML = page.rows;
    summary.innerHTML = page.summary;
    candidates.innerHTML = page.candidates;
    presets.forEach((button) =>
      button.setAttribute("aria-pressed", String(button.dataset.preset === page.model.preset)),
    );
    if (control && focused instanceof HTMLElement) {
      document
        .querySelector<HTMLElement>(`[data-${control}="${focused.dataset[control]}"]`)
        ?.focus({ preventScroll: true });
    }
  } catch {
    copy.setAttribute("disabled", "");
    commands.hidden = true;
    fallback.hidden = false;
    status.textContent = manualInstruction;
    summary.textContent = "The simulated search could not run. Pick a scenario to try again.";
    candidates.replaceChildren();
  }
};
people.addEventListener("change", ({ target }) => {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
  for (const kind of ["required", "weight", "rule"]) {
    const index = target.dataset[kind];
    if (index === undefined) continue;
    const value =
      target instanceof HTMLInputElement && target.type === "checkbox"
        ? String(target.checked)
        : target.value;
    dispatch(kind, value, Number(index));
  }
});
presets.forEach((button) =>
  button.addEventListener("click", () => dispatch("preset", button.dataset.preset)),
);
candidates.addEventListener("click", ({ target }) => {
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLButtonElement>("[data-candidate]");
  if (button) dispatch("candidate", "", Number(button.dataset.candidate));
});
copy.addEventListener("click", () => dispatch("copy"));
dispatch("preset", "partial");
