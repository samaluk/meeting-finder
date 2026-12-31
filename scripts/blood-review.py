"""Check a proposed Git tree against its base, without importing or running either tree."""
import argparse
import hashlib
import json
import re
import subprocess
import tomllib

TOOLCHAIN = "src/search/engine/toolchain/mise"
TOOL = "github:anomalyco/blood"
UPSTREAM = "https://github.com/anomalyco/"
REVIEWS = "docs/blood-upgrades/"


def git(*args):
    return subprocess.check_output(["git", *args]).decode()


def pins(tree):
    def read(path):
        return git("show", f"{tree}:{path}")

    version = tomllib.loads(read(TOOLCHAIN + ".toml"))["tools"][TOOL]
    lock, = tomllib.loads(read(TOOLCHAIN + ".lock"))["tools"][TOOL]
    if lock["version"] != version or read(".agents/skills/blood/.version").strip() != version:
        raise SystemExit("Align the Blood compiler, mise lock and bundled skill")
    result = {
        "compiler": version,
        "distribution": hashlib.sha256(json.dumps(lock, sort_keys=True).encode()).hexdigest(),
        "skill": git("rev-parse", f"{tree}:.agents/skills/blood").strip(),
        "runtime": git("rev-parse", f"{tree}:web/assets/blood-dom.min.js").strip(),
    }
    packages = {}
    source = read("package.lock")
    for block in re.findall(r"\bLockedDep\s*\{([^{}]*)\}", source):
        fields = dict(re.findall(r'(\w+)\s*:\s*"([^"]*)"', block))
        name = fields.pop("name")
        packages[name] = fields
        result["pkg/" + name] = fields
    if not packages or len(packages) != source.count("LockedDep"):
        raise SystemExit("Expected unique LockedDep records in package.lock")
    for path in git("ls-tree", "-rz", "--name-only", tree).split("\0"):
        if not path.endswith("/package.blood") and path != "package.blood":
            continue
        manifest = read(path)
        deps = re.findall(r'\bDep\s*\{([^{}]*\.Git\s*\{[^{}]*\}[^{}]*)\}', manifest)
        if len(deps) != manifest.count(".Git"):
            raise SystemExit(f"Unrecognized Git dependency in {path}")
        for dep in deps:
            fields = dict(re.findall(r'(\w+)\s*:\s*"([^"]*)"', dep))
            package = packages[fields["name"]]
            if any(fields[k] != package[k] for k in ("url", "path")) or fields["rev"] != package["commit"]:
                raise SystemExit(f"Align {path} with package.lock for {fields['name']}")
    return result


def changes(old, new):
    groups = {}
    for key in sorted(old.keys() | new.keys()):
        before, after = old.get(key), new.get(key)
        if before == after:
            continue
        if key.startswith("pkg/"):
            package = after or before
            repo = package["url"].removesuffix(".git")
            start = before["commit"] if before else None
            end = after["commit"] if after else None
            evidence = f"{repo}/compare/{start}...{end}" if start and end and start != end else (
                f"{repo}/tree/{end or start}/{package['path']}"
            )
        elif key == "runtime":
            evidence = f"{UPSTREAM}blood-web/blob/{new['pkg/web']['commit']}/js/blood-dom.js"
        else:
            evidence = f"{UPSTREAM}blood/releases/tag/v{new['compiler']}"
        groups.setdefault(evidence, {})[key] = [before, after]
    return groups


def migrations(start, end):
    if start == end:
        return set()
    prefix, first = start.rsplit(".", 1)
    target, last = end.rsplit(".", 1)
    if prefix != target or abs(int(last) - int(first)) > 100:
        raise SystemExit("Extend release coverage before crossing a Blood release series")
    step = 1 if int(first) < int(last) else -1
    return {f"{UPSTREAM}blood/releases/tag/v{prefix}.{n}"
            for n in range(int(first) + step, int(last) + step, step)}


def require_text(value, label):
    if (not isinstance(value, str) or len(set(re.findall(r"[a-z]+", value.lower()))) < 4
            or re.search(r"(?i)\b(todo|tbd|fixme|placeholder|pending|lorem|n/a|xxx)\b|<[^>]+>", value)):
        raise SystemExit(f"Provide concrete {label}")


def check(review, expected, releases):
    if not isinstance(review["releases"], dict) or set(review["releases"]) != releases:
        raise SystemExit("Review every intervening Blood release")
    if len(set(review["releases"].values())) != len(releases):
        raise SystemExit("Describe the migration specific to each release")
    for url, note in review["releases"].items():
        require_text(note, url)
    if set(review["reviews"]) != expected.keys():
        raise SystemExit("Review each changed upstream range")
    for url, pins in expected.items():
        entry = review["reviews"][url]
        if entry["pins"] != pins:
            raise SystemExit(f"Stale or incomplete pins for {url}")
        for field in ("features", "workarounds", "reason", "proof"):
            require_text(entry.get(field), field)
        if entry.get("decision") not in ("adopt", "defer", "skip"):
            raise SystemExit("Choose adopt, defer or skip")
        if entry["decision"] == "defer" and not re.fullmatch(
            r"https://github.com/samaluk/meeting-finder/issues/[1-9]\d*", entry.get("follow_up", "")
        ):
            raise SystemExit("Link a Meeting Finder issue for deferred work")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    parser.add_argument("head", nargs="?", default="HEAD")
    parser.add_argument("--template", action="store_true")
    args = parser.parse_args()
    old, new = pins(args.base), pins(args.head)
    expected = changes(old, new)
    if not expected:
        return
    releases = migrations(old["compiler"], new["compiler"])
    for key in old.keys() & new.keys():
        if key.startswith("pkg/"):
            refs = [side[key].get("ref", "") for side in (old, new)]
            if all(re.fullmatch(r"refs/tags/v[0-9]+\.[0-9]+\.[0-9]+", ref) for ref in refs):
                releases.update(migrations(*(ref.removeprefix("refs/tags/v") for ref in refs)))
    if args.template:
        print(json.dumps({
            "releases": dict.fromkeys(sorted(releases), ""),
            "reviews": {url: dict(pins=items, features="", workarounds="", decision="", reason="", proof="")
                        for url, items in expected.items()},
        }, indent=2))
        return
    added = git("diff", "--no-renames", "--diff-filter=A", "--name-only", "-z",
                args.base, args.head, "--", REVIEWS + "*.json").strip("\0").split("\0")
    if len(added) != 1 or not added[0]:
        raise SystemExit(f"Add one fresh {REVIEWS}*.json with scripts/blood-review.py BASE --template")
    check(json.loads(git("show", f"{args.head}:{added[0]}")), expected, releases)


if __name__ == "__main__":
    main()
