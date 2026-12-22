"""The anti-generic design rules, checked in the front end's sources: no gradients,
no backdrop blur, no soft glowing shadows, no violet in the theme tokens, no emoji as navigation labels, and no middle dot as a separator."""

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


def test_no_all_caps_labels():
    assert hits(r"text-transform:\s*uppercase|textTransform|font-variant(-caps)?:[^;]*small-caps") == []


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


# v0.6.1: the logo is 字影 in the accent colour (字 alone when small) and the ring a plain circle stroke;
# textures (turbulence filters, brush strokes) belong to the background patterns only (theme/patterns.ts, drawn by
# PatternSurface).
PATTERN_FILES = {"patterns.ts", "PatternSurface.tsx"}


def test_no_brush_marks_outside_the_background_patterns():
    bad = []
    for p in sources():
        if p.name in PATTERN_FILES:
            continue
        text = without_comments(p.read_text(encoding="utf-8"))
        for i, line in enumerate(text.splitlines(), 1):
            if re.search(r"perfect-freehand|feTurbulence|feDisplacementMap|brush-mark|BrushMark|BrushRing|brush-ring", line):
                bad.append(f"{p.relative_to(ROOT)}:{i}: {line.strip()[:100]}")
    assert bad == []


def test_perfect_freehand_is_gone():
    pkg = (ROOT / "frontend" / "package.json").read_text(encoding="utf-8")
    assert "perfect-freehand" not in pkg
    assert not (ROOT / "src" / "ziying" / "licenses" / "perfect-freehand-mit.txt").exists()
    assert "perfect-freehand" not in (SRC / "pages" / "Licences.tsx").read_text(encoding="utf-8")


def test_sidebar_hover_and_current_item_are_tints_not_fills():
    css = (SRC / "index.css").read_text(encoding="utf-8")
    hover = re.search(r"\.nav-item:hover\s*\{([^}]*)\}", css).group(1)
    active = re.search(r"\.nav-item\.active[^{]*\{([^}]*)\}", css).group(1)
    assert "color-mix(in srgb, var(--text) 6%, transparent)" in hover
    assert "color-mix(in srgb, var(--text) 10%, transparent)" in active
    assert "surface-2" not in hover and "surface-2" not in active


def test_checkboxes_are_themed_and_animate_only_when_checked():
    """One checkbox everywhere: tokens only, a hover tint, the tick drawn and a ring sent out on checking by transitions
    (a box that loads checked stays still), 8 px from its label."""
    css = without_comments((SRC / "index.css").read_text(encoding="utf-8"))
    rules = dict((sel.strip(), body) for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css))
    base, checked = rules["input[type='checkbox']"], rules["input[type='checkbox']:checked"]
    assert "appearance: none" in base and "var(--accent)" in checked
    assert "box-shadow 0s" in base and "box-shadow 360ms" in checked  # the ring goes out on checking only
    assert "clip-path: inset(0 100% 0 0)" in rules["input[type='checkbox']::after"]
    assert "clip-path 180ms" in rules["input[type='checkbox']:checked::after"]
    assert "color-mix(in srgb, var(--accent) 12%" in rules["input[type='checkbox']:hover:not(:checked):not(:disabled)"]
    assert "animation" not in base + checked
    for sel in (".check", ".pop-check", ".preview-switch"):
        assert "gap: var(--space-2)" in rules[sel], sel


# single-line marks of a fixed height, not text to read in lines
TIGHT_TEXT_ALLOW = (".numbered-strokes .stroke-num text", ".glist-count, .count-chip", ".need-chip", ".key-hint", ".bar-badge")  # single-line marks of a fixed height


def test_small_text_has_room_between_its_lines():
    """Text under 15 px has a line-height of 1.4 or more (the text-spacing audit of 16 December)."""
    css = without_comments((SRC / "index.css").read_text(encoding="utf-8"))
    tight = []
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        fs = re.search(r"font-size:\s*([\d.]+)(rem|px|em)", body) or re.search(r"font:\s*\d*\s*([\d.]+)(rem|px)/", body)
        lh = re.search(r"line-height:\s*([\d.]+)\s*(?:;|$)", body) or re.search(r"font:[^;]*?/([\d.]+)\s", body)
        if not fs or not lh or sel.strip() in TIGHT_TEXT_ALLOW:
            continue
        size = float(fs.group(1)) * (16 if fs.group(2) in ("rem", "em") else 1)
        if size < 15 and float(lh.group(1)) < 1.4:
            tight.append(sel.strip())
    assert not tight


def test_the_seal_is_gone():
    assert not (SRC / "components" / "Seal.tsx").exists()
    bad = [f"{p.relative_to(ROOT)}" for p in sources()
           if re.search(r"\bSeal\b|brand-seal|class(Name)?=\"seal", without_comments(p.read_text(encoding="utf-8")))]
    assert bad == []


def test_popovers_menus_and_dialogs_animate_transform_and_opacity_only():
    """Transitions (so a close while opening goes back from where it is): in over 140 ms from @starting-style, out
    over 100 ms; only opacity and transform move."""
    css = without_comments((SRC / "index.css").read_text(encoding="utf-8"))
    assert re.search(r"\.pop-anim \{ transition: opacity 140ms ease-out, transform 140ms ease-out; \}", css)
    assert re.search(r"\.backdrop-anim \{ transition: opacity 140ms ease-out; \}", css)
    for sel in (r"\.pop-anim", r"\.backdrop-anim"):
        start = re.search(r"@starting-style \{ " + sel + r" \{ ([^}]*)\} \}", css).group(1)
        assert set(re.findall(r"([a-z-]+)\s*:", start)) <= {"opacity", "transform"}
        leave = re.search(sel + r"\.is-leaving \{ ([^}]*)\}", css).group(1)
        props = set(re.findall(r"([a-z-]+)\s*:", leave))
        assert props - {"transition-duration", "transition-timing-function", "pointer-events"} <= {"opacity", "transform"}, props
        assert "transition-duration: 100ms" in leave
    assert "@keyframes pop-in" not in css and "@keyframes pop-out" not in css


