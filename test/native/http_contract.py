import http.client
import json
import pathlib
import subprocess
import sys
import unittest
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent
CLI = sys.argv[1:] or ["bun", "src/main.ts"]


class LocalAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = subprocess.Popen(
            [*CLI, "serve", "--demo", "--port", "0"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        )
        cls.addClassCleanup(cls.stop)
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

    def request(self, method, route, status=200, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request(method, route, body, headers or {})
            response = conn.getresponse()
            data = response.read()
            self.assertEqual(response.status, status, data[:300])
            self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
            if status >= 400:
                self.assertEqual(response.headers.get_content_type(), "application/problem+json", data[:200])
                if status == 405:
                    self.assertEqual(response.getheader("Allow"), "POST")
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
        self.assertEqual(result["sources"][0]["id"], "demo-label")
        config = self.request("GET", "/api/v1/config")
        resolution = self.request("POST", "/api/resolve", body=json.dumps(config),
                                  headers={"Content-Type": "application/json"})
        self.assertEqual(resolution["total"], 21)

    def test_protocol(self):
        self.request("GET", "/api/search", 405)
        self.request("GET", "/unknown", 404)
        self.request("GET", "/api/v1/config", 403, headers={"Origin": "https://example.test"})
        self.request("GET", "/api/v1/config", 403, headers={"Host": "example.test"})
        self.request("POST", "/api/search", 415, body=b"{}")
        for status, body in ((413, b"x" * 131073), (400, b"{"), (400, b"{}")):
            self.request("POST", "/api/search", status, body, {"Content-Type": "application/json"})


if __name__ == "__main__":
    unittest.main(argv=sys.argv[:1])
