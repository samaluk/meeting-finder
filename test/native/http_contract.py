import http.client
import json
import pathlib
import select
import subprocess
import sys
import unittest
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent
CLI = sys.argv[1:] or [str(ROOT.parents[1] / "dist/meeting-finder")]


class LocalAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = subprocess.Popen(
            [*CLI, "serve", "--demo", "--port", "0",
             "--proxy-origin", "https://finder.example.test:8443",
             "--config", str(ROOT / "requests/team.json")],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        )
        cls.addClassCleanup(cls.stop)
        if not select.select([cls.server.stderr], [], [], 10)[0]:
            raise TimeoutError("Local server did not announce a listening address")
        line = cls.server.stderr.readline()
        if "listening on " not in line:
            raise RuntimeError(line or cls.server.poll())
        cls.port = urllib.parse.urlparse(line.split()[-1]).port

    @classmethod
    def stop(cls):
        cls.server.terminate()
        try:
            cls.server.wait(timeout=8)
        except subprocess.TimeoutExpired:
            cls.server.kill()
            cls.server.wait()
            raise
        finally:
            cls.server.stdout.close()
            cls.server.stderr.close()

    def request(self, method, route, status=200, body=None, headers=None, mime=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request(method, route, body, headers or {})
            response = conn.getresponse()
            data = response.read()
            self.assertEqual(response.status, status, data[:300])
            self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            self.assertEqual(response.getheader("X-Frame-Options"), "DENY")
            if status >= 400:
                self.assertEqual(response.headers.get_content_type(), "application/problem+json", data[:200])
                if status == 405:
                    self.assertEqual(response.getheader("Allow"), "POST" if route.endswith("/search") else "GET")
            if method == "HEAD":
                return self.assertEqual(data, b"")
            if mime:
                self.assertEqual(response.headers.get_content_type(), mime)
                return data.decode()
            return json.loads(data)
        finally:
            conn.close()

    def test_contract(self):
        for name in ("weighted", "gap", "blocked", "fold", "team", "zones"):
            path = ROOT / "requests" / f"{name}.json"
            expected = json.loads((ROOT / "expected" / path.name).read_text())
            for route, body in (
                ("/api/v1/search", json.dumps({"mode": "demo", "request": json.loads(path.read_text())})),
                ("/api/search", path.read_bytes()),
            ):
                with self.subTest(case=name, route=route):
                    actual = self.request("POST", route, body=body, headers={"Content-Type": "application/json"})
                    actual.pop("searchedAt")
                    self.assertEqual(actual, expected)

    def test_sources(self):
        result = self.request("GET", "/api/v1/sources?kind=contact_group&mode=demo")
        self.assertEqual(set(result), {"sources", "mode"})
        self.assertEqual(result["sources"][0]["id"], "demo-label")
        config = self.request("GET", "/api/v1/config")
        resolution = self.request("POST", "/api/resolve", body=json.dumps(config),
                                  headers={"Content-Type": "application/json"})
        self.assertEqual(resolution["total"], 21)

    def test_agent_workflow(self):
        contracts = ROOT.parents[1] / "contracts"
        def command(name):
            return json.loads(subprocess.check_output([*CLI, name], timeout=10))
        caps = command("capabilities")
        self.assertEqual(caps, json.loads((contracts / "capabilities.json").read_text()))
        self.assertEqual(self.request("GET", "/.well-known/api-catalog")["endpoints"], caps["discovery"])
        self.assertEqual(command("schema"), self.request("GET", "/schema.json"))
        for name in ("schema.json", "openapi.json"):
            self.assertEqual(self.request("GET", "/" + name), json.loads((contracts / name).read_text()))
        skill = self.request("GET", "/.well-known/agent-skills/index.json")["skills"][0]
        self.assertEqual(self.request("GET", skill["path"], mime="text/markdown"), (contracts / "SKILL.md").read_text())
        for path in ("/", "/docs", "/llms.txt"):
            content = self.request("GET", path, headers={"Accept": "text/markdown"},
                                   mime="text/plain" if path.endswith(".txt") else "text/markdown")
            self.assertEqual(content, (contracts / "docs.md").read_text())
        self.assertIn("Meeting Finder", self.request("GET", "/", mime="text/html"))
        self.request("GET", "/assets/../schema.json", 404)

    def test_embedded_editor(self):
        module = self.request("GET", "/assets/editor.generated.js", mime="text/javascript")
        expected = ROOT.parents[1] / "web/assets/editor.generated.js"
        self.assertTrue(module.encode() == expected.read_bytes(), "Embedded editor differs from the web build")

    def test_private_proxy(self):
        for host in ("finder.example.test:8443", f"127.0.0.1:{self.port}"):
            headers = {"Host": host, "Origin": "https://finder.example.test:8443"}
            config = self.request("GET", "/api/v1/config", headers=headers)
            self.assertEqual(config["request"], json.loads((ROOT / "requests/team.json").read_text()))
        for host, origin in (
            ("elsewhere.example.test:8443", "https://finder.example.test:8443"),
            ("finder.example.test:8443", "http://finder.example.test:8443"),
            ("finder.example.test:8443", "https://finder.example.test"),
        ):
            self.request("GET", "/api/v1/config", 403, headers={"Host": host, "Origin": origin})

    def test_streamed_bodies(self):
        headers = {"Content-Type": "application/json"}
        result = self.request("POST", "/api/resolve", 200, [b'{"partici', b'pants":[{"id":"a"}]}'], headers)
        self.assertEqual(result["total"], 1)
        self.request("POST", "/api/search", 413, [b"x" * 65536, b"x" * 65537], headers)
        self.request("POST", "/api/search", 400, b'{"mode":null}', headers)

    def test_protocol(self):
        self.request("GET", "/api/search", 405)
        self.request("POST", "/api/v1/config", 405)
        self.request("HEAD", "/api/v1/config", 405)
        self.request("GET", "/unknown", 404)
        self.request("GET", "/api/v1/config", 403, headers={"Origin": "https://example.test"})
        self.request("GET", "/api/v1/config", 403, headers={"Host": "example.test"})
        self.request("POST", "/api/search", 415, body=b"{}")
        for status, body in ((413, b"x" * 131073), (400, b"{"), (400, b"{}")):
            self.request("POST", "/api/search", status, body, {"Content-Type": "application/json"})


if __name__ == "__main__":
    unittest.main(argv=sys.argv[:1])
