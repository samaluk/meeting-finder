import json
import os
from pathlib import Path
import select
import signal
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
CLI = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "dist/meeting-finder"
FAKE = """
import json, os, sys, time
from pathlib import Path
directory = Path(__file__).parent
with (directory / "calls").open("a") as f:
    print(json.dumps(sys.argv[1:]), file=f)
calls = len((directory / "calls").read_text().splitlines())
responses = json.loads((directory / "responses").read_text())
reply = responses[min(calls - 1, len(responses) - 1)]
kind = reply.get("_fake")
if kind == "hold":
    (directory / "pid").write_text(str(os.getpid()))
    time.sleep(120)
elif kind == "stderr":
    sys.stderr.write("x" * (10 * 1024 * 1024 + 1))
elif kind == "stdout":
    sys.stdout.write("x" * (10 * 1024 * 1024 + 1))
elif kind == "both":
    sys.stderr.write("x" * 300000)
    sys.stdout.write(" " * 300000)
    print('{"spaces":[]}')
elif kind == "error":
    print(reply["message"], file=sys.stderr)
    sys.exit(reply.get("exit", 1))
elif kind == "malformed":
    print("{")
else:
    print(json.dumps(reply))
"""


class Provider(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.env = {
            "PATH": tmp.name, "HOME": tmp.name,
            "MEETING_FINDER_GWS_TIMEOUT_MS": "3000",
            "MEETING_FINDER_PROVIDER_RETRY_BASE_MS": "1",
        }
        stub = self.root / "gws"
        stub.write_text(f"#!{sys.executable}\n" + FAKE)
        stub.chmod(0o700)

    def stub(self, *replies):
        (self.root / "responses").write_text(json.dumps(replies))
        (self.root / "calls").write_text("")

    def calls(self):
        return [json.loads(line) for line in (self.root / "calls").read_text().splitlines()]

    def run_cli(self, *args, data=None, status=0):
        proc = subprocess.run(
            [CLI, *args], env=self.env, capture_output=True, timeout=10,
            input=json.dumps(data).encode() if data else b"",
        )
        self.assertEqual(proc.returncode, status, (proc.stderr[:300], proc.stdout[:300]))
        self.assertNotIn(b"private-at-example", proc.stdout + proc.stderr)
        return json.loads(proc.stdout)

    def test_pages_and_demo_isolation(self):
        self.stub(
            {"spaces": [{"name": "spaces/a", "displayName": "A"}], "nextPageToken": "n"},
            {"spaces": [{"name": "spaces/b"}]},
        )
        self.run_cli("sources", "spaces", "--demo")
        self.assertEqual(self.calls(), [])
        result = self.run_cli("sources", "spaces")
        self.assertEqual(result["mode"], "live")
        self.assertEqual([s["id"] for s in result["sources"]], ["spaces/a", "spaces/b"])
        first, second = self.calls()
        self.assertEqual(first[:-1], ["chat", "spaces", "list", "--params"])
        self.assertEqual(json.loads(second[-1]), {"pageToken": "n", "pageSize": 1000})
        self.stub({"spaces": [], "nextPageToken": "same"})
        err = self.run_cli("sources", "spaces", status=1)
        self.assertIn("repeated", err["detail"])
        self.assertEqual(len(self.calls()), 2)

    def test_output(self):
        self.stub({"_fake": "both"})
        self.assertEqual(self.run_cli("sources", "spaces")["sources"], [])
        for kind in ("stdout", "stderr", "malformed"):
            self.stub({"_fake": kind})
            result = self.run_cli("sources", "spaces", status=1)
            self.assertEqual(result["code"], "provider_response_invalid")
            if kind != "malformed":
                self.assertIn("10 MiB", result["detail"])

    def test_retry_and_privacy(self):
        transient = {"_fake": "error", "message": "503 private-at-example"}
        self.stub(transient, {"spaces": []})
        self.assertEqual(self.run_cli("sources", "spaces")["sources"], [])
        self.assertEqual(len(self.calls()), 2)
        for code in (401, 403, 429):
            self.stub({"_fake": "error", "message": f"{code} private-at-example"})
            result = self.run_cli("sources", status=1)
            self.assertEqual(result["code"], "provider_unavailable")
            self.assertEqual(len(self.calls()), 3 if code == 429 else 1)

    def assert_gone(self):
        pid = int((self.root / "pid").read_text())
        with self.assertRaises(ProcessLookupError):
            os.kill(pid, 0)

    def test_timeout(self):
        self.stub({"_fake": "hold"})
        self.env["MEETING_FINDER_GWS_TIMEOUT_MS"] = "500"
        err = self.run_cli("sources", status=1)
        self.assertIn("timed out", err["detail"])
        self.assert_gone()

    def test_interrupt(self):
        self.stub({"_fake": "hold"})
        os.mkfifo(self.root / "pid")
        fd = os.open(self.root / "pid", os.O_RDWR | os.O_NONBLOCK)
        self.addCleanup(os.close, fd)
        with subprocess.Popen([CLI, "sources"], env=self.env, stdout=subprocess.PIPE) as proc:
            self.assertTrue(select.select([fd], [], [], 3)[0])
            pid = int(os.read(fd, 20))
            proc.send_signal(signal.SIGINT)
            output, _ = proc.communicate(timeout=2)
            self.assertEqual(proc.returncode, 1)
            self.assertIn("cancelled", json.loads(output)["detail"])
            with self.assertRaises(ProcessLookupError):
                os.kill(pid, 0)


if __name__ == "__main__":
    unittest.main(argv=sys.argv[:1])
