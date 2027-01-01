"""Exercise the real loopback server and a CSP-constrained static origin in Chromium."""

import json
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SITE = ROOT / "dist/site"
ORIGIN = "https://meeting.example.test"
CSP = json.loads((ROOT / "vercel.json").read_text())["headers"][0]["headers"][0]["value"]
assert "connect-src 'none'" in CSP


def clipboard(page, seed=None):
    scratch = page.context.new_page()
    scratch.set_content("<textarea></textarea>")
    box = scratch.locator("textarea")
    if seed is not None:
        box.fill(seed)
        box.press("Control+a")
        box.press("Control+c")
    box.fill("")
    box.press("Control+v")
    value = box.input_value()
    scratch.close()
    page.bring_to_front()
    if seed is not None:
        assert value == seed
    return value


def manual(page, field, text):
    expect(field).to_be_focused()
    expect(field).to_have_attribute("readonly", "")
    expect(field).to_have_value(text)
    bounds = field.bounding_box()
    assert bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= page.viewport_size["width"]
    field.press("Control+a")
    field.press("Control+c")
    assert clipboard(page) == text


def check_copy(page, button, text, success):
    context = page.context
    status = page.get_by_role("status")
    fallback = page.locator("textarea[readonly]:visible")
    context.clear_permissions()
    context.grant_permissions(["clipboard-read"])
    clipboard(page, "before manual copy")
    button.press("Enter")
    expect(status).to_contain_text("Clipboard unavailable")
    expect(button).to_be_focused()
    page.keyboard.press("Tab")
    manual(page, fallback, text)
    context.clear_permissions()
    context.grant_permissions(["clipboard-read", "clipboard-write"])
    button.press("Enter")
    expect(status).to_have_text(success)
    expect(button).to_be_focused()
    expect(fallback).to_have_count(0)
    assert clipboard(page) == text


def delayed_copy(page, first, second):
    page.evaluate("""() => {
        window.writes = [];
        navigator.clipboard.writeText = text => new Promise((resolve, reject) => {
            writes.push({text, resolve, reject});
        });
    }""")
    first.click()
    second.click()
    assert page.evaluate("writes.map(w => w.text)") == [
        page.locator(f"#proposal-{i}").text_content() for i in range(2)
    ]
    page.evaluate("writes[1].resolve()")
    expect(page.get_by_role("status")).to_have_text("Proposal copied")
    page.evaluate("""() => {
        writes[0].reject(new Error("delayed denial"));
        delete navigator.clipboard.writeText;
        delete window.writes;
    }""")
    expect(page.get_by_role("status")).to_have_text("Proposal copied")
    expect(page.locator("textarea[readonly]:visible")).to_have_count(0)


def check_santiago(option):
    for kind, style in {
        "day": dict(month="short", day="numeric", weekday="short"),
        "clock": dict(timeStyle="short"),
        "both": dict(dateStyle="medium", timeStyle="short"),
    }.items():
        time = option.locator(f"time[data-format={kind}]").first
        expected = time.evaluate("""(el, style) => new Intl.DateTimeFormat(undefined, {
            timeZone: "America/Santiago", ...style
        }).format(new Date(el.dateTime))""", style)
        assert time.text_content() == expected, (kind, time.text_content(), expected)


def edit_policy(page, name, next_action):
    weight = page.get_by_role("spinbutton", name="Weight for " + name, exact=True)
    weight.press("Control+a")
    weight.press("Backspace")
    expect(weight).to_have_value("")
    for key in "10":
        page.keyboard.press(key)
        expect(weight).to_be_focused()
    page.keyboard.press("Tab")
    expect(weight).to_have_value("10")
    expect(page.locator(f'[data-action="{next_action}"][data-index="0"]')).to_be_focused()
    required = page.get_by_role("checkbox", name="Required " + name, exact=True)
    checked = required.is_checked()
    required.press("Space")
    expect(required).to_be_checked(checked=not checked)
    expect(required).to_be_focused()
    required.press("Space")
    expect(required).to_be_checked(checked=checked)
    rule = page.get_by_role("combobox", name="Attendance rule for " + name, exact=True)
    rule.press("ArrowDown")
    expect(rule).to_have_value("start")
    expect(rule).to_be_focused()