def _rules(css: str) -> list[tuple[bool, str, str]]:
    """(inside a reduced-motion block, selector, declarations) of every rule of the stylesheet."""
    out, stack, start = [], [], 0
    for m in re.finditer(r"[{}]", css):
        text = css[start:m.start()].strip()
        start = m.end()
        if m.group() == "{":
            stack.append(text)
        else:
            head = stack.pop()
            if not head.startswith("@") and not any("@keyframes" in s for s in stack):
                out.append((any("prefers-reduced-motion: reduce" in s for s in stack), head, text))
    return out


def test_every_animation_and_transition_honours_reduced_motion():
    rules = _rules(without_comments((SRC / "index.css").read_text(encoding="utf-8")))
    reduced = {s.strip() for inside, head, body in rules if inside and "animation" in body for s in head.split(",")}
    moving = {s.strip() for inside, head, body in rules if not inside and re.search(r"animation:(?!\s*none)", body) for s in head.split(",")}
    assert len(moving) >= 8 and moving - reduced == set()
    assert any(inside and head.split(",")[0].strip() == "*" and "transition: none !important" in body for inside, head, body in rules)
    # script animations go through prefersReducedMotion()
    for name in ("CardLayout.tsx", "GifPlayer.tsx", "WritingQuiz.tsx", "ProgressRing.tsx", "GroupedList.tsx"):
        assert "prefersReducedMotion()" in (SRC / "components" / name).read_text(encoding="utf-8"), name


def test_no_middle_dot_in_ui_strings():
    """Separate pieces with a gap, a label and value, a new line or commas: never " · " (or a lone "·")."""
    assert hits("\u00b7") == []


def test_default_card_labels_have_no_middle_dot():
    from ziying import labels

    out = labels.effective({})
    assert out["review_scene_read"] == "Scene (read)" and out["review_scene_write"] == "Scene (write)"
    assert not [v for v in out.values() if "\u00b7" in str(v)]


# Spacing: every margin, padding and gap is a --space token (4, 8, 12, 16, 24, 32, 48 px), 0, or a 1 px hairline.
SPACING_CSS = re.compile(
    r"(?<![\w-])((?:margin|padding)(?:-(?:top|bottom|left|right|inline|block)(?:-start|-end)?)?|gap|row-gap|column-gap)"
    r"\s*:\s*([^;}]*)"
)
SPACING_JS = re.compile(
    r"\b((?:margin|padding)(?:Top|Bottom|Left|Right|Inline|Block)?(?:Start|End)?|gap|rowGap|columnGap)"
    r"\s*:\s*('[^']*'|\"[^\"]*\"|`[^`]*`|-?\d*\.?\d+)"
)
# allowlist: (file, text on the line, why)
SPACING_ALLOW = [
    ("WritingQuiz.tsx", "renderer: 'svg'", "hanzi-writer's own option: the drawing's inset in its SVG, not CSS"),
    ("index.css", ".heatmap {", "chart marks: the activity cells 3 px apart"),
    ("index.css", ".heat-col {", "chart marks: the activity cells 3 px apart"),
    ("index.css", ".heat-days {", "chart marks: the weekday names on the cells' 3 px rhythm"),
]
# the forecast's bars are 2 px apart (BAR_GAP in pages/Dashboard.tsx): a chart mark, set inline from a constant


def _raw_px(value: str) -> list[str]:
    return [n for n in re.findall(r"(-?\d*\.?\d+)px", value) if abs(float(n)) > 1]


def test_spacing_uses_only_the_tokens():
    bad = []
    for p in sources():
        lines = without_comments(p.read_text(encoding="utf-8")).splitlines()
        for i, line in enumerate(lines, 1):
            if any(p.name == f and t in line for f, t, _ in SPACING_ALLOW):
                continue
            for m in SPACING_CSS.finditer(line):
                if _raw_px(m.group(2)):
                    bad.append(f"{p.relative_to(ROOT)}:{i}: {m.group(0).strip()[:100]}")
            if p.suffix in (".ts", ".tsx"):
                for m in SPACING_JS.finditer(line):
                    v = m.group(2)
                    number = re.fullmatch(r"-?\d*\.?\d+", v)  # React reads a bare number as px
                    if (number and abs(float(v)) > 1) or (not number and _raw_px(v)):
                        bad.append(f"{p.relative_to(ROOT)}:{i}: {m.group(0).strip()[:100]}")
    assert bad == []


def test_the_spacing_scan_catches_raw_values():
    assert _raw_px("8px 12px") == ["8", "12"] and _raw_px("1px 0 -1px") == []
    assert SPACING_CSS.search(".x { padding: 0 10px; }") and not SPACING_CSS.search(".x { scroll-margin: 10px; }")
    assert SPACING_JS.search("style={{ marginTop: 6 }}") and SPACING_JS.search("style={{ gap: '6px' }}")


def test_the_spacing_tokens_are_the_scale():
    css = (SRC / "index.css").read_text(encoding="utf-8")
    scale = dict(re.findall(r"--space-(\d):\s*(\d+)px", css))
    assert scale == {"1": "4", "2": "8", "3": "12", "4": "16", "5": "24", "6": "32", "7": "48"}
