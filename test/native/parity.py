import datetime
import json
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent
CLI = sys.argv[1:] or ["bun", "src/main.ts"]


class DemoContract(unittest.TestCase):
    def execute(self, *args, data=b"", status=0):
        result = subprocess.run(
            [*CLI, *args], input=data, capture_output=True, timeout=15
        )
        self.assertEqual(result.returncode, status, result)
        return json.loads(result.stdout)

    def test_resolution(self):
        for name in ("weighted", "team"):
            with self.subTest(case=name):
                path = ROOT / "requests" / f"{name}.json"
                expected = json.loads((ROOT / "expected" / path.name).read_text())["audience"]
                expected["request"] = json.loads(path.read_text())
                expected["mode"] = "demo"
                self.assertEqual(expected, self.execute("resolve", "--demo", "--config", str(path)))

    def test_invalid(self):
        base = json.loads((ROOT / "requests" / "gap.json").read_text())
        for patch in (
            {"startDate": "2030-02-30"},
            {"timeZone": "../etc/passwd"},
            {"stepMinutes": 0},
            {"durationMinutes": 481},
            {"bufferMinutes": 121},
            {"minAttendance": 0},
            {"maxResults": 51},
            {"participants": [{"id": "a"}, {"id": "A"}]},
            {"participants": [{"id": "a", "calendarIds": []}]},
            {"participants": [{"id": "a", "weight": None}]},
            {"participants": [{"id": "a", "attendanceRule": {"type": "percentage", "percent": 101}}]},
            {"participantDefaults": {"workingHours": {"days": [1], "start": "09:00", "end": "08:00"}}},
            {"overrides": [{"id": "absent@example.test", "weight": 2}]},
            {"groupAliases": {"a": "first", " a ": "second"}},
        ):
            with self.subTest(patch=patch):
                data = json.dumps(base | patch).encode()
                err = self.execute("search", "--demo", "-", data=data, status=1)
                self.assertEqual(err["code"], "invalid_input")
                self.assertTrue(err["detail"] and err["resolution"])
        for data in (b"{", b" " * 131073):
            err = self.execute("resolve", "--demo", "-", data=data, status=1)
            self.assertEqual(err["code"], "invalid_input")

    def test_large_audience(self):
        people = [{"id": f"p{i}@example.test"} for i in range(100)]
        data = json.dumps({"participants": people}).encode()
        self.assertEqual(self.execute("resolve", "--demo", "-", data=data)["total"], 100)
        data = json.dumps({"participants": people, "sources": [{"type": "person", "ref": "extra"}]}).encode()
        self.assertEqual(self.execute("resolve", "--demo", "-", data=data, status=1)["code"], "invalid_input")

    def test_defaults_and_sources(self):
        config = self.execute("init", "--demo")
        self.assertEqual(config["bufferMinutes"], 10)
        self.assertEqual(config["timeZone"], "America/Santiago")
        self.assertEqual(self.execute("resolve", "--demo")["total"], 21)
        for kind, name in (("spaces", "spaces/example"), ("contacts", "demo-label")):
            sources = self.execute("sources", "--demo", kind)
            self.assertEqual(sources["mode"], "demo")
            self.assertEqual(sources["sources"][0]["id"], name)

    def test_flags(self):
        result = self.execute(
            "resolve", "--demo", "-", "--optional-person", "Ada",
            "--required", "ada=9", "--person", "ADA", "--optional", "ada=4",
            data=b"{}"
        )
        self.assertEqual([s["source"]["required"] for s in result["sources"]], [True, False])
        self.assertTrue(result["participants"][0]["required"])
        self.assertEqual(result["participants"][0]["weight"], 9)
        result = self.execute(
            "search", "--demo", "--config", str(ROOT / "requests" / "team.json"),
            "--max-results=2", "--duration", "45"
        )
        self.assertEqual(len(result["candidates"]), 2)
        self.assertEqual(result["audience"]["request"]["durationMinutes"], 45)

    def test_search(self):
        for path in sorted((ROOT / "requests").glob("*.json")):
            with self.subTest(case=path.stem):
                expected = json.loads((ROOT / "expected" / path.name).read_text())
                result = subprocess.run(
                    [*CLI, "search", "--demo", str(path)], capture_output=True, timeout=15
                )
                self.assertEqual(result.returncode, int("code" in expected), result)
                actual = json.loads(result.stdout)
                if "code" not in expected:
                    stamp = datetime.datetime.fromisoformat(actual.pop("searchedAt"))
                    self.assertEqual(stamp.tzinfo, datetime.timezone.utc)
                self.assertEqual(expected, actual)


if __name__ == "__main__":
    unittest.main(argv=sys.argv[:1])
