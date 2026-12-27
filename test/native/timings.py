import json
import pathlib
import statistics
import subprocess
import time
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
CURRENT = sys.argv[1:]
NATIVE = ["dist/meeting-finder"]


def measure(cli, args, data):
    start = time.perf_counter_ns()
    output = subprocess.run(
        [*cli, *args], cwd=ROOT, input=data, stdout=subprocess.PIPE, check=True, timeout=30
    ).stdout
    elapsed = (time.perf_counter_ns() - start) / 1_000_000
    if not data:
        return elapsed, None
    result = json.loads(output)
    result.pop("searchedAt")
    return elapsed, result


def benchmark(label, request=None):
    data = json.dumps(request).encode() if request else b""
    args = ["search", "--demo", "-"] if request else ["--help"]
    times = {"current": [], "native": []}
    for iteration in range(11):
        results = {}
        order = [("current", CURRENT), ("native", NATIVE)]
        for name, cli in order if iteration % 2 else reversed(order):
            if not cli:
                continue
            elapsed, results[name] = measure(cli, args, data)
            if iteration:
                times[name].append(elapsed)
        if CURRENT and results["current"] != results["native"]:
            raise ValueError(f"{label} produced different results")
    print(label, {name: round(statistics.median(t), 2) for name, t in times.items() if t})


if __name__ == "__main__":
    benchmark("startup (ms)")
    team = json.loads((ROOT / "test/native/requests/team.json").read_text())
    team["maxResults"] = 12
    benchmark("21 people (ms)", team)
    team.pop("sources")
    team.pop("overrides")
    team["participants"] = [{"id": f"p{i}@example.test"} for i in range(100)]
    benchmark("100 people (ms)", team)
