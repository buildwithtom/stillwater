import importlib.util
from pathlib import Path
import tempfile
import unittest
import zipfile

module_path = Path(__file__).resolve().parents[2] / "scripts" / "unpack_web.py"
spec = importlib.util.spec_from_file_location("unpack_web", module_path)
unpacker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(unpacker)


class StagingTest(unittest.TestCase):
    def test_stage_only_regular_scripture_files(self):
        with tempfile.TemporaryDirectory() as directory:
            unpacker.ROOT = Path(directory).resolve()
            with zipfile.ZipFile(unpacker.ROOT / "engwebp_usfm.zip", "w") as archive:
                archive.writestr("engwebp/01-GEN.usfm", r"\id GEN")
                archive.writestr("notes.txt", "metadata")
            unpacker.unpack()
            self.assertEqual([p.name for p in (unpacker.ROOT / "usfm").iterdir()], ["01-gen.usfm"])
            with self.assertRaises(ValueError):
                unpacker.unpack()

    def test_reject_unexpected_archive_names_and_do_not_publish(self):
        with tempfile.TemporaryDirectory() as directory:
            unpacker.ROOT = Path(directory).resolve()
            with zipfile.ZipFile(unpacker.ROOT / "engwebp_usfm.zip", "w") as archive:
                archive.writestr("../unexpected.usfm", "fixture")
            with self.assertRaises(ValueError):
                unpacker.unpack()
            self.assertFalse((unpacker.ROOT / "usfm").exists())
