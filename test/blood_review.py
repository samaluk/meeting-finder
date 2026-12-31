"""Exercise the upgrade gate against committed proposals."""
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

CHECKER = Path(__file__).resolve().parents[1] / "scripts/blood-review.py"
TOOL = "src/search/engine/toolchain/mise"
SKILL = ".agents/skills/blood/.version"
REVIEW = "docs/blood-upgrades/example.json"


class Upgrade(unittest.TestCase):
    def write(self, path, text):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True).strip()

    def commit(self):
        self.git("add", ".")
        self.git("-c", "user.name=Test", "-c", "user.email=test@example.test",
                 "commit", "--allow-empty", "-qm", "proposal")
        return self.git("rev-parse", "HEAD")

    def upgrade(self, version, sha):
        self.write(TOOL + ".toml", f'[tools]\n"github:anomalyco/blood" = "{version}"')
        self.write(TOOL + ".lock", f'[[tools."github:anomalyco/blood"]]\nversion = "{version}"')
        self.write(SKILL, version)
        self.write("package.lock", "".join(
            f'LockedDep {{ name: "{name}" url: "https://github.com/anomalyco/blood.git" '
            f'commit: "{sha}" path: "pkg/{name}" }}' for name in ("http", "time")
        ) + 'LockedDep { name: "web" url: "https://github.com/anomalyco/blood-web.git" '
            f'commit: "{"d" * 40}" path: "pkg/web" }}')

    def setUp(self):
        self.enterContext(patch.dict(os.environ, {k: v for k, v in os.environ.items()
                                                  if not k.startswith("GIT_")}, clear=True))
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q")
        self.git("config", "core.hooksPath", "/dev/null")
        self.git("config", "commit.gpgsign", "false")
        self.write("web/assets/blood-dom.min.js", "runtime")
        self.upgrade("0.0.25", "a" * 40)
        self.base = self.commit()

    def run_gate(self, *args):
        self.commit()
        return subprocess.run(["python3", "-I", CHECKER, self.base, *args],
                              cwd=self.root, capture_output=True, text=True)

    def test_unrelated(self):
        self.write("native/main.blood", "changed")
        self.assertEqual(self.run_gate().returncode, 0)

    def test_existing_review_does_not_count(self):
        self.write(REVIEW, "{}")
        self.base = self.commit()
        self.upgrade("0.0.25", "b" * 40)
        self.assertIn("fresh", self.run_gate().stderr)

    def test_runtime(self):
        self.write("web/assets/blood-dom.min.js", "replacement")
        self.assertIn("fresh", self.run_gate().stderr)

    def test_manifest(self):
        self.write("native/package.blood", 'Dep { name: "http", source: .Git { '
                   'url: "https://github.com/anomalyco/blood.git", path: "pkg/http", rev: "other" } }')
        self.assertIn("Align", self.run_gate().stderr)

    def test_review(self):
        self.upgrade("0.0.28", "b" * 40)
        self.assertIn("fresh", self.run_gate().stderr)
        review = json.loads(self.run_gate("--template").stdout)
        self.assertEqual(len(review["releases"]), 3)
        for url, note in zip(sorted(review["releases"]), [
            "Check enum variants and capability declarations",
            "Measure in-process LLVM for Wasm builds",
            "Check the new TLS backend requirements",
        ], strict=True):
            review["releases"][url] = note
        for entry in review["reviews"].values():
            entry.update(features="Linux can compile Wasm in process",
                         workarounds="Keep stripping metadata for repeatable output",
                         decision="adopt", reason="Reduce rebuild time for editor changes",
                         proof="Compared stripped Wasm from two builds")

        def verify(message):
            self.write(REVIEW, json.dumps(review))
            result = self.run_gate()
            if message:
                self.assertIn(message, result.stderr)
            else:
                self.assertEqual(result.returncode, 0, result.stderr)

        verify(None)
        entry["decision"] = "defer"
        verify("Link")
        entry["follow_up"] = "https://github.com/samaluk/meeting-finder/issues/39"
        verify(None)
        entry["proof"] = "TODO add more evidence here"
        verify("proof")
        entry["proof"] = "Measured clean and incremental builds"
        pins = entry["pins"]
        self.assertEqual(set(pins), {"pkg/http", "pkg/time"})
        pair = pins.pop("pkg/time")
        verify("incomplete")
        pins["pkg/time"] = pair
        pair[1]["commit"] = "c" * 40
        verify("Stale")
        review["releases"].popitem()
        verify("intervening")


if __name__ == "__main__":
    unittest.main()
