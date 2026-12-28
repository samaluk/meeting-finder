const element = (id) => document.getElementById(id);

export function render(module, entry, event) {
  const api = new WebAssembly.Instance(module).exports;
  api.__wasm_call_ctors();
  const input = new TextEncoder().encode(JSON.stringify(event));
  const ptr = api.blood_alloc(input.length, 16);
  let capacity = Math.max(input.length * 3, 256 * 1024);
  if (!ptr) throw new Error("Cannot allocate input");
  new Uint8Array(api.memory.buffer).set(input, ptr);
  for (;;) {
    const output = api.blood_alloc(capacity, 16);
    if (!output) throw new Error("Cannot allocate output");
    const size = Number(api[entry](ptr, input.length, output, capacity));
    if (!size) throw new Error("Cannot read the browser response");
    if (size <= capacity)
      return JSON.parse(new TextDecoder().decode(new Uint8Array(api.memory.buffer, output, size)));
    capacity = size;
  }
}

function localize(root) {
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

function draw(root, html) {
  const active = document.activeElement;
  const focus = active?.dataset.action;
  const cursor = active?.selectionStart;
  const opened = Array.from(root.querySelectorAll("details[id]"), (el) => [el.id, el.open]);
  const scroll = Array.from(root.querySelectorAll("[data-scroll]"), (el) => [el.id, el.scrollTop]);
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const region of template.content.children) {
    const target = element(region.id);
    target.replaceChildren(...region.childNodes);
    localize(target);
  }
  for (const [id, open] of opened) {
    const el = element(id);
    if (el) el.open = open;
  }
  for (const [id, offset] of scroll) {
    const el = element(id);
    if (el) el.scrollTop = offset;
  }
  if (focus) {
    const el = Array.from(root.querySelectorAll("[data-action]")).find(
      (el) =>
        el.dataset.action === focus &&
        el.dataset.index === active.dataset.index &&
        el.tagName === active.tagName &&
        (el.type !== "submit" || el.value === active.value),
    );
    el?.focus({ preventScroll: true });
    if (el && cursor != null && el.selectionStart != null) el.setSelectionRange(cursor, cursor);
  }
}

export async function mount(base64, entry, root, status, perform = null) {
  const module = await WebAssembly.compile(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
  let model = {};
  let controller;

  async function writeClipboard(source, attempt) {
    try {
      await navigator.clipboard.writeText(element(source).textContent);
    } catch {
      dispatch("copyFailed", "", attempt);
      return;
    }
    dispatch("copySucceeded", "", attempt);
  }

  function dispatch(kind, value = "", index = 0, revision = model.revision ?? 0) {
    const page = render(module, entry, { model, action: { kind, value, index }, revision });
    if (model.revision !== page.model.revision) controller?.abort();
    model = page.model;
    const { path, body, copy, download, feedback } = page.effect;
    if (feedback) {
      status.textContent = feedback.message;
      if (feedback.fallback) {
        const box = element("fallback-" + feedback.fallback);
        box.value = element(feedback.fallback).textContent;
        box.hidden = false;
      }
      return;
    }
    if (!copy && !page.html) return;
    status.textContent = "";
    for (const box of document.querySelectorAll("textarea[id^=fallback-]")) box.hidden = true;
    if (copy) {
      void writeClipboard(copy, model.clipboard.attempt);
      return;
    }
    if (download && perform) return perform.download(download);
    draw(root, page.html);
    if (path && perform) {
      controller = new AbortController();
      const token = model.revision;
      perform.request(path, body, controller.signal).then(
        ({ ok, text }) => dispatch(ok ? "response" : "error", text, 0, token),
        (error) => {
          if (error.name !== "AbortError") dispatch("error", "", 0, token);
        },
      );
    }
  }

  function send(el) {
    if (!el?.dataset.action) return;
    try {
      dispatch(
        el.dataset.action,
        el.type === "checkbox" ? String(el.checked) : el.value,
        Number(el.dataset.index || 0),
      );
    } catch (error) {
      status.textContent = "Could not process this change. Check the input and try again.";
      console.error(error);
    }
  }
  dispatch("init");
  document.addEventListener("click", (event) => send(event.target.closest("button[data-action]")));
  document.addEventListener("input", (event) => {
    if (!event.isComposing) send(event.target);
  });
  document.addEventListener("compositionend", (event) => send(event.target));
}
