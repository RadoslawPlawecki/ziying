"""Does the built package work on a computer that has nothing of this one? Builds it, installs it into an empty environment, starts it
with an empty data folder, away from the repository, and gets the first page with everything that page loads.

    uv run python scripts/check_package.py
"""

from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import tomllib
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def get(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=10) as r:
        return r.read()


def check(folder: Path) -> None:
    version = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    subprocess.run(["uv", "build", "--wheel", "--out-dir", str(folder / "dist"), str(ROOT)], check=True)
    wheel = next((folder / "dist").glob("*.whl"))
    subprocess.run(["uv", "venv", "--quiet", str(folder / "env")], check=True)
    bin_ = folder / "env" / ("Scripts" if os.name == "nt" else "bin")
    subprocess.run(["uv", "pip", "install", "--quiet", "--python", str(folder / "env"), str(wheel)], check=True)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PYTHON", "VIRTUAL_ENV", "ZIYING", "UV_"))}
    log = folder / "app.log"
    with log.open("wb") as out:
        app = subprocess.Popen(
            [str(bin_ / "ziying"), "--data", str(folder / "data"), "run", "--no-browser", "--port", str(port)], cwd=folder, env=env, stdout=out, stderr=out
        )
    try:
        url = f"http://127.0.0.1:{port}"
        for _ in range(120):
            try:
                about = json.loads(get(f"{url}/api/about"))
                break
            except OSError:
                if app.poll() is not None:
                    break
                time.sleep(0.25)
        else:
            about = None
        if app.poll() is not None or not about:
            raise SystemExit("Stopped: the app did not start.\n" + log.read_text(encoding="utf-8", errors="replace"))
        if about["version"] != version:
            raise SystemExit(f"Stopped: the app says {about['version']}, the package is {version}.")
        page = get(url + "/").decode("utf-8")
        assets = re.findall(r'(?:src|href)="(/[^"]+)"', page)
        if '<div id="root">' not in page or not any(a.endswith(".js") for a in assets):
            raise SystemExit("Stopped: the first page is not the app's.")
        for a in assets:
            if not get(url + a):
                raise SystemExit(f"Stopped: {a} is empty.")
        print(f"{wheel.name}: installed, started with an empty data folder, version {version}, first page and its {len(assets)} files there")
    finally:
        # on Windows ziying.exe starts Python as a process of its own
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(app.pid)], capture_output=True)
        else:
            app.terminate()
        app.wait(timeout=20)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="ziying-package-", ignore_cleanup_errors=True) as t:
        check(Path(t))
    sys.exit(0)
