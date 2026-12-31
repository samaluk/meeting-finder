"""Keep the reviewed browser adapter isolated from application dependencies."""

import hashlib
import subprocess
from pathlib import Path

sources = subprocess.check_output(["git", "ls-files", "-co", "--exclude-standard", "-z"]).decode().split("\0")
scripts = {
    name
    for name in sources
    if Path(name).suffix in {".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"}
}
assets = Path("web/assets")
runtime = {
    "blood-core.min.js": "2c0a00ee6a3f3695aa7b36c3e1000d75cac069d61520dba8e71e1348d3864971",
    "blood-host.min.js": "92b47b098b684803b1031bee98939d07d0e57a6373bbe341d3253f6c35ca7356",
    "blood-net.min.js": "fbf1ab349b114d8d9609e6c7aa94fc47b88b50791088cc6ad7bd56c23274a18a",
}
allowed = {str(assets / name) for name in ("bridge.js", *runtime, "wasm.generated.js")}
if scripts != allowed:
    raise SystemExit(f"Unexpected browser source changes: {scripts ^ allowed}")
for name, digest in runtime.items():
    if hashlib.sha256((assets / name).read_bytes()).hexdigest() != digest:
        raise SystemExit(f"Expected unmodified {name} from blood-web at 6c5bf35")
bridge = (assets / "bridge.js").read_text()
if len(bridge.splitlines()) > 59 or "fetch(" in bridge or "innerHTML" in bridge:
    raise SystemExit("Keep application behavior, HTTP and rendering in Blood")
