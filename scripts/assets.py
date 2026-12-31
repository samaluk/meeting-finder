"""Bundle the public contracts and local editor into the native executable."""
import json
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
    "EDITOR_JS": web / "assets/blood-core.min.js",
    "HOST_JS": web / "assets/blood-host.min.js",
    "NET_JS": web / "assets/blood-net.min.js",
    "EDITOR_ENTRY": web / "assets/bridge.js",
    "EDITOR_CSS": web / "assets/style.css",
    "BROWSER_MODULE": web / "assets/wasm.generated.js",
}
source = ["namespace finder"]
for key, path in assets.items():
    content = path.read_text()
    if path.suffix == ".json":
        content = json.dumps(json.loads(content), ensure_ascii=False, separators=(",", ":"))
    if '"####' in content:
        raise ValueError(f"Unexpected raw string delimiter in {path}")
    source.append(f'const {key}: str = r####"{content}"####')
output = root / "native/assets.generated.blood"
text = "\n\n".join(source) + "\n"
if not output.exists() or output.read_text() != text:
    output.write_text(text)
