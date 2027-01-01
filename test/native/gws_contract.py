import http.client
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

    def test_primary_and_directory(self):
        self.stub(
            {"memberships": [
                {"state": "JOINED", "member": {"type": "HUMAN", "name": "users/A@example.test"}},
                {"state": "JOINED", "member": {"type": "BOT", "name": "users/bot"}},
                {"state": "INVITED", "member": {"name": "users/later"}},
            ], "nextPageToken": "next"},
            {"memberships": [
                {"state": "JOINED", "groupMember": {"name": "groups/test"}},
                {"state": "JOINED", "member": {"name": "users/123"}},
            ]},
            {"groups": {"team@example.test": {"calendars": ["extra@example.test"]}}},
            {"responses": [{"person": {"resourceName": "people/123", "emailAddresses": [
                {"value": "b@example.test", "metadata": {"primary": True}}, {"value": "other@example.test"}
            ], "names": [{"displayName": "B"}]}}]},
            {"id": "A@example.test"},
        )
        result = self.run_cli("resolve", "-", data={
            "sources": [{"type": "chat_space", "ref": "https://chat.google.com/room/abc?ref=123"}],
            "groupAliases": {"groups/test": "team@example.test"},
            "participants": [{"id": "primary", "calendarIds": ["primary"]}],
            "overrides": [{"id": "primary", "weight": 9}],
        })
        self.assertEqual([p["id"] for p in result["participants"]],
                         ["a@example.test", "b@example.test", "extra@example.test"])
        self.assertEqual(result["participants"][0]["weight"], 9)
        self.assertEqual(result["participants"][1]["name"], "B")
        self.assertEqual([o["reason"] for o in result["sources"][0]["omitted"]], ["bot", "pending invitation"])
        self.assertEqual(len(self.calls()), 5)
        self.assertEqual(json.loads(self.calls()[0][-1])["parent"], "spaces/abc")
        self.assertEqual(json.loads(self.calls()[3][-1])["resourceNames"], ["people/123"])

    def test_contacts(self):
        groups = {"contactGroups": [{"name": "Work", "resourceName": "contactGroups/team"}]}
        group = {"memberResourceNames": ["people/abc"], "memberCount": 1}
        person = {"responses": [{"person": {
            "resourceName": "people/abc", "emailAddresses": [{"value": "A@example.test"}],
        }}]}
        for reference, replies in (("Work", [groups, group, person]), ("contactGroups/team", [group, person])):
            with self.subTest(reference=reference):
                self.stub(*replies)
                result = self.run_cli("resolve", "--contacts", reference)
                self.assertEqual(result["total"], 1)
                self.assertEqual(result["participants"][0]["id"], "a@example.test")
                calls = self.calls()
                self.assertEqual(len(calls), len(replies))
                self.assertEqual(calls[-2][:-1], ["people", "contactGroups", "get", "--params"])
                self.assertEqual(json.loads(calls[-2][-1]), {
                    "resourceName": "contactGroups/team", "maxMembers": 100, "groupFields": "name,memberCount",
                })
        for responses in (
            [groups, group | {"memberCount": 2}],
            [{"contactGroups": groups["contactGroups"] * 2}],
            [groups, group, {"responses": []}],
            [groups, group, {"responses": [{"person": {"resourceName": "people/abc",
                "emailAddresses": [{"value": "a"}, {"value": "b"}]}}]}],
        ):
            self.stub(*responses)
            err = self.run_cli("resolve", "--contacts", "Work", status=1)
            self.assertEqual(err["code"], "provider_response_invalid")

    def test_calendar_batching_and_coverage(self):
        query = {"timeZone": "UTC", "startDate": "2030-01-07", "endDate": "2030-01-07",
                 "bufferMinutes": 15, "durationMinutes": 60, "maxResults": 1,
                 "participants": [{"id": f"p{i}@example.test", "timeZone": "UTC"} for i in range(51)]}
        base = {"timeMin": "2030-01-06T23:45:00Z", "timeMax": "2030-01-08T00:15:00Z"}
        calendars = {p["id"]: {"busy": []} for p in query["participants"]}
        self.stub(base | {"calendars": calendars})
        result = self.run_cli("search", "-", data=query)
        self.assertEqual(result["candidates"][0]["availableCount"], 51)
        self.assertEqual(result["mode"], "live")
        batches = [json.loads(call[-1]) for call in self.calls()]
        self.assertEqual([len(b["items"]) for b in batches], [50, 1])
        for call, batch in zip(self.calls(), batches):
            self.assertEqual(call[:3], ["calendar", "freebusy", "query"])
            self.assertEqual(batch["timeMin"], base["timeMin"])
            self.assertEqual(batch["timeMax"], base["timeMax"])
        for patch in ({"timeMin": "2030-01-07T00:00:00Z"}, {"timeMax": "invalid"}):
            self.stub(base | {"calendars": calendars}, base | {"calendars": calendars} | patch)
            err = self.run_cli("search", "-", data=query, status=1)
            self.assertEqual(err["code"], "provider_response_invalid")

    def test_rejects_incomplete_expansions(self):
        for value in ({"errors": [{"reason": "accessNotConfigured"}], "calendars": ["a"]},
                      {"calendars": ["a", None]}, {"calendars": [""]}, {"calendars": []}):
            self.stub({"groups": {"team@example.test": value}})
            error = self.run_cli("resolve", "--group", "team@example.test", status=1)
            self.assertNotIn("participants", error)
            call, = self.calls()
            self.assertEqual(call[:3], ["calendar", "freebusy", "query"])
            self.assertEqual(json.loads(call[-1])["groupExpansionMax"], 100)
        for token in (42, {}, ""):
            self.stub({"spaces": [{"name": "spaces/partial"}], "nextPageToken": token})
            self.assertEqual(self.run_cli("sources", status=1)["category"], "provider")
        self.stub({"memberships": [{"state":"JOINED", "groupMember":{"name":"groups/no-alias"}}]})
        self.assertIn("groupAliases", self.run_cli("resolve", "--space", "abc", status=1)["detail"])

    def test_exact_continuity_and_offsets(self):
        query = {"timeZone": "UTC", "startDate": "2030-01-07", "endDate": "2030-01-07",
                 "durationMinutes": 60, "participantDefaults": {"timeZone": "UTC",
                  "workingHours": {"start": "09:00", "end": "10:00", "days":[1]}},
                 "participants": [{"id":"anchor"}, {"id":"partial","required":False,
                    "attendanceRule":{"type":"percentage","percent":50}}]}
        for start, end, expected in (("06:30:00", "07:00:00", True),
                                     ("06:29:59.999999999", "07:00:00", False),
                                     ("06:15:00", "06:45:00", False)):
            self.stub({"timeMin":"2030-01-07T00:00:00Z", "timeMax":"2030-01-08T00:00:00Z",
                       "calendars":{"anchor":{"busy":[]},"partial":{"busy":[
                         {"start":f"2030-01-07T{start}-03:00","end":f"2030-01-07T{end}-03:00"}]}}})
            result = self.run_cli("search", "-", data=query)
            candidate, = result["candidates"]
            self.assertEqual(candidate["participants"][1]["ruleSatisfied"], expected)
            self.assertEqual(candidate["score"], 100 if expected else 50)
        self.stub({})
        query["participants"][0]["attendanceRule"] = {"type":"start", "minutes":61}
        self.assertEqual(self.run_cli("search", "-", data=query, status=1)["code"], "invalid_search")
        self.assertEqual(self.calls(), [])

    def test_conservative_evidence(self):
        query = {"timeZone": "UTC", "startDate": "2030-01-07", "endDate": "2030-01-07",
                 "durationMinutes": 60, "maxResults": 1, "participantDefaults": {"timeZone": "UTC"},
                 "participants": [{"id": "host"}, {"id": "partial", "required": False},
                                  {"id": "guest", "required": False, "calendarIds": ["room", "missing"]}]}
        busy = {"start": "2030-01-07T09:15:00.123456789Z", "end": "2030-01-07T18:00:00Z"}
        self.stub({"timeMin": "2030-01-07T00:00:00Z", "timeMax": "2030-01-08T00:00:00Z",
                   "calendars": {"host": {"busy": []}, "partial": {"busy": [busy]},
                                 "room": {"busy": [busy, {}]}}})
        result = self.run_cli("search", "-", data=query)
        host, partial, guest = result["candidates"][0]["participants"]
        self.assertTrue(host["ruleSatisfied"])
        self.assertEqual(partial["availableIntervals"][0]["end"], busy["start"])
        self.assertEqual(guest["state"], "busy")
        self.assertEqual(guest["availableIntervals"], [])
        self.assertEqual(len(result["calendarsWithErrors"]), 2)

    def assert_gone(self):
        pid = int((self.root / "pid").read_text())
        with self.assertRaises(ProcessLookupError):
            os.kill(pid, 0)

    def server(self):
        proc = subprocess.Popen([CLI, "serve", "--port", "0"], env=self.env,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        def shutdown():
            proc.terminate()
            proc.communicate(timeout=3)
        self.addCleanup(shutdown)
        self.assertTrue(select.select([proc.stderr], [], [], 3)[0])
        port = int(proc.stderr.readline().rsplit(b":", 1)[-1])
        return proc, port

    def test_live_api(self):
        self.stub({"spaces": []}, {"_fake": "malformed"})
        _, port = self.server()
        for path, status, mode in (
            ("/api/v1/config", 200, "live"),
            ("/api/sources?kind=chat_space&mode=demo", 200, "demo"),
            ("/api/sources?kind=chat%5Fspace&%6Dode=d%65mo", 200, "demo"),
            ("/api/sources?kind=chat_space&%6Dode=demo", 200, "demo"),
            ("/api/sources?kind=chat_space&mode=demo=live", 400, None),
            ("/api/sources?kind=chat_space&mode=%FF", 400, None),
            ("/api/sources?kind=chat_space&mode=no", 400, None),
            ("/api/v1/sources?kind=chat_space", 200, "live"),
            ("/api/v1/sources?kind=chat_space", 502, None),
        ):
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
            self.addCleanup(conn.close)
            conn.request("GET", path)
            response = conn.getresponse()
            data = json.loads(response.read())
            self.assertEqual(response.status, status, data)
            self.assertEqual(data.get("mode"), mode)
        self.assertEqual(len(self.calls()), 2)
        self.stub({"id": "a@example.test"}, {"id": "b@example.test"})
        for expected in ("a@example.test", "b@example.test"):
            conn.request("POST", "/api/resolve?mode=demo",
                         json.dumps({"mode": "live", "request": {"participants": [{"id": "primary"}]}}),
                         {"Content-Type": "application/json"})
            doc = json.loads(conn.getresponse().read())
            self.assertEqual(doc["participants"][0]["id"], expected)

    def test_disconnect_and_shutdown(self):
        self.stub({"_fake": "hold"})
        self.env["MEETING_FINDER_GWS_TIMEOUT_MS"] = "60000"
        os.mkfifo(self.root / "pid")
        fd = os.open(self.root / "pid", os.O_RDWR | os.O_NONBLOCK)
        self.addCleanup(os.close, fd)
        proc, port = self.server()
        for stop in (False, True):
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
            self.addCleanup(conn.close)
            conn.request("GET", "/api/sources?kind=chat_space")
            self.assertTrue(select.select([fd], [], [], 3)[0])
            pid = int(os.read(fd, 20))
            if stop:
                proc.terminate()
                self.assertEqual(proc.wait(timeout=2), 0)
            else:
                conn.close()
                conn.request("GET", "/api/v1/config")
                self.assertEqual(json.loads(conn.getresponse().read())["mode"], "live")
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
