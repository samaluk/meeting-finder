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
allowed = {str(assets / name) for name in ("bridge.js", "blood-dom.min.js", "wasm.generated.js")}
if scripts != allowed:
    raise SystemExit(f"Unexpected browser source changes: {scripts ^ allowed}")
runtime = (assets / "blood-dom.min.js").read_bytes()
if hashlib.sha256(runtime).hexdigest() != "2850379acfa1680484da9504560597295fb59ccc5eba82e822b81c76b53ad0de":
    raise SystemExit("Expected the unmodified blood-web runtime at 49f7dca")
bridge = (assets / "bridge.js").read_text()
if len(bridge.splitlines()) > 76 or "fetch(" in bridge or "innerHTML" in bridge:
    raise SystemExit("Keep application behavior, HTTP and rendering in Blood")
