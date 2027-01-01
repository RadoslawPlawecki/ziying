"""App settings stored as JSON values in the `setting` table, merged over defaults."""

from __future__ import annotations

import json
import logging
import sqlite3
from datetime import UTC
from typing import Any

from . import checks
from .scheduler import DEFAULT_PARAMS, make_scheduler

DEFAULTS: dict[str, Any] = {
    "scheduler": {"name": "sm2-steps", "params": {}},  # params override DEFAULT_PARAMS
    "new_per_day": 10,  # new cards per day, words not included
    "new_words_per_day": 5,  # new word cards per day, counted apart
    "word_unlock": "introduced",  # a word unlocks when its characters are: introduced | review | mastered
    "introduce_lowest_level_first": True,  # new cards only from the lowest level that still has new cards
    "labels_preset": "memory-palace",  # memory-palace | custom
    "labels": {},  # custom labels (used with the 'custom' preset), see labels.py
    # appearance: the mode (light, dark or following the system) and, apart from it, the theme family used
    # when the mode resolves to light and the one used when it resolves to dark (frontend/src/theme/themes.ts)
    "appearance_mode": "system",  # light | dark | system
    "light_theme": "sky",  # Sky after rain 雨过天青
    "dark_theme": "sky",  # Sky after rain, dark
    "sidebar_library_open": True,  # the Library section of the sidebar is unfolded
    "ui_font": "source-sans-3",  # font of the interface, bundled with the app (or the system's), see UI_FONTS
    "scene_font": "same",  # font of the scene text: the UI font or a bundled serif, see SCENE_FONTS
    "background_patterns": "on",  # the decorative theme patterns: on | subtle (half as strong) | off
    "day_start_hour": 4,
    "mastered_interval_days": 21,  # a character is mastered when all its cards are in review at >= this interval
    "autoplay_audio": True,  # play audio when the answer is shown
    "autoplay_gif": True,  # play the stroke GIF when the answer is shown
    "loop_gif": True,  # default: loop; off = play once, then hold the last frame
    "rating_sounds": True,  # a short synthesised tone when a card is rated
    "rating_sound_volume": 40,  # its volume, 0-100 %
    "quiz_good_max_mistakes": 0,  # writing quiz: up to this many mistakes suggests Good
    "quiz_hard_max_mistakes": 2,  # ...up to this many suggests Too hard; more (or 'show answer') suggests Incorrect
    # writing reviews: guided (checked stroke by stroke) or free (no checks, then compare); by_state is guided while a
    # card is new or in learning and free once it is in review. The review's Guided | Free control overrides it once
    "drawing_mode": "by_state",
}

MODES = ("light", "dark", "system")
THEMES = ("sky", "xuan", "focus", "ink", "dunhuang", "porcelain", "classic")  # the ids of frontend/src/theme/themes.ts
UI_FONTS = ("source-sans-3", "inter", "ibm-plex-sans", "system")  # each has every pinyin tone letter
SCENE_FONTS = ("same", "literata", "source-serif-4")  # the ids of frontend/src/theme/fonts.ts
PATTERNS = ("on", "subtle", "off")
DRAWING_MODES = ("by_state", "guided", "free")
CHOICES = {
    "appearance_mode": MODES,
    "light_theme": THEMES,
    "dark_theme": THEMES,
    "ui_font": UI_FONTS,
    "scene_font": SCENE_FONTS,
    "background_patterns": PATTERNS,
    "drawing_mode": DRAWING_MODES,
}
INT_SETTINGS = (
    "new_per_day",
    "new_words_per_day",
    "day_start_hour",
    "mastered_interval_days",
    "quiz_good_max_mistakes",
    "quiz_hard_max_mistakes",
    "rating_sound_volume",
)
REMOVED = ("reviews_per_day", "daily_goal")
log = logging.getLogger(__name__)
_logged: set[tuple[str, str]] = set()
BOOL_SETTINGS = ("introduce_lowest_level_first", "autoplay_audio", "autoplay_gif", "loop_gif", "rating_sounds", "sidebar_library_open")