def static(page):
    blocked = set()
    unexpected = []

    def serve(route):
        url = urlparse(route.request.url)
        if not route.request.url.startswith(ORIGIN + "/") or route.request.resource_type in ("fetch", "xhr"):
            unexpected.append(url.path)
            return route.abort()
        if url.path in blocked:
            return route.abort("blockedbyclient")
        path = SITE / (url.path.lstrip("/") or "index.html")
        assert path.resolve().is_relative_to(SITE)
        route.fulfill(path=path, headers={"Content-Security-Policy": CSP})

    page.route("**/*", serve)
    page.goto(ORIGIN)
    summary = page.locator("#summary")
    expect(summary).to_contain_text("85.7%")
    expect(page.locator("[data-slot]")).to_have_count(72)
    commands = page.locator("#install-commands").text_content()
    assert commands.splitlines() == [
        "git clone https://github.com/samaluk/meeting-finder.git",
        "cd meeting-finder",
        "scripts/engine.sh install",
        '"$HOME/.local/bin/meeting-finder" serve --demo --port 4310',
    ]
    button = page.locator("#copy-install")
    check_copy(page, button, commands, "Commands copied")
    edit_policy(page, "Alex", "rule")
    expect(summary).to_contain_text("90.5%")
    page.get_by_role("button", name="Everyone required").press("Enter")
    expect(summary).to_contain_text("Blocked alternative")
    second = page.locator("#candidates button").nth(1)
    second.press("Enter")
    expect(second).to_have_attribute("aria-pressed", "true")
    expect(second).to_be_focused()
    page.locator("[data-action=preset][value=optional]").click()
    expect(summary).to_contain_text("42.9%")
    page.locator("[data-action=weight]").first.fill("7")
    page.locator("[data-action=rule]").nth(2).select_option("start")
    expect(page.locator("[data-action=weight]").first).to_have_value("7")
    for i in [0, 1]:
        page.get_by_role("checkbox", name="Required ").nth(i).uncheck()
    expect(summary).to_contain_text("at least one required")
    page.get_by_role("checkbox", name="Required ").first.check()
    expect(summary).to_contain_text("coverage")
    for asset in ["wasm.generated.js", "bridge.js", "blood-core.min.js", "blood-host.min.js"]:
        blocked.add("/assets/" + asset)
        with page.expect_event("requestfailed", predicate=lambda r: r.url.endswith(asset)):
            page.reload()
        if asset.startswith("wasm"):
            expect(summary).to_contain_text("could not run")
        expect(button).to_be_disabled()
        expect(page.get_by_role("status")).to_contain_text("Select and copy")
        clipboard(page, "before blocked copy")
        page.get_by_role("link", name="Setup guide").focus()
        page.keyboard.press("Tab")
        manual(page, page.get_by_role("textbox", name="Installation commands"), commands)
        blocked.clear()
    page.reload()
    expect(button).to_be_enabled()
    expect(page.locator("#copy-status")).to_be_empty()
    assert not unexpected, unexpected


