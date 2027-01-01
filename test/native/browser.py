"""Run the browser event contract against the exact module shipped to Chromium."""

import base64
import json
import subprocess
import sys
from pathlib import Path

import wasmtime

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CLI = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "dist/meeting-finder").resolve()
bundle = (ROOT / "web/assets/wasm.generated.js").read_text()
engine = wasmtime.Engine()
module = wasmtime.Module(engine, base64.b64decode(bundle.split('"')[1], validate=True))
assert not module.imports
assert "bw_call" in {export.name for export in module.exports}

def fixture(name):
    return json.loads((HERE / name).read_text())


class Session:
    def __init__(self, entry):
        self.entry = entry
        self.model = {}

    def send(self, kind, value="", index=0, revision=None):
        event = dict(
            model=self.model,
            action=dict(kind=kind, value=value, index=index),
            revision=self.model.get("revision", 0) if revision is None else revision,
        )
        data = json.dumps(event, ensure_ascii=False).encode()
        with wasmtime.Store(engine) as store:
            api = wasmtime.Instance(store, module, []).exports(store)
            api["__wasm_call_ctors"](store)
            ptr = api["blood_alloc"](store, len(data), 16)
            api["memory"].write(store, data, ptr)
            cap = 256 * 1024
            while True:
                out = api["blood_alloc"](store, cap, 16)
                size = api[self.entry](store, ptr, len(data), out, cap)
                assert size
                if size <= cap:
                    break
                cap = size
            page = json.loads(api["memory"].read(store, out, out + size))
        self.model = page["model"]
        return page


site = Session("finder_site")
for preset in ["required", "optional", "partial"]:
    assert site.send("preset", preset)["result"] == fixture(f"site/{preset}.json")
assert site.send("init")["result"] == fixture("site/partial.json")
result = site.send("required", "false")
assert not result["effect"]["path"]
assert result["result"]["audience"]["requiredCount"] == 1
assert not result["result"]["audience"]["participants"][0]["required"]
empty = site.send("required", "false", 1)["html"]
assert "Choose at least one required person" in empty and "data-action='candidate'" not in empty
assert site.send("copy")["effect"]["copy"] == "install-commands"

editor = Session("finder_editor")
send = editor.send


def respond(page):
    effect = page["effect"]
    body = json.loads(effect["body"])
    assert body["mode"] == "demo"
    reply = subprocess.check_output(
        [CLI, effect["path"].split("/")[-1], "--demo", "-"],
        input=json.dumps(body["request"]).encode(),
        timeout=15,
    )
    return send("response", reply.decode())


def download():
    return json.loads(send("download")["effect"]["download"])


def request(kind):
    return json.loads(send(kind)["effect"]["body"])["request"]


assert send("init")["effect"]["path"] == "/api/v1/config"
team = fixture("requests/team.json")
config = send("response", json.dumps(dict(mode="demo", request=team)))
assert config["effect"]["path"] == "/api/v1/resolve"
assert not respond(config)["effect"]["path"]
assert len(editor.model["people"]) == 21 and not send("copy")["effect"]["copy"]
assert not request("search").get("sources")
revision = editor.model["revision"]
send("duration", "45")
send("response", json.dumps(fixture("expected/team.json")), revision=revision)
assert not editor.model["results"] and not send("copy")["effect"]["copy"]
send("filter", "Person 20")
send("all", "false")
assert not any(p["required"] for p in editor.model["people"])
for key, value in [("required", "true"), ("rule", "start"), ("amount", "10"), ("weight", "8")]:
    send(key, value, 1)