def get_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    out = json.loads(json.dumps(DEFAULTS))
    for row in conn.execute("SELECT key, value_json FROM setting"):
        if row["key"] in DEFAULTS:
            out[row["key"]] = json.loads(row["value_json"])
    name = out["scheduler"].get("name", "sm2-steps")
    params = {**DEFAULT_PARAMS.get(name, {}), **(out["scheduler"].get("params") or {})}
    out["scheduler"] = {"name": name, "params": params}
    for key, allowed in CHOICES.items():
        # an unknown theme or font (a newer app's, a hand-edited database) falls back to the default
        if out[key] not in allowed:
            if (key, repr(out[key])) not in _logged:
                _logged.add((key, repr(out[key])))
                log.warning("Unknown %s %r: using the default %r", key, out[key], DEFAULTS[key])
            out[key] = DEFAULTS[key]
    return out


# ------------------------------------------------------------------ appearance before v0.4
# One `theme` setting (focus-auto | focus-light | focus-dark | classic-dark) and a `hanzi_font`. They map to the
# mode and the theme for that mode; a fixed light or dark choice keeps its mode, so the app looks the same.
OLD_THEMES: dict[str, dict[str, str]] = {
    "focus-auto": {"appearance_mode": "system"},
    "focus-light": {"appearance_mode": "light", "light_theme": "focus"},
    "focus-dark": {"appearance_mode": "dark", "dark_theme": "focus"},
    "classic-dark": {"appearance_mode": "dark", "dark_theme": "classic"},
}
# old UI fonts: "system" was the default, so it counts as unset (-> Source Sans 3); Atkinson Hyperlegible and
# Lexend are no longer bundled (no ǎ/ǖ… letters) and also fall back; Source Serif 4 is now a scene font only
OLD_UI_FONTS: dict[str, dict[str, str]] = {
    "system": {},
    "inter": {"ui_font": "inter"},
    "atkinson": {},
    "lexend": {},
    "source-serif": {"scene_font": "source-serif-4"},
}


def appearance_from_old(theme: Any = None, ui_font: Any = None) -> dict[str, str]:
    """The v0.4 settings for an old theme and UI font; unknown old values give nothing (the defaults)."""
    return {**OLD_THEMES.get(str(theme), {}), **OLD_UI_FONTS.get(str(ui_font), {})}


def migrate_appearance(conn: sqlite3.Connection) -> None:
    """Translate the appearance settings of earlier versions. Runs inside init_db's transaction at every start
    and changes nothing once done: a `theme` row exists only before v0.4, and so do the old font ids. A stored
    "system" counts as the old default only next to an old theme row (on its own it may be a v0.4 choice)."""
    rows = {r[0]: json.loads(r[1]) for r in conn.execute("SELECT key, value_json FROM setting WHERE key IN ('theme', 'ui_font', 'hanzi_font')")}
    font = rows.get("ui_font")
    old_font = font if font in OLD_UI_FONTS and ("theme" in rows or font not in UI_FONTS) else None
    if "theme" not in rows and old_font is None and "hanzi_font" not in rows:
        return
    conn.execute("DELETE FROM setting WHERE key IN ('theme', 'hanzi_font')")
    if old_font is not None:
        conn.execute("DELETE FROM setting WHERE key = 'ui_font'")
    for key, value in appearance_from_old(rows.get("theme"), old_font).items():
        conn.execute("INSERT OR REPLACE INTO setting(key, value_json) VALUES (?, ?)", (key, json.dumps(value)))


# The default themes before v0.6. A stored value equal to them counts as unset: it moves to the new default.
OLD_DEFAULT_THEMES = {"light_theme": "sky", "dark_theme": "dunhuang"}


def migrate_default_themes(conn: sqlite3.Connection) -> None:
    """v0.5 -> v0.6, once (schema v9): drop a stored light or dark theme equal to the old default, so it
    follows the current default (Sky after rain); any other choice stays."""
    for key, value in OLD_DEFAULT_THEMES.items():
        conn.execute("DELETE FROM setting WHERE key = ? AND value_json = ?", (key, json.dumps(value)))


