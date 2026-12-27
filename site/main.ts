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

const dispatch = async (kind: string, value?: string, index?: number) => {
  try {
    const page = await render({ kind, value: value ?? "", index: index ?? 0 }, model);
    const focused = document.activeElement;
    const control =
      focused instanceof HTMLElement
        ? ["required", "weight", "rule", "candidate"].find(
            (key) => focused.dataset[key] !== undefined,
          )
        : undefined;
    model = page.model;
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
    void dispatch(kind, value, Number(index));
  }
});
presets.forEach((button) =>
  button.addEventListener("click", () => void dispatch("preset", button.dataset.preset)),
);
candidates.addEventListener("click", ({ target }) => {
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLButtonElement>("[data-candidate]");
  if (button) void dispatch("candidate", "", Number(button.dataset.candidate));
});
element("copy-install").addEventListener("click", () => {
  Promise.resolve()
    .then(() => navigator.clipboard.writeText(element("install-commands").textContent ?? ""))
    .then(
      () => {
        element("copy-status").textContent = "Commands copied";
      },
      () => {
        element("copy-status").textContent = "Select the commands above to copy them";
      },
    );
});
void dispatch("preset", "partial");
