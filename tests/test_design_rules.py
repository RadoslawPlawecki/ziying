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
        r, g, b = (int(m.group(2)[i : i + 2], 16) / 255 for i in (0, 2, 4))
        h, light, s = colorsys.rgb_to_hls(r, g, b)
        if s >= 0.10 and 240 <= h * 360 <= 300:
            bad.append(f"{m.group(1)} #{m.group(2)} (hue {h * 360:.0f}°)")
    assert bad == []


EMOJI = re.compile("[\U0001f000-\U0001faff☀-➿⬀-⯿️]")


def test_no_emoji_in_navigation_labels():
    nav = [SRC / "components" / "Sidebar.tsx", SRC / "App.tsx", SRC / "components" / "CommandSearch.tsx"]
    bad = [f"{p.name}: {line.strip()[:80]}" for p in nav if p.exists() for line in p.read_text(encoding="utf-8").splitlines() if EMOJI.search(line)]
    assert bad == []


def test_sidebar_hover_and_current_item_are_tints_not_fills():
    css = (SRC / "index.css").read_text(encoding="utf-8")
    hover = re.search(r"\.nav-item:hover\s*\{([^}]*)\}", css).group(1)
    # the current page's tint switches at once: no sliding mark (that is for segmented controls only)
    active = re.search(r"\.nav-item\.active[^{]*\{([^}]*)\}", css).group(1)
    assert "SlideMark" not in (SRC / "components" / "Sidebar.tsx").read_text(encoding="utf-8")
    assert "SlideMark" not in (SRC / "components" / "BottomBar.tsx").read_text(encoding="utf-8")
    assert "color-mix(in srgb, var(--text) 6%, transparent)" in hover
    assert "color-mix(in srgb, var(--text) 10%, transparent)" in active
    assert "surface-2" not in hover and "surface-2" not in active


# single-line marks of a fixed height, not text to read in lines
TIGHT_TEXT_ALLOW = (
    ".help-tip",
    ".correct-strokes .stroke-num text",
    ".glist-count, .count-chip",
    ".need-chip",
    ".key-hint",
    ".bar-badge",
)  # single-line marks of a fixed height


def test_small_text_has_room_between_its_lines():
    """Text under 15 px has a line-height of 1.4 or more (the text-spacing audit of 16 December)."""
    css = without_comments((SRC / "index.css").read_text(encoding="utf-8"))
    tight = []
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        fs = re.search(r"font-size:\s*([\d.]+)(rem|px|em)", body) or re.search(r"font:\s*\d*\s*([\d.]+)(rem|px)/", body)
        lh = re.search(r"line-height:\s*([\d.]+)\s*(?:;|$)", body) or re.search(r"font:[^;]*?/([\d.]+)\s", body)
        if not fs or not lh or " ".join(sel.split()) in TIGHT_TEXT_ALLOW:
            continue
        size = float(fs.group(1)) * (16 if fs.group(2) in ("rem", "em") else 1)
        if size < 15 and float(lh.group(1)) < 1.4:
            tight.append(sel.strip())
    assert not tight


def _motion_tokens() -> dict[str, float]:
    text = (SRC / "motion.ts").read_text(encoding="utf-8")
    block = re.search(r"export const MOTION = \{(.*?)\}", text, re.S).group(1)
    return {k: float(v) for k, v in re.findall(r"(\w+):\s*(-?\d*\.?\d+)", block)}