snapshot = download()
person = snapshot["participants"][1]
assert person["attendanceRule"]["minutes"] == 10 and person["weight"] == 8 and not person.get("memberships")
send("snapshot", json.dumps(snapshot))
respond(send("import"))
assert download() == snapshot
send("maxResults", "3")
found = respond(send("search"))["html"]
assert "Simulated proposal" in found and "First 10 minutes" in found
assert not send("copy", index=999)["effect"]["copy"]
assert not send("copy", revision=revision)["effect"]["copy"]
first = send("copy")
assert first["effect"]["copy"] == "proposal-0" and not first["html"]
retry = send("copy", index=1)
assert retry["effect"]["copy"] == "proposal-1"
assert not send("error", revision=revision)["html"]
assert send("copySucceeded", index=first["model"]["clipboard"]["attempt"])["effect"]["feedback"] is None
attempt = retry["model"]["clipboard"]["attempt"]
assert send("copyFailed", index=attempt)["effect"]["feedback"]["fallback"] == "proposal-1"
assert send("copySucceeded", index=attempt)["effect"]["feedback"] is None
attempt = send("copy")["model"]["clipboard"]["attempt"]
revision = send("search")["model"]["revision"]
assert not send("copy")["effect"]["copy"]
assert send("copyFailed", index=attempt)["effect"]["feedback"] is None
assert "value='p2@example.test,'" in send("calendars", "p2@example.test,", 1)["html"]
send("response", json.dumps(fixture("expected/team.json")), revision=revision)
assert not editor.model["results"]
send("calendars", "p2@example.test; work@example.test, spare@example.test", 1)
send("days", "1,x", 1)
assert not send("search")["effect"]["path"]
assert "Invalid working days" in send("download")["html"]
send("days", "1,3,5", 1)
send("remove")
person = download()["participants"][0]
assert person["id"] == "p2@example.test"
assert person["calendarIds"] == ["p2@example.test", "work@example.test", "spare@example.test"]
assert person["workingHours"]["days"] == [1, 3, 5]
assert request("resolve")["participants"][0] == person
send("draft", "a@example.test; b@example.test, a@example.test")
send("addSource")
assert len(editor.model["rules"]["sources"]) == 2
assert not send("search")["effect"]["path"]
send("snapshot", json.dumps(team))
assert "Include participants and no sources" in send("import")["html"]
send("step", "30")
send("minimum", "2")
send("buffer", "25")
send("snapshot", json.dumps(fixture("requests/blocked.json")))
respond(send("import"))
imported = download()
assert [imported[k] for k in ("stepMinutes", "minAttendance", "bufferMinutes", "maxResults")] == [15, 1, 0, 2]
blocked = respond(send("search"))["html"]
assert "Blocked alternatives" in blocked and "Copy proposal" not in blocked and "id='proposal-" not in blocked
assert not send("copy")["effect"]["copy"]
send("calendars", "early@example.testx")
send("calendars", "early@example.test")
send("id", "")
send("id", "new@example.test")
send("calendars", "custom@example.test", 1)
send("id", "custom@example.test", 1)
send("id", "renamed@example.test", 1)
renamed = request("search")


def calendars(payload):
    return [p["calendarIds"] for p in payload["participants"]]


assert calendars(renamed) == [["new@example.test"], ["custom@example.test"]]
send("snapshot", json.dumps(renamed))
respond(send("import"))
send("id", "custom@example.test", 1)
send("id", "after-import@example.test", 1)
send("add")
send("id", "added@example.test", 2)
assert calendars(download()) == [["new@example.test"], ["custom@example.test"], ["added@example.test"]]
send("calendars", "after-import@example.test", 1)
send("id", "reset@example.test", 1)
send("calendars", "")
send("id", "")
send("id", "empty@example.test")
send("calendars", "partial,", 2)
send("id", "partial", 2)
assert "value='partial,'" in send("id", "finished@example.test", 2)["html"]
assert calendars(download()) == [[], ["reset@example.test"], ["partial"]]
people = [dict(id=f"id{i}", name="Café <img src=x>") for i in range(100)]
send("snapshot", json.dumps(dict(participants=people)))
large = respond(send("import"))["html"]
assert len(editor.model["people"]) == large.count("class='person'") == 100 and "<img" not in large
assert send("filter", "cafe")["html"].count("class='person'") == 100
print("Wasm editor and static demo contracts passed")
