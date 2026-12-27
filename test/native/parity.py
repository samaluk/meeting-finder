import datetime
import json
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent
CLI = sys.argv[1:] or ["bun", "src/main.ts"]


class DemoContract(unittest.TestCase):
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
