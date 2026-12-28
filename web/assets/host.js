import { EDITOR_WASM_BASE64 } from "./editor.generated.js";

const root = document.getElementById("root");
const module = await WebAssembly.compile(
  Uint8Array.from(atob(EDITOR_WASM_BASE64), (c) => c.charCodeAt(0)),
);
let model = {};
let controller;

function run(event) {
  const api = new WebAssembly.Instance(module).exports;
  api.__wasm_call_ctors();
  const input = new TextEncoder().encode(JSON.stringify(event));
  const ptr = api.blood_alloc(input.length, 16);
  let capacity = Math.max(input.length * 3, 256 * 1024);
  if (!ptr) throw new Error("Cannot allocate editor input");
  new Uint8Array(api.memory.buffer).set(input, ptr);
  for (;;) {
    const output = api.blood_alloc(capacity, 16);
    if (!output) throw new Error("Cannot allocate editor output");
    const size = Number(api.finder_editor(ptr, input.length, output, capacity));
    if (!size) throw new Error("Cannot read the editor response");
    if (size <= capacity)
      return JSON.parse(new TextDecoder().decode(new Uint8Array(api.memory.buffer, output, size)));
    capacity = size;
  }
}

function localize() {
  const formats = new Map();
  for (const time of root.querySelectorAll("time[data-zone]")) {
    const { zone, format } = time.dataset;
    const key = JSON.stringify([zone, format]);
    if (!formats.has(key)) {
      const style =
        format === "clock"
          ? { timeStyle: "short" }
          : format === "day"
            ? { month: "short", day: "numeric", weekday: "short" }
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

function draw(html) {
  const active = document.activeElement;
  const focus = active?.dataset.action;
  const cursor = active?.selectionStart;
  const opened = Array.from(root.querySelectorAll("details[id]"), (el) => [el.id, el.open]);
  const scroll = Array.from(root.querySelectorAll(".people,.results-scroll,.source-list"), (el) => [
    el.className,
    el.scrollTop,
  ]);
  root.innerHTML = html;
  localize();
  for (const [id, open] of opened) {
    const el = document.getElementById(id);
    if (el) el.open = open;
  }
  for (const [name, offset] of scroll) {
    const el = root.getElementsByClassName(name)[0];
    if (el) el.scrollTop = offset;
  }
  if (focus) {
    const el = Array.from(root.querySelectorAll("[data-action]")).find(
      (el) =>
        el.dataset.action === focus &&
        el.dataset.index === active.dataset.index &&
        el.tagName === active.tagName,
    );
    el?.focus({ preventScroll: true });
    if (el && cursor != null && el.selectionStart != null) el.setSelectionRange(cursor, cursor);
  }
}

const status = document.getElementById("status");
async function writeClipboard(source, attempt) {
  try {
    await navigator.clipboard.writeText(document.getElementById(source).textContent);
  } catch {
    dispatch("copyFailed", "", attempt);
    return;
  }
  dispatch("copySucceeded", "", attempt);
}

function dispatch(kind, value = "", index = 0, revision = model.revision ?? 0) {
  try {
    const page = run({ model, action: { kind, value, index }, revision });
    if (model.revision !== page.model.revision) controller?.abort();
    model = page.model;
    const { path, body, copy, download, feedback } = page.effect;
    if (copy) {
      status.textContent = "";
      for (const box of root.querySelectorAll(".option textarea[readonly]:not([hidden])"))
        box.hidden = true;
      void writeClipboard(copy, model.clipboard.attempt);
      return;
    }
    if (feedback) {
      status.textContent = feedback.message;
      if (feedback.fallback) {
        const box = document.getElementById("fallback-" + feedback.fallback);
        box.value = document.getElementById(feedback.fallback).textContent;
        box.hidden = false;
      }
      return;
    }
    if (!page.html) return;
    status.textContent = "";
    if (download) {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([download], { type: "application/json" }));
      link.download = "meeting-finder.snapshot.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      return;
    }
    draw(page.html);
    if (!path) return;
    controller = new AbortController();
    const token = model.revision;
    const options = body
      ? { method: "POST", body, headers: { "Content-Type": "application/json" } }
      : {};
    fetch(path, { ...options, signal: controller.signal })
      .then(async (response) => {
        dispatch(response.ok ? "response" : "error", await response.text(), 0, token);
      })
      .catch((error) => {
        if (error.name !== "AbortError") dispatch("error", "", 0, token);
      });
  } catch (error) {
    status.textContent = "The editor could not process this change. Check the input and try again.";
    console.error(error);
  }
}

function send(el) {
  if (!el?.dataset.action) return;
  dispatch(
    el.dataset.action,
    el.type === "checkbox" ? String(el.checked) : el.value,
    Number(el.dataset.index || 0),
  );
}
root.addEventListener("click", (event) => send(event.target.closest("button[data-action]")));
root.addEventListener("input", (event) => {
  if (!event.isComposing) send(event.target);
});
root.addEventListener("compositionend", (event) => send(event.target));
dispatch("init");
