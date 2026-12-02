"""Stage the manually obtained eBible USFM ZIP without trusting archive paths."""
from pathlib import Path, PurePosixPath
import os
import re
import stat
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1] / "backend" / "private"
MIB = 1024 * 1024


def unpack():
    if ROOT.resolve() != ROOT or not ROOT.is_dir():
        raise ValueError("Create backend/private as a real project directory.")
    archive = ROOT / "engwebp_usfm.zip"
    target = ROOT / "usfm"
    if target.exists() or target.is_symlink():
        raise ValueError("Archive the existing usfm directory first.")
    fd = os.open(archive, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > 16 * MIB:
            raise ValueError("Expected a regular ZIP no larger than 16 MiB.")
        with zipfile.ZipFile(handle) as z:
            entries = z.infolist()
            if len(entries) > 250:
                raise ValueError("Unexpected archive entry count.")
            books = {}
            for member in entries:
                path = PurePosixPath(member.filename)
                if path.is_absolute() or ".." in path.parts or "\\" in member.filename:
                    raise ValueError("Invalid archive path.")
                if member.is_dir() or path.suffix.lower() not in {".sfm", ".usfm"}:
                    continue
                name = path.name.lower()
                mode = stat.S_IFMT(member.external_attr >> 16)
                if (mode not in {0, stat.S_IFREG} or member.flag_bits & 1
                    or member.compress_type not in {zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED}
                    or not re.fullmatch(r"[a-z0-9_.-]{1,120}", name)
                    or name in books or member.file_size > 5 * MIB):
                    raise ValueError("Invalid or duplicate scripture entry.")
                books[name] = member
            if not 1 <= len(books) <= 80 or sum(x.file_size for x in books.values()) > 64 * MIB:
                raise ValueError("Unexpected USFM corpus size.")
            stage = Path(tempfile.mkdtemp(prefix="usfm-stage-", dir=ROOT))
            for name, member in books.items():
                with z.open(member) as src:
                    content = src.read(5 * MIB + 1)
                    if len(content) != member.file_size:
                        raise ValueError("Unexpected decompressed size.")
                with (stage / name).open("xb") as dest:
                    dest.write(content)
            stage.rename(target)
            print(f"Staged {len(books)} USFM files in backend/private/usfm.")


if __name__ == "__main__":
    try:
        unpack()
    except (ValueError, OSError, zipfile.BadZipFile, NotImplementedError) as error:
        raise SystemExit(f"Import stopped: {error}") from None
