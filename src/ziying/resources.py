"""Third-party resources, downloaded only by `ziying setup` (or Settings -> Resources), never shipped.

    <data folder>/resources/
        audio/        one recording per pinyin syllable and tone (tu3.mp3, or .webm after conversion)
        strokes/      stroke data, one JSON file per character (坐.json)
        cedict.db     CC-CEDICT readings and glosses (characters and words)
        licenses/     the licence text of each resource
        manifest.json what was installed: versions, checksums, dates

This module is the only place that uses the network, and only inside `setup()`, which the user
starts and confirms. Everything else reads the local copy; every feature works without it.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import shutil
import subprocess
import tarfile
import tempfile
import threading
import urllib.request
import zipfile
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from . import cedict, db
from .pinyin import audio_file_candidates


@dataclass(frozen=True)
class Resource:
    key: str
    title: str
    url: str
    version: str
    size: int  # bytes to download (approximate for the dictionary, which is updated daily)
    sha256: str | None  # pinned when the source is fixed
    sha512_b64: str | None  # npm's integrity value
    license: str
    homepage: str


AUDIO = Resource(
    key="audio",
    title="Syllable recordings (1632 files: nearly every pinyin syllable in every tone)",
    url="https://codeload.github.com/davinfifield/mp3-chinese-pinyin-sound/zip/aa25ecce7b7fb02757b2c2b8e3c01aa975812edc",
    version="commit aa25ecc (2014-04-11)",
    size=31_447_366,
    sha256="352ed8a96e6bf2d5b27d28b0925f1d027cb78919fdc00eda935ce26201538b01",
    sha512_b64=None,
    license="Public domain (The Unlicense)",
    homepage="https://github.com/davinfifield/mp3-chinese-pinyin-sound",
)
STROKES = Resource(
    key="strokes",
    title="Stroke data for about 9000 characters (hanzi-writer-data 2.0.1)",
    url="https://registry.npmjs.org/hanzi-writer-data/-/hanzi-writer-data-2.0.1.tgz",
    version="2.0.1",
    size=13_484_680,
    sha256="72baf3d82b114e60d6e40ea05f24d2262a05cd39d544e2f322ba2fceb7beff15",
    sha512_b64="nbQwM+MaryGoq7pBMIZLCd3lFq03nXuJuwku1+6UbjL58uU+9OULVcMkoNvNuJSoIV7f1bbPRfD4D/LQa5S7qg==",
    license="Arphic Public License",
    homepage="https://github.com/chanind/hanzi-writer-data",
)
CEDICT = Resource(
    key="cedict",
    title="CC-CEDICT dictionary (readings and English glosses)",
    url="https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.zip",
    version="latest",
    size=4_000_000,
    sha256=None,  # published daily: its checksum and date are recorded in the manifest instead
    sha512_b64=None,
    license="CC BY-SA 4.0 (attribution required)",
    homepage="https://cc-cedict.org/wiki/",
)
RESOURCES = (AUDIO, STROKES, CEDICT)


# --------------------------------------------------------------------------- local files
def root() -> Path:
    return db.resources_dir()


def manifest() -> dict:
    p = root() / "manifest.json"
    if p.is_file():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            return {}
    return {}


def _write_manifest(m: dict) -> None:
    root().mkdir(parents=True, exist_ok=True)
    (root() / "manifest.json").write_text(json.dumps(m, indent=1, ensure_ascii=False), encoding="utf-8")


_listing: dict[str, tuple[float, frozenset[str]]] = {}


def audio_files() -> frozenset[str]:
    """Names of the installed recordings (cached until the folder changes)."""
    folder = root() / "audio"
    if not folder.is_dir():
        return frozenset()
    mtime = folder.stat().st_mtime
    cached = _listing.get(str(folder))
    if cached and cached[0] == mtime:
        return cached[1]
    names = frozenset(p.name for p in folder.iterdir() if p.is_file())
    _listing[str(folder)] = (mtime, names)
    return names


def audio_extension() -> str:
    return manifest().get("audio", {}).get("format", "mp3")


def recording_name(syllable: str, tone: int | None = None) -> str | None:
    """The installed file for a syllable ('tǔ', 'tu3', 'lü4'…), following the neutral-tone fallback."""
    try:
        candidates = audio_file_candidates(syllable, tone)
    except ValueError:
        return None
    have = audio_files()
    ext = audio_extension()
    for c in candidates:
        stem = c[: -len(".mp3")]
        for name in (f"{stem}.{ext}", c):
            if name in have:
                return name
    return None


def recording_file(syllable: str, tone: int | None = None) -> Path | None:
    name = recording_name(syllable, tone)
    return root() / "audio" / name if name else None


def stroke_file(char: str) -> Path | None:
    if not char or len(char) != 1 or char in "/\\.:":
        return None
    p = root() / "strokes" / f"{char}.json"
    return p if p.is_file() else None


def strokes_installed() -> bool:
    return (root() / "strokes").is_dir()


def cedict_db() -> Path:
    return root() / "cedict.db"


def status() -> dict:
    m = manifest()
    items = []
    for r in RESOURCES:
        installed = {
            "audio": bool(audio_files()),
            "strokes": (root() / "strokes").is_dir() and any((root() / "strokes").iterdir()),
            "cedict": cedict_db().is_file(),
        }[r.key]
        items.append(
            {
                "key": r.key,
                "title": r.title,
                "installed": installed,
                "download_size": r.size,
                "license": r.license,
                "homepage": r.homepage,
                "details": m.get(r.key),
            }
        )
    return {"folder": str(root()), "resources": items, "ffmpeg": shutil.which("ffmpeg") is not None, "job": JOB.snapshot()}


# --------------------------------------------------------------------------- download and install
def _fetch(url: str, progress: Callable[[int, int], None] | None = None) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "ziying-setup"})
    with urllib.request.urlopen(req, timeout=300) as r:  # fixed https URLs above
        total = int(r.headers.get("Content-Length") or 0)
        buf = io.BytesIO()
        while True:
            chunk = r.read(256 * 1024)
            if not chunk:
                break
            buf.write(chunk)
            if progress:
                progress(buf.tell(), total)
        return buf.getvalue()


def verify(r: Resource, data: bytes) -> str:
    """Check a download against its pinned checksums; return its SHA-256."""
    digest = hashlib.sha256(data).hexdigest()
    if r.sha256 and digest != r.sha256:
        raise RuntimeError(f"Checksum mismatch for {r.url}: got {digest}, expected {r.sha256}. Nothing was installed.")
    if r.sha512_b64:
        got = base64.b64encode(hashlib.sha512(data).digest()).decode()
        if got != r.sha512_b64:
            raise RuntimeError(f"Integrity mismatch for {r.url}. Nothing was installed.")
    return digest


def _replace_dir(tmp: Path, final: Path) -> None:
    if final.exists():
        shutil.rmtree(final)
    tmp.replace(final)


def install_audio(data: bytes, log: Callable[[str], None], convert: Callable[[Path, Path], bool] | None = None) -> dict:
    target = root() / "audio"
    tmp = root() / "audio.part"
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True)
    license_text = b""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for n in z.namelist():
            name = n.rsplit("/", 1)[-1]
            if "/mp3/" in n and name.endswith(".mp3") and "/" not in name and ".." not in name:
                (tmp / name).write_bytes(z.read(n))
            elif name == "LICENSE":
                license_text = z.read(n)
    count = sum(1 for _ in tmp.iterdir())
    fmt = "mp3"
    ffmpeg = shutil.which("ffmpeg")
    if convert is None and ffmpeg:
        convert = lambda src, dst: _ffmpeg_opus(ffmpeg, src, dst)  # noqa: E731
    if convert is not None:
        log(f"Converting {count} recordings to Opus/WebM (32 kbps)…")
        files = sorted(tmp.glob("*.mp3"))
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda f: convert(f, f.with_suffix(".webm")), files))
        if all(results):
            for f in files:
                f.unlink()
            fmt = "webm"
        else:
            for f in tmp.glob("*.webm"):
                f.unlink()
            log("Conversion failed for some files; keeping the MP3 recordings.")
    else:
        log("ffmpeg was not found: keeping the MP3 recordings (about 32 MiB).")
    _replace_dir(tmp, target)
    _listing.clear()
    (root() / "licenses").mkdir(parents=True, exist_ok=True)
    (root() / "licenses" / "recordings-UNLICENSE.txt").write_bytes(license_text or b"The Unlicense (public domain)\n")
    size = sum(p.stat().st_size for p in target.iterdir())
    return {"files": count, "format": fmt, "size_on_disk": size}


def _ffmpeg_opus(ffmpeg: str, src: Path, dst: Path) -> bool:
    r = subprocess.run(
        [ffmpeg, "-nostdin", "-loglevel", "error", "-y", "-i", str(src), "-c:a", "libopus", "-b:a", "32k", "-vn", str(dst)],
        capture_output=True,
        check=False,
    )
    return r.returncode == 0 and dst.is_file()


def install_strokes(data: bytes, log: Callable[[str], None]) -> dict:
    target = root() / "strokes"
    tmp = root() / "strokes.part"
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True)
    count = 0
    license_text = b""
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as t:
        for m in t.getmembers():
            if not m.isfile():
                continue
            parts = m.name.split("/")
            if len(parts) == 2 and parts[0] == "package" and parts[1].endswith(".json") and len(parts[1]) == 6:
                char = parts[1][0]
                f = t.extractfile(m)
                if f is not None:
                    (tmp / f"{char}.json").write_bytes(f.read())
                    count += 1
            elif m.name == "package/ARPHICPL.TXT":
                f = t.extractfile(m)
                license_text = f.read() if f else b""
    _replace_dir(tmp, target)
    (root() / "licenses").mkdir(parents=True, exist_ok=True)
    (root() / "licenses" / "stroke-data-ARPHICPL.txt").write_bytes(license_text)
    log(f"Installed stroke data for {count} characters.")
    return {"characters": count}


def install_cedict(data: bytes, log: Callable[[str], None]) -> dict:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        name = next(n for n in z.namelist() if n.endswith(".u8"))
        text = z.read(name)
    with tempfile.TemporaryDirectory() as tmpd:
        src = Path(tmpd) / "cedict_ts.u8"
        src.write_bytes(text)
        info = cedict.build_db(src, cedict_db())
        header = "".join(line + "\n" for line in text.decode("utf-8").splitlines()[:40] if line.startswith("#"))
    (root() / "licenses").mkdir(parents=True, exist_ok=True)
    (root() / "licenses" / "cc-cedict-header.txt").write_text(header, encoding="utf-8")
    log(f"Installed CC-CEDICT ({info['characters']} characters, dated {info['date'] or 'unknown'}).")
    return info


INSTALLERS = {"audio": install_audio, "strokes": install_strokes, "cedict": install_cedict}


def setup(
    keys: tuple[str, ...] | None = None,
    fetch: Callable[..., bytes] = _fetch,
    log: Callable[[str], None] = print,
    progress: Callable[[str, int, int], None] | None = None,
) -> dict:
    """Download, verify and install resources (all by default). A failed check installs nothing."""
    m = manifest()
    done = {}
    for r in RESOURCES:
        if keys and r.key not in keys:
            continue
        log(f"Downloading {r.title} …")
        data = fetch(r.url, (lambda got, total, k=r.key: progress(k, got, total)) if progress else None)
        digest = verify(r, data)
        info = INSTALLERS[r.key](data, log)
        m[r.key] = {
            **info,
            "url": r.url,
            "version": info.get("date") or r.version,
            "sha256": digest,
            "bytes": len(data),
            "installed_at": datetime.now(UTC).isoformat(timespec="seconds"),
        }
        _write_manifest(m)
        done[r.key] = m[r.key]
    return done


class SetupJob:
    """`ziying setup` run from the web interface, in a background thread, with progress to poll."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.state = {"running": False, "log": [], "error": None, "progress": {}, "finished_at": None}

    def snapshot(self) -> dict:
        with self.lock:
            return json.loads(json.dumps(self.state))

    def start(self, run: Callable[..., dict] = setup) -> bool:
        with self.lock:
            if self.state["running"]:
                return False
            self.state = {"running": True, "log": [], "error": None, "progress": {}, "finished_at": None}

        def log(msg: str) -> None:
            with self.lock:
                self.state["log"].append(msg)

        def progress(key: str, got: int, total: int) -> None:
            with self.lock:
                self.state["progress"][key] = {"bytes": got, "total": total}

        def work() -> None:
            try:
                run(log=log, progress=progress)
                log("Done. Everything now works offline.")
            except Exception as e:
                with self.lock:
                    self.state["error"] = str(e)
            finally:
                with self.lock:
                    self.state["running"] = False
                    self.state["finished_at"] = datetime.now(UTC).isoformat(timespec="seconds")

        threading.Thread(target=work, daemon=True).start()
        return True


JOB = SetupJob()
