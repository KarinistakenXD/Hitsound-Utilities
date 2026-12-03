from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest


REPO = Path(__file__).resolve().parents[1]
BEATMAP = """osu file format v14

[General]
Mode:3

[Metadata]
Title:Smoke test
Version:Sample Check

[Difficulty]
CircleSize:4

[TimingPoints]
0,500,4,1,0,100,1,0

[HitObjects]
64,192,1000,1,0,0:0:0:40:missing.wav
"""


class DetectiveSmokeTest(unittest.TestCase):
    def test_reports_missing_sample_in_mapset_folder(self):
        with TemporaryDirectory(prefix="hitsound smoke ") as directory:
            mapset = Path(directory)
            (mapset / "reference.osu").write_text(BEATMAP, encoding="utf-8")
            result = subprocess.run(
                ["node", "--import", "tsx", "scripts/detective.ts", str(mapset),
                 "--source", "Sample Check", "--details"],
                cwd=REPO, capture_output=True, text=True, encoding="utf-8", timeout=30,
            )

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Reference: [Sample Check]", result.stdout)
        self.assertIn("Missing named files: 1", result.stdout)
        self.assertIn("00:01:000  missing.wav", result.stdout)


if __name__ == "__main__":
    unittest.main()