def update_settings(conn: sqlite3.Connection, patch: dict[str, Any]) -> dict[str, Any]:
    from . import labels

    # settings that no longer exist (a daily review cap and a daily goal: every due card is the goal) are
    # dropped quietly, so an older front end or a stored backup does not fail
    patch = {k: v for k, v in patch.items() if k not in REMOVED}
    if "theme" in patch:  # an older front end or a stored backup: the old single theme setting
        patch = {**appearance_from_old(patch.pop("theme")), **patch}
    if "free_drawing" in patch:  # the same for the switch that became drawing_mode
        patch = {"drawing_mode": "free" if patch.pop("free_drawing") is True else "by_state", **patch}
    unknown = set(patch) - set(DEFAULTS)
    if unknown:
        raise ValueError(f"Unknown settings: {', '.join(sorted(unknown))}")
    if "scheduler" in patch:
        _validate_scheduler(patch["scheduler"])
    for key in INT_SETTINGS:
        if key in patch:
            if isinstance(patch[key], str) or (n := checks.whole(patch[key], key)) is None or n < 0:
                raise ValueError(f"{key} must be a number of at least 0")
            patch[key] = n
    if "day_start_hour" in patch and not 0 <= patch["day_start_hour"] <= 23:
        raise ValueError("day_start_hour must be between 0 and 23")
    if "rating_sound_volume" in patch and not 0 <= patch["rating_sound_volume"] <= 100:
        raise ValueError("rating_sound_volume must be between 0 and 100")
    if "mastered_interval_days" in patch and patch["mastered_interval_days"] < 1:
        raise ValueError("mastered_interval_days must be at least 1")
    current = get_settings(conn)
    good = patch.get("quiz_good_max_mistakes", current["quiz_good_max_mistakes"])
    hard = patch.get("quiz_hard_max_mistakes", current["quiz_hard_max_mistakes"])
    if hard < good:
        raise ValueError("The Too hard limit must be at least the Good limit")
    if "word_unlock" in patch and patch["word_unlock"] not in ("introduced", "review", "mastered"):
        raise ValueError("word_unlock must be one of introduced, review, mastered")
    for key, allowed in CHOICES.items():
        if key in patch and patch[key] not in allowed:
            raise ValueError(f"{key} must be one of {', '.join(allowed)}")
    if "labels_preset" in patch and patch["labels_preset"] not in labels.PRESET_NAMES:
        raise ValueError(f"labels_preset must be one of {', '.join(labels.PRESET_NAMES)}")
    if "labels" in patch:
        patch = {**patch, "labels": labels.clean_custom(patch["labels"])}
    for key in BOOL_SETTINGS:
        if key in patch and not isinstance(patch[key], bool):
            raise ValueError(f"{key} must be true or false")
    for key, value in patch.items():
        conn.execute(
            "INSERT INTO setting(key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            (key, json.dumps(value, ensure_ascii=False)),
        )
    if "day_start_hour" in patch and patch["day_start_hour"] != current["day_start_hour"]:
        from .db import reanchor_review_due

        reanchor_review_due(conn, int(patch["day_start_hour"]))  # due dates move to the new day start
    return get_settings(conn)


MOST = 1_000_000  # of a parameter: in days almost 3,000 years, so every date stays one that can be written


def _validate_scheduler(chosen: Any) -> None:
    """Numbers where numbers belong, and then the scheduler runs on sample cards: bad parameters fail here, not mid-review."""
    from datetime import datetime

    from .scheduler import CardState, ReviewContext

    name = chosen.get("name", "sm2-steps") if isinstance(chosen, dict) else None
    params = (chosen.get("params") or {}) if isinstance(chosen, dict) else None
    if not isinstance(name, str) or not isinstance(params, dict):
        raise ValueError("scheduler must be an object with a name and its params")
    for key, usual in DEFAULT_PARAMS.get(name, {}).items():
        value = params.get(key, usual)
        if value is None and usual is None:
            continue
        for x in value if isinstance(usual, list) and isinstance(value, list) else [value]:
            if isinstance(value, list) != isinstance(usual, list) or isinstance(x, bool) or not isinstance(x, (int, float)) or abs(x) > MOST:
                raise ValueError(f"Invalid scheduler parameters: {key} must be {'a list of numbers' if isinstance(usual, list) else 'a number'} up to {MOST:,}")
    sched = make_scheduler(name, params)
    ctx = ReviewContext(now=datetime.now(UTC))
    try:
        for card in (
            CardState(),
            CardState(state="review", interval_days=10, ease=2.0, reps=3),
            CardState(state="relearning", interval_days=2, ease=2.0, reps=4, step=0),
        ):
            sched.preview(card, ctx)
    except Exception as e:
        raise ValueError(f"Invalid scheduler parameters: {e}") from None


def scheduler_from_settings(settings: dict[str, Any]):
    sch = settings["scheduler"]
    return make_scheduler(sch["name"], sch["params"])
