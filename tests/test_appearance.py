"""Appearance settings: the mode, a theme for each resolved mode and two fonts; the old single theme setting is
migrated once; unknown values fall back to the defaults instead of breaking the app."""

import json
import logging
from contextlib import closing

import pytest

from ziying import db
from ziying.settings import get_settings, update_settings

DEFAULTS = {
    "appearance_mode": "system",
    "light_theme": "sky",
    "dark_theme": "sky",
    "ui_font": "source-sans-3",
    "scene_font": "same",
    "background_patterns": "on",
}


def appearance(s):
    return {k: s[k] for k in DEFAULTS}


def migrated(tmp_path, rows: dict) -> tuple[dict, set[str]]:
    """A database of an earlier version with these setting rows, opened by this version."""
    tmp_path.mkdir(parents=True, exist_ok=True)
    path = tmp_path / "old.db"
    with closing(db.connect(path)) as c:
        db.init_db(c)
        c.execute("DELETE FROM setting")  # as before v0.4: only the old rows
        for k, v in rows.items():
            c.execute("INSERT INTO setting(key, value_json) VALUES (?, ?)", (k, json.dumps(v)))
        c.commit()
    with closing(db.connect(path)) as c:
        db.init_db(c)
        keys = {r[0] for r in c.execute("SELECT key FROM setting")}
        return appearance(get_settings(c)), keys


@pytest.mark.parametrize(
    "old, expected",
    [
        ("focus-light", {"appearance_mode": "light", "light_theme": "focus"}),
        ("focus-dark", {"appearance_mode": "dark", "dark_theme": "focus"}),
        ("classic-dark", {"appearance_mode": "dark", "dark_theme": "classic"}),
        ("focus-auto", {"appearance_mode": "system"}),
        ("something-else", {}),
    ],
)
def test_old_theme_setting_migrates(tmp_path, old, expected):
    s, keys = migrated(tmp_path, {"theme": old, "hanzi_font": "kai"})
    assert s == {**DEFAULTS, **expected}
    assert not {"theme", "hanzi_font"} & keys


@pytest.mark.parametrize(
    "old, expected",
    [
        ("system", {}),  # the old default counts as unset: Source Sans 3
        ("inter", {"ui_font": "inter"}),
        ("atkinson", {}),
        ("lexend", {}),  # no longer bundled (they lack pinyin letters)
        ("source-serif", {"scene_font": "source-serif-4"}),
    ],
)
def test_old_ui_font_migrates(tmp_path, old, expected):
    s, _ = migrated(tmp_path, {"theme": "focus-auto", "ui_font": old})
    assert s == {**DEFAULTS, **expected}
    if old not in ("atkinson", "lexend", "source-serif"):
        return
    s, _ = migrated(tmp_path / "alone", {"ui_font": old})  # an old-only id is recognised without a theme row
    assert s == {**DEFAULTS, **expected}


def test_unset_values_get_the_defaults_and_the_migration_runs_once(tmp_path):
    s, keys = migrated(tmp_path, {})
    assert s == DEFAULTS and keys == set()  # a new database holds no setting rows
    path = tmp_path / "old.db"
    with closing(db.connect(path)) as c:
        update_settings(c, {"ui_font": "system"})  # chosen in v0.4: must survive the next start
        c.commit()
    with closing(db.connect(path)) as c:
        db.init_db(c)
        assert get_settings(c)["ui_font"] == "system"


def test_the_user_database_of_today_keeps_its_look(tmp_path):
    """Focus dark with the system font -> mode dark, dark theme Focus, Source Sans 3."""
    s, _ = migrated(tmp_path, {"theme": "focus-dark", "ui_font": "system", "hanzi_font": "sans"})
    assert s == {**DEFAULTS, "appearance_mode": "dark", "dark_theme": "focus"}


def test_settings_api(client):
    assert appearance(client.get("/api/settings").json()["settings"]) == DEFAULTS
    patch = {
        "appearance_mode": "light",
        "light_theme": "ink",
        "dark_theme": "porcelain",
        "ui_font": "ibm-plex-sans",
        "scene_font": "literata",
        "background_patterns": "subtle",
    }
    r = client.put("/api/settings", json=patch)
    assert r.status_code == 200 and appearance(r.json()["settings"]) == patch
    assert client.put("/api/settings", json={"background_patterns": "off"}).json()["settings"]["background_patterns"] == "off"
    for bad in (
        {"appearance_mode": "auto"},
        {"light_theme": "neon"},
        {"ui_font": "Comic Sans"},
        {"scene_font": "fangsong"},
        {"ui_font": "atkinson-next"},
        {"background_patterns": "strong"},
        {"background_patterns": True},
    ):
        assert client.put("/api/settings", json=bad).status_code == 400, bad
    # an old front end or backup sending the single theme setting
    r = client.put("/api/settings", json={"theme": "classic-dark"})
    assert r.status_code == 200
    assert appearance(r.json()["settings"])["dark_theme"] == "classic"
    assert appearance(r.json()["settings"])["appearance_mode"] == "dark"


def test_unknown_stored_values_fall_back_and_are_logged_once(tmp_path, caplog):
    with closing(db.connect(tmp_path / "x.db")) as c:
        db.init_db(c)
        c.execute("INSERT OR REPLACE INTO setting(key, value_json) VALUES ('dark_theme', '\"neon\"'), ('scene_font', '\"papyrus\"')")
        with caplog.at_level(logging.WARNING, logger="ziying.settings"):
            first = get_settings(c)
            second = get_settings(c)
        assert first["dark_theme"] == second["dark_theme"] == "sky"
        assert first["scene_font"] == "same"
        assert len([r for r in caplog.records if "neon" in r.getMessage()]) == 1


def test_built_index_html_sets_the_theme_before_the_app_loads():
    """The inline script is the first thing in <head>, ahead of the styles and the module script."""
    from pathlib import Path

    html = Path(__file__).resolve().parents[1] / "src" / "ziying" / "static" / "index.html"
    if not html.exists():
        pytest.skip("no built front end")
    text = html.read_text(encoding="utf-8")
    boot = text.index("ziying.appearance")
    assert boot < text.index('<style id="ziying-theme">') < text.index('type="module"')
    assert "data-theme" in text[: text.index("</head>")]
    assert 'rel="preload"' not in text and "woff2" not in text  # fonts load only when used
