type Action = { kind: string; index?: number; value?: string };
interface Page {
  readonly model: { readonly preset: string };
  readonly rows: string;
  readonly summary: string;
  readonly candidates: string;
  readonly result: unknown;
}

const isPage = (value: unknown): value is Page =>
  typeof value === "object" &&
  value !== null &&
  "model" in value &&
  typeof value.model === "object" &&
  value.model !== null &&
  "preset" in value.model &&
  typeof value.model.preset === "string" &&
  "rows" in value &&
  typeof value.rows === "string" &&
  "summary" in value &&
  typeof value.summary === "string" &&
  "candidates" in value &&
  typeof value.candidates === "string" &&
  "result" in value;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const module = import("./wasm.generated.js").then(({ SITE_WASM_BASE64 }) =>
  WebAssembly.compile(
    Uint8Array.from(atob(SITE_WASM_BASE64), (character) => character.charCodeAt(0)),
  ),
);

export const render = async (action: Action, model: unknown = {}): Promise<Page> => {
  const { exports } = new WebAssembly.Instance(await module);
  const { memory } = exports;
  if (!(memory instanceof WebAssembly.Memory)) throw new Error("Missing demo memory");
  const call = (name: string, ...args: number[]) => {
    const fn = exports[name];
    if (typeof fn !== "function") throw new Error(`Missing demo export ${name}`);
    return Number(Reflect.apply(fn, undefined, args));
  };
  call("__wasm_call_ctors");
  const input = encoder.encode(JSON.stringify({ model, action }));
  const ptr = call("blood_alloc", input.length, 16);
  const capacity = 128 * 1024;
  const output = call("blood_alloc", capacity, 16);
  if (!ptr || !output) throw new Error("Could not allocate demo memory");
  new Uint8Array(memory.buffer).set(input, ptr);
  const size = call("finder_site", ptr, input.length, output, capacity);
  if (size > capacity) throw new Error("Demo output exceeds capacity");
  const page: unknown = JSON.parse(decoder.decode(new Uint8Array(memory.buffer, output, size)));
  if (!isPage(page)) throw new Error("Invalid demo response");
  return page;
};
