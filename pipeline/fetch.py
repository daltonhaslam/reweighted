#!/usr/bin/env python3
"""Download the source files (idempotent) and write data/SOURCES.md.

A file whose hash differs from data/sources.lock.json stops the run unless --refresh is given.
"""
import datetime
import hashlib
import json
import pathlib
import shutil
import subprocess
import sys
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from sources import SOURCES  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
LOG = ROOT / "data" / "sources.lock.json"


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def local_path(sid, url):
    ext = ".zip" if url.lower().endswith(".zip") else ".csv"
    return RAW / (sid + ext)


def unzip_all(path, dest):
    """Extract a zip, and any zips nested inside it."""
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path) as z:
        z.extractall(dest)
    for inner in list(dest.rglob("*.zip")):
        unzip_all(inner, inner.with_suffix(""))


def main():
    RAW.mkdir(parents=True, exist_ok=True)
    lock = json.loads(LOG.read_text()) if LOG.exists() else {}
    today = datetime.date.today().isoformat()
    for sid, url, _ in SOURCES:
        path = local_path(sid, url)
        entry = lock.setdefault(sid, {})
        if not path.exists():
            print("fetching", sid)
            part = path.with_name(path.name + ".part")  # never leave a truncated file under the real name
            subprocess.run(["curl", "-sSfL", "--proto", "=https", "--proto-redir", "=https", "-A", "Mozilla/5.0", "-o", str(part), url], check=True)
            part.rename(path)
            entry["retrieved"] = today
        entry.setdefault("retrieved", today)
        digest = sha256(path)
        if entry.get("sha256") not in (None, digest) and "--refresh" not in sys.argv:
            sys.exit("%s no longer matches data/sources.lock.json. If CMS re-issued the file on purpose, "
                     "re-run with --refresh and review what changed." % sid)
        entry["sha256"] = digest
        entry["bytes"] = path.stat().st_size
        if path.suffix == ".zip":
            # Re-extract whenever the folder was not made from this exact zip.
            dest, marker = RAW / sid, RAW / sid / ".extracted-from"
            if not marker.exists() or marker.read_text() != digest:
                if dest.exists():
                    shutil.rmtree(dest)
                unzip_all(path, dest)
                marker.write_text(digest)
    LOG.write_text(json.dumps(lock, indent=1, sort_keys=True) + "\n")

    lines = ["# Sources", "",
             "Every number on the site comes from these files. All are published by CMS.",
             "Raw downloads live in `data/raw/` (not committed); `python3 pipeline/fetch.py` re-creates them.", "",
             "| File | Retrieved | URL | SHA-256 (first 16) |", "|---|---|---|---|"]
    for sid, url, what in SOURCES:
        e = lock[sid]
        lines.append("| %s | %s | %s | `%s` |" % (what, e["retrieved"], url, e["sha256"][:16]))
    (ROOT / "data" / "SOURCES.md").write_text("\n".join(lines) + "\n")
    print("ok:", len(SOURCES), "sources")


if __name__ == "__main__":
    main()
