"""Bundle the public contracts and local editor into the native executable."""
import json
import unicodedata
from pathlib import Path

root = Path(__file__).resolve().parents[1]
contracts = root / "contracts"
web = root / "web"
assets = {
    "SCHEMA": contracts / "schema.json",
    "CAPABILITIES": contracts / "capabilities.json",
    "OPENAPI": contracts / "openapi.json",
    "GUIDE": contracts / "docs.md",
    "AGENT_SKILL": contracts / "SKILL.md",
    "EDITOR_HTML": web / "editor.html",
    "EDITOR_JS": web / "host.js",
    "EDITOR_CSS": web / "style.css",
    "BROWSER_MODULE": root / "site/wasm.generated.ts",
}
source = ["namespace finder"]
for key, path in assets.items():
    content = path.read_text()
    if path.suffix == ".json":
        content = json.dumps(json.loads(content), ensure_ascii=False, separators=(",", ":"))
    if '"####' in content:
        raise ValueError(f"Unexpected raw string delimiter in {path}")
    source.append(f'const {key}: str = r####"{content}"####')
groups = {}
for n in range(128, 0x3000):
    letter = unicodedata.normalize("NFD", chr(n))[0]
    if letter != chr(n) and letter.isalpha() and chr(n).islower():
        groups.setdefault(ord(letter), []).append(str(n))
arms = [f"        {' | '.join(numbers)} => {base}," for base, numbers in groups.items()]
source.append("fn unaccent(c: u32) -> u32 {\n    match c {\n" + "\n".join(arms) + "\n        _ => c,\n    }\n}")
output = root / "native/assets.generated.blood"
text = "\n\n".join(source) + "\n"
if not output.exists() or output.read_text() != text:
    output.write_text(text)
