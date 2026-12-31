"""Check or refresh the skill shipped with Meeting Finder's Blood compiler."""
import argparse
import re
import shutil
import subprocess
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOL = "github:anomalyco/blood"


def release_dir(version, review):
    if review:
        tool = f"{TOOL}@{version}"
        subprocess.run(["mise", "install", "--quiet", tool], cwd=ROOT, check=True)
        command = ["mise", "where", tool]
    else:
        command = ["scripts/engine.sh", "blood-root"]
    return Path(subprocess.check_output(command, cwd=ROOT, text=True).strip())


def snapshot(directory):
    files = {}
    for path in directory.rglob("*"):
        if path.is_symlink():
            raise SystemExit(f"Unexpected link in Blood skill: {path}")
        if path.is_file():
            files[path.relative_to(directory)] = (path.stat().st_mode & 0o111, path.read_bytes())
    return files


parser = argparse.ArgumentParser(description=__doc__)
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--sync", action="store_true", help="replace the vendored skill")
mode.add_argument("--review", type=Path, help="check a separate PR checkout as data")
args = parser.parse_args()
repo = args.review or ROOT
pin = repo / "src/search/engine/toolchain/mise.toml"
version = tomllib.loads(pin.read_text())["tools"][TOOL]
if not isinstance(version, str) or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
    raise SystemExit("Expected an exact Blood version in the toolchain pin")

skill = repo / ".agents/skills/blood"
marker = skill / ".version"
license_file = skill.with_suffix(".LICENSE")
link = repo / ".claude/skills/blood"
target = Path("../../.agents/skills/blood")
refresh = f"Expected the Blood {version} skill. Run python3 scripts/blood-skill.py --sync"
if not args.sync and (not marker.is_file() or marker.read_text().strip() != version):
    raise SystemExit(refresh)

release = release_dir(version, args.review)
source = release / "share/skill"
if (source / ".version").read_text().strip() != version:
    raise SystemExit(f"Installed Blood skill does not match the {version} pin")
license_text = (release / "LICENSE").read_bytes()
if args.sync:
    if skill.is_symlink():
        skill.unlink()
    elif skill.exists():
        shutil.rmtree(skill)
    shutil.copytree(source, skill)
    license_file.unlink(missing_ok=True)
    license_file.write_bytes(license_text)
    link.parent.mkdir(parents=True, exist_ok=True)
    if link.is_symlink():
        link.unlink()
    link.symlink_to(target)

if skill.is_symlink() or snapshot(skill) != snapshot(source):
    raise SystemExit(refresh)
if license_file.is_symlink() or not license_file.is_file() or license_file.read_bytes() != license_text:
    raise SystemExit(refresh)
if not link.is_symlink() or link.readlink() != target:
    raise SystemExit(refresh)