def test_the_motion_tokens():
    """One set of timings for the whole app (frontend/src/motion.ts); exits 20-25 % shorter than their entries."""
    t = _motion_tokens()
    assert (t["popIn"], t["popOut"], t["popScale"]) == (160, 120, 0.95)
    assert (t["dialogIn"], t["dialogOut"], t["dialogScale"]) == (200, 160, 0.97)
    assert (t["move"], t["page"], t["pageRise"], t["tile"], t["tileRise"], t["tileStagger"], t["tileMax"]) == (200, 120, 4, 240, 8, 40, 8)
    assert (t["fill"], t["fillStagger"], t["row"], t["rowStagger"], t["rowMax"]) == (400, 30, 160, 30, 12)
    assert (t["press"], t["pressScale"], t["pulse"], t["pulseScale"], t["icon"], t["iconBlur"]) == (100, 0.97, 300, 1.03, 150, 2)
    assert (t["swap"], t["tooltip"], t["reduced"]) == (120, 100, 80)
    assert t["say"] == 150
    assert (t["peekOut"], t["peekIn"]) == (80, 120)  # one after the other
    assert (t["viewOut"], t["viewIn"], t["viewRise"], t["viewMove"]) == (120, 180, 4, 220)
    assert [t[k] for k in ("note", "noteFade", "noteDelay", "noteDrop", "noteRing", "noteRingSize")] == [240, 200, 80, 6, 600, 9]
    for into, out in (("popIn", "popOut"), ("dialogIn", "dialogOut"), ("move", "moveOut")):
        assert 0.75 <= t[out] / t[into] <= 0.8, (into, out)


def test_popovers_menus_and_dialogs_animate_transform_and_opacity_only():
    """Motion, not CSS (components/Presence.tsx): from where they are when reversed midway, on the tokens; only
    opacity, scale and a slide move. The stylesheet keeps no transition or keyframes of their own."""
    presence = without_comments((SRC / "components" / "Presence.tsx").read_text(encoding="utf-8"))
    for token in ("popIn", "popOut", "popScale", "dialogIn", "dialogOut", "dialogScale", "move", "moveOut"):
        assert f"MOTION.{token}" in presence, token
    assert "reducedTween()" in presence
    for values in re.findall(r"\{\s*((?:opacity|scale|x|y)\s*:[^{}]*)\}", presence):
        assert set(re.findall(r"(?:^|,)\s*([A-Za-z]\w*)\s*:", values)) <= {"opacity", "scale", "x", "y"}, values
    assert "prefersReducedMotion()" in presence
    css = without_comments((SRC / "index.css").read_text(encoding="utf-8"))
    for sel in (r"\.pop-anim", r"\.backdrop-anim"):
        for m in re.finditer(r"(?m)^[^{}]*" + sel + r"[^{]*\{([^}]*)\}", css):
            assert "transition" not in m.group(1) and "animation" not in m.group(1), m.group(0)
    assert "@keyframes pop-in" not in css and "@keyframes pop-out" not in css


def test_blur_only_on_the_outgoing_icon():
    """The one blur besides shadows: 2 px on an icon on its way out (components/Moving.tsx, the 字 and » of the
    collapse button through --icon-blur)."""
    allowed = {"components/Moving.tsx", "motion.ts", "index.css"}
    found = {
        str(p.relative_to(SRC)).replace("\\", "/")
        for p in sources()
        if re.search(r"(?<![.\w])blur\(|--icon-blur", without_comments(p.read_text(encoding="utf-8")))
    }
    assert found <= allowed and "components/Moving.tsx" in found, found
    css = without_comments((SRC / "index.css").read_text(encoding="utf-8"))
    assert re.findall(r"filter:\s*blur\((var\([^)]*\)|[^)]*)\)", css) == ["var(--icon-blur)"]
    assert _motion_tokens()["iconBlur"] == 2