def editor(page, origin):
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin + "/") else r.abort())
    page.goto(origin)
    rows = page.locator(".person")
    options = page.locator(".option")

    def action(key, index=0):
        return page.locator(f"[data-action={key}]").nth(index)

    def snapshot():
        with page.expect_download() as download:
            action("download").click()
        assert download.value.suggested_filename == "meeting-finder.snapshot.json"
        return json.loads(download.value.path().read_text())

    def load(data, count):
        action("snapshot").fill(json.dumps(data))
        action("import").click()
        expect(rows).to_have_count(count)

    expect(rows).to_have_count(21)
    expect(options).to_have_count(0)
    pending = []
    search_url = origin + "/api/v1/search"
    action("duration").fill("4")
    with page.expect_response(search_url) as invalid:
        action("search").click()
    assert invalid.value.status == 400
    expect(page.get_by_role("alert")).to_contain_text("durationMinutes — Use 5 to 480 minutes")
    action("duration").fill("60")
    expect(page.get_by_role("alert")).to_have_count(0)
    page.route(search_url, lambda route: pending.append(route), times=1)
    with page.expect_request(search_url):
        action("search").click()
    expect(action("search")).to_be_disabled()
    with page.expect_event("requestfailed", predicate=lambda r: r.url == search_url) as failed:
        action("maxResults").fill("3")
    assert pending and "ABORTED" in failed.value.failure
    pending.pop().abort()
    expect(options).to_have_count(0)
    expect(action("search")).to_be_enabled()
    edit_policy(page, "p1@example.test", "remove")
    action("search").press("Enter")
    expect(options.first).to_be_visible()
    expect(page.locator(".option[open]")).to_have_count(0)
    for i in [0, 1]:
        options.nth(i).locator("summary").press("Enter")
    expect(options.first.locator(".option-meta")).to_contain_text("Weight 39 of 39")
    check_santiago(options.first)
    text = page.locator("#proposal-0").text_content()
    assert text.startswith("Simulated proposal") and "2030-01-07T" not in text
    assert "2030" in text and "(America/Santiago)\nAttendance " in text
    assert "Required\n" in text and "Optional\n" in text and "Conflicts: " in text
    assert text.endswith("No event, invitation, or message was sent.")
    check_copy(page, action("copy"), text, "Proposal copied")
    second = page.locator("#proposal-1").text_content()
    assert second != text
    action("copy", 1).press("Enter")
    assert clipboard(page) == second
    expect(page.locator(".option[open]")).to_have_count(2)
    delayed_copy(page, action("copy"), action("copy", 1))
    ime = page.context.new_cdp_session(page)
    action("filter").focus()
    ime.send("Input.imeSetComposition", dict(text="Person 2", selectionStart=8, selectionEnd=8))
    action("copy").dispatch_event("click")
    expect(page.get_by_role("status")).to_have_text("Proposal copied")
    expect(action("filter")).to_be_focused()
    expect(rows).to_have_count(21)
    ime.send("Input.insertText", dict(text="Person 20"))
    ime.detach()
    expect(action("filter")).to_have_value("Person 20")
    expect(rows).to_have_count(1)
    action("filter").fill("")
    expect(page.get_by_role("status")).to_be_empty()
    action("weight").press("ArrowDown")
    expect(options).to_have_count(0)
    page.reload()
    expect(rows).to_have_count(21)
    for i in range(3):
        page.locator(f"#person-{i} summary").click()
    person = action("id")
    action("calendars").fill("p@example.test")
    person.press("Home")
    person.press("ArrowRight")
    person.press("Delete")
    expect(person).to_have_value("p@example.test")
    page.keyboard.type("0")
    expect(person).to_have_value("p0@example.test")
    calendars = action("calendars", 1)
    calendars.press("End")
    page.keyboard.type("x")
    expect(calendars).to_have_value("p2@example.testx")
    page.keyboard.press("Backspace")
    expect(calendars).to_have_value("p2@example.test")
    action("id", 1).fill("new@example.test")
    action("calendars", 2).fill("p3@example.test; other@example.test")
    action("id", 2).fill("third@example.test")
    action("days").select_text()
    page.keyboard.type("1,3,5")
    with page.expect_request(origin + "/api/v1/search") as req:
        action("search").click()
    posted = req.value.post_data_json["request"]
    expect(options.first).to_be_visible()
    page.locator("#snapshot summary").click()
    expected = [
        ["p@example.test"],
        ["new@example.test"],
        ["p3@example.test", "other@example.test"],
        ["p4@example.test"],
    ]
    for payload in [posted, snapshot()]:
        assert [p["calendarIds"] for p in payload["participants"][:4]] == expected
        assert payload["participants"][0]["workingHours"]["days"] == [1, 3, 5]
    for i, ids in enumerate(expected):
        expect(action("calendars", i)).to_have_value("; ".join(ids))
    action("filter").fill("Person 20")
    expect(rows).to_have_count(1)
    page.get_by_text("All optional", exact=True).click()
    expect(options).to_have_count(0)
    action("filter").fill("")
    expect(rows.get_by_role("checkbox", checked=True)).to_have_count(0)
    required = rows.first.get_by_role("checkbox")
    required.check()
    page.get_by_text("All optional", exact=True).click()
    expect(required).not_to_be_checked()
    required.check()
    action("rule").select_option("percentage")
    action("amount").fill("75")
    if not action("start").is_visible():
        page.locator("#person-0 summary").click()
    action("start").fill("10:00")
    clipboard(page, "p1@example.test; pasted@example.test")
    action("calendars").select_text()
    page.keyboard.press("Control+v")
    saved = snapshot()
    assert len(saved["participants"]) == 21 and "sources" not in saved
    person = saved["participants"][0]
    assert person["attendanceRule"]["percent"] == 75
    assert person["workingHours"]["start"] == "10:00"
    assert person["calendarIds"] == ["p1@example.test", "pasted@example.test"]
    blocked = json.loads((HERE / "requests/blocked.json").read_text())
    blocked["participants"][0]["name"] = "Álex <img src=x>"
    load(blocked, 2)
    action("filter").fill("alex")
    expect(rows).to_have_count(1)
    expect(page.locator("img")).to_have_count(0)
    action("search").click()
    expect(page.locator(".option.blocked").first).to_be_visible()
    expect(action("copy")).to_have_count(0)
    action("example").click()
    expect(rows).to_have_count(21)
    big = json.loads((HERE / "requests/team.json").read_text())
    del big["sources"], big["overrides"]
    big["participants"] = [dict(id=f"p{i}@example.test", required=i < 3) for i in range(100)]
    big["maxResults"] = 12
    load(big, 100)
    action("search").click()
    expect(options).to_have_count(12, timeout=15000)
    last = action("weight", 99)
    last.scroll_into_view_if_needed()
    last.focus()
    before = last.bounding_box()["y"]
    page.keyboard.press("ArrowUp")
    expect(last).to_be_focused()
    assert abs(last.bounding_box()["y"] - before) <= 1
    expect(options).to_have_count(0)
    action("filter").press_sequentially("p98")
    expect(rows).to_have_count(1)
    expect(action("filter")).to_have_value("p98")


