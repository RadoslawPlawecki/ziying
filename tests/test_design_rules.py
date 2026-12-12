"""The anti-generic design rules, checked in the front end's sources: no gradients,
no backdrop blur, no soft glowing shadows, no violet in the theme tokens, and no emoji as navigation labels."""

import colorsys
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "frontend" / "src"
THEMES = SRC / "theme" / "themes.ts"


def sources() -> list[Path]:
    """frontend/src/**/*.{css,ts,tsx}, without tests (they may name what they forbid)."""
    return sorted(p for p in SRC.rglob("*") if p.suffix in (".css", ".ts", ".tsx") and ".test." not in p.name)


def without_comments(text: str) -> str:
    return re.sub(r"/\*.*?\*/", "", re.sub(r"(?m)^\s*//.*$", "", text), flags=re.S)


def hits(pattern: str) -> list[str]:
    out = []
    for p in sources():
        for i, line in enumerate(without_comments(p.read_text(encoding="utf-8")).splitlines(), 1):
            if re.search(pattern, line):
                out.append(f"{p.relative_to(ROOT)}:{i}: {line.strip()[:120]}")
    return out


def test_the_scan_sees_the_sources():
    names = {p.name for p in sources()}
    assert {"index.css", "themes.ts", "App.tsx"} <= names


def test_no_gradients():
    assert hits(r"(linear|radial|conic)-gradient\(") == []  # allowlist: none


def test_no_backdrop_filter():
    assert hits(r"backdrop-filter") == []


def _lengths(shadow: str) -> list[float]:
    return [float(n) for n in re.findall(r"(-?\d*\.?\d+)px", shadow)] + [0.0 for _ in re.findall(r"(?<![\w.])0(?![\w.%])", shadow)]


def test_box_shadows_blur_at_most_8px():
    bad = []
    for p in sources():
        text = without_comments(p.read_text(encoding="utf-8"))
        for m in re.finditer(r"box-?[sS]hadow\s*[:=]\s*['\"`]?([^;'\"`}]+)", text):
            for shadow in re.split(r",(?![^(]*\))", m.group(1)):
                tokens = [t for t in re.split(r"\s+", re.sub(r"\([^)]*\)", "()", shadow.strip())) if t and t != "inset"]
                numbers = [t for t in tokens if re.fullmatch(r"-?\d*\.?\d+(px)?", t)]
                blur = float(numbers[2].removesuffix("px")) if len(numbers) >= 3 else 0.0
                if blur > 8:
                    bad.append(f"{p.relative_to(ROOT)}: {shadow.strip()} (blur {blur:g}px)")
    assert bad == []


def test_no_violet_hues_in_theme_tokens():
    """Hues 240°-300° (purple, violet, indigo) are out; near-greys (saturation under 10%) have no real hue."""
    bad = []
    for m in re.finditer(r"'([\w-]+)': '#([0-9a-fA-F]{6})'", THEMES.read_text(encoding="utf-8")):
        r, g, b = (int(m.group(2)[i:i + 2], 16) / 255 for i in (0, 2, 4))
        h, l, s = colorsys.rgb_to_hls(r, g, b)
        if s >= 0.10 and 240 <= h * 360 <= 300:
            bad.append(f"{m.group(1)} #{m.group(2)} (hue {h * 360:.0f}°)")
    assert bad == []


EMOJI = re.compile("[\U0001F000-\U0001FAFF☀-➿⬀-⯿️]")


def test_no_emoji_in_navigation_labels():
    nav = [SRC / "components" / "Sidebar.tsx", SRC / "App.tsx", SRC / "components" / "CommandSearch.tsx"]
    bad = [f"{p.name}: {line.strip()[:80]}" for p in nav if p.exists()
           for line in p.read_text(encoding="utf-8").splitlines() if EMOJI.search(line)]
    assert bad == []