def _rules(css: str) -> list[tuple[bool, str, str]]:
    """(inside a reduced-motion block, selector, declarations) of every rule of the stylesheet."""
    out, stack, start = [], [], 0
    for m in re.finditer(r"[{}]", css):
        text = css[start : m.start()].strip()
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
    assert len(moving) >= 6 and moving - reduced == set()
    assert any(inside and head.split(",")[0].strip() == "*" and "transition: none !important" in body for inside, head, body in rules)
    # script animations go through prefersReducedMotion()
    for name in (
        "components/CardLayout.tsx",
        "components/GifPlayer.tsx",
        "components/WritingQuiz.tsx",
        "components/GroupedList.tsx",
        "components/Presence.tsx",
        "components/Moving.tsx",
        "components/Swap.tsx",
        "components/Peek.tsx",
        "components/useSwipeDismiss.ts",
        "App.tsx",
        "pages/Dashboard.tsx",
        "motion.ts",
    ):
        assert "prefersReducedMotion()" in (SRC / name).read_text(encoding="utf-8"), name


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
# allowlist: (file, the start of the block it stands in, why)
SPACING_ALLOW = [
    ("WritingQuiz.tsx", "HanziWriter.create(host.current, '?', {", "hanzi-writer's own option: the drawing's inset in its SVG, not CSS"),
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
        text = without_comments(p.read_text(encoding="utf-8"))
        found = [m for m in SPACING_CSS.finditer(text) if _raw_px(m.group(2) if p.suffix == ".css" else m.group(2).split("\n")[0])]
        if p.suffix in (".ts", ".tsx"):
            for m in SPACING_JS.finditer(text):
                v = m.group(2)
                number = re.fullmatch(r"-?\d*\.?\d+", v)  # React reads a bare number as px
                if (number and abs(float(v)) > 1) or (not number and _raw_px(v)):
                    found.append(m)
        for m in found:
            block = text[: text.rfind("{", 0, m.start()) + 1].splitlines()[-1]
            if not any(p.name == f and t in block for f, t, _ in SPACING_ALLOW):
                bad.append(f"{p.relative_to(ROOT)}: {m.group(0).strip()[:100]}")
    assert bad == []


def test_the_spacing_scan_catches_raw_values():
    assert _raw_px("8px 12px") == ["8", "12"] and _raw_px("1px 0 -1px") == []
    assert SPACING_CSS.search(".x { padding: 0 10px; }") and not SPACING_CSS.search(".x { scroll-margin: 10px; }")
    assert SPACING_JS.search("style={{ marginTop: 6 }}") and SPACING_JS.search("style={{ gap: '6px' }}")


def test_the_spacing_tokens_are_the_scale():
    css = (SRC / "index.css").read_text(encoding="utf-8")
    scale = dict(re.findall(r"--space-(\d):\s*(\d+)px", css))
    assert scale == {"1": "4", "2": "8", "3": "12", "4": "16", "5": "24", "6": "32", "7": "48"}


# What lies over what: the named --z-* tokens (index.css), at most a step or so beside one, never a raw number.
LAYERS = ["base", "sticky", "panel", "overlay", "popover", "toast", "tooltip"]
Z_VALUE = re.compile(r"(?:z-index\s*:|\bzIndex\s*[:=])\s*([^;}\n]+)")
Z_TOKEN = re.compile(rf"var\(--z-({'|'.join(LAYERS)})\)|calc\(var\(--z-({'|'.join(LAYERS)})\) [+-] \d\)")


def _raw_layers(text: str) -> list[str]:
    return [v for v in (m.group(1).strip() for m in Z_VALUE.finditer(text)) if not Z_TOKEN.fullmatch(v)]


def test_z_index_uses_only_the_tokens():
    bad = [f"{p.relative_to(ROOT)}: {v}" for p in sources() for v in _raw_layers(without_comments(p.read_text(encoding="utf-8")))]
    assert bad == []


def test_the_z_index_scan_catches_raw_values():
    assert _raw_layers(".x { z-index: 25; }") == ["25"] and _raw_layers("style={{ zIndex: 3 }}") == ["3"]
    assert _raw_layers(".x { z-index: var(--z-popover); } .y { z-index: calc(var(--z-panel) - 1); }") == []


def test_the_z_index_tokens_are_the_scale_in_order():
    css = (SRC / "index.css").read_text(encoding="utf-8")
    scale = [(name, int(value)) for name, value in re.findall(r"--z-(\w+):\s*(\d+)", css)]
    assert [name for name, _ in scale] == LAYERS
    values = [value for _, value in scale]
    assert all(b - a >= 10 for a, b in zip(values, values[1:]))  # room for the steps beside a token


def test_screen_heights_are_svh():
    """A phone's or tablet's 100vh is taller than what shows while the browser's address bar does. dvh only as what `--vvh` (the
    height a keyboard leaves, viewport.ts) falls back to."""
    unit = re.compile(r"(?<![\w.-])\d*\.?\d+(vh|dvh|lvh|vmin|vmax)\b")
    allowed = "var(--vvh, 100dvh)"
    css = without_comments((SRC / "index.css").read_text(encoding="utf-8"))
    assert css.count(allowed) == 2 and css.count("svh") >= 10
    found = [m.group(0) for m in unit.finditer(css.replace(allowed, ""))]
    for p in sources():
        if p.suffix in {".ts", ".tsx"} and ".test." not in p.name:
            found += [f"{p.name}: {m.group(0)}" for m in unit.finditer(without_comments(p.read_text(encoding="utf-8")))]
    assert found == []


# An empty place stays empty or says in a whole sentence what can be done there: never "No cards." A label, a button, a tooltip or a
# message while drawing ("Wrong stroke") is no sentence and has no full stop.
SHORT = re.compile(r"""(?:(?<=['"`>])|(?<=\}))\s*([A-Z][\w'’-]*(?: [\w'’-]+)?\.)\s*(?=['"`<])""")


def _short_sentences(text: str) -> list[str]:
    return SHORT.findall(text)


def test_no_sentences_of_two_words():
    bad = [
        f"{p.relative_to(ROOT)}: {t}"
        for p in sources()
        if p.suffix == ".tsx" and ".test." not in p.name
        for t in _short_sentences(without_comments(p.read_text(encoding="utf-8")))
    ]
    assert bad == []


def test_the_short_sentence_scan():
    assert _short_sentences('<p className="muted">No cards.</p> {x ? \'Imported.\' : "Not set."}') == ["No cards.", "Imported.", "Not set."]
    assert _short_sentences("<p>No cards are due.</p> 'Wrong stroke' <span>e.g.</span>") == []


# The browser's own tooltip is nowhere: `Tipped` and `TipButton` (TipButton.tsx). A component's own prop may be called `title`.
TAG = re.compile(r"<([a-z][\w-]*)(?=[\s>/])")


def _titled(text: str) -> list[str]:
    """HTML elements in JSX with a `title` attribute: from "<div" to the ">" that ends the tag, what is in braces or quotes left out."""
    bad = []
    for m in TAG.finditer(text):
        i, depth, quote, own = m.end(), 0, "", ""
        while i < len(text):
            c = text[i]
            if quote:
                quote = "" if c == quote else quote
            elif depth == 0 and c in "\"'":
                quote = c
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
            elif depth == 0 and c == ">":
                break
            elif depth == 0:
                own += c
            i += 1
        if re.search(r"\btitle\b", own):
            bad.append(text[m.start() : i + 1][:120])
    return bad


def test_no_element_has_the_browsers_tooltip():
    bad = []
    for p in sources():
        if p.suffix == ".css":
            continue
        text = without_comments(p.read_text(encoding="utf-8"))
        if p.suffix == ".tsx":
            bad += [f"{p.relative_to(ROOT)}: {t}" for t in _titled(text)]
        # set from code; the page's own title (document.title) is none
        bad += [f"{p.relative_to(ROOT)}: {t}" for t in re.findall(r"setAttribute\(\s*['\"]title['\"][^\n]*|(?<!document)\.title\s*=[^=][^\n]*", text)]
    assert bad == []
    assert "title:" not in (SRC / "components" / "sceneDoc.ts").read_text(encoding="utf-8").split("return [\n      'mark',")[1].split("] as ")[0]


def test_the_tooltip_scan():
    assert len(_titled("""<b title="x">a</b> <a onClick={() => a > b} title={c}>d</a> <input\n  title={f.tip} />""")) == 3
    assert _titled("""<Modal title="x"><p className="title">title= </p><div aria-label={title} onX={{ title: 1 }}></div></Modal>""") == []