def run():
    binary = sys.argv[1] if len(sys.argv) > 1 else ROOT / "dist/meeting-finder"
    with subprocess.Popen(
        [binary, "serve", "--port", "0", "--demo", "--config", HERE / "requests/team.json"],
        env={"HOME": "/nonexistent", "PATH": "/nonexistent"},
        stderr=subprocess.PIPE,
    ) as server:
        try:
            origin = server.stderr.readline().decode().split()[-1]
            assert origin.startswith("http://127.0.0.1:")
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
                for width in (1366, 390):
                    for journey in (editor, static):
                        context = browser.new_context(
                            viewport=dict(width=width, height=850),
                            locale="es-CL" if width == 390 else "en-US",
                            timezone_id="America/Santiago",
                        )
                        page = context.new_page()
                        errors = []
                        page.on("pageerror", lambda e: errors.append(str(e)))
                        page.on(
                            "console",
                            lambda message: (
                                errors.append(message.text)
                                if message.type == "error" and "ERR_BLOCKED_BY_CLIENT" not in message.text
                                and not (message.location["url"] == origin + "/api/v1/search"
                                         and "Failed to load resource" in message.text and "400" in message.text)
                                else None
                            ),
                        )
                        page.set_default_timeout(8000)
                        if journey == editor:
                            editor(page, origin)
                        else:
                            static(page)
                        assert not errors, errors
                        context.close()
                        print(journey.__name__, width, "passed", flush=True)
                browser.close()
        finally:
            server.terminate()


if __name__ == "__main__":
    run()
