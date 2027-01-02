"""Pinyin -> recording file names, CC-CEDICT parsing, automatic audio, stroke data, playback payloads,
the media still missing and `ziying setup` (with fake downloads)."""

import hashlib
import io
import json
import tarfile
import time
import zipfile
from contextlib import closing

import pytest
from conftest import FIXTURES, install_fake_resources, post, upload

from ziying import cedict, db, importer, pronounce, reviews
from ziying.pinyin import check_pinyin_tone, numbered, pinyin_to_audio_file, split_tone, to_marked, word_to_marked
from ziying.settings import get_settings


# ------------------------------------------------------------------ 7a. syllable file mapping
@pytest.mark.parametrize(
    "syllable,expected",
    [
        ("tǔ", "tu3.mp3"),
        ("tu3", "tu3.mp3"),
        ("zuò", "zuo4.mp3"),
        ("zuo4", "zuo4.mp3"),
        ("shí", "shi2.mp3"),
        ("lǜ", "luu4.mp3"),
        ("lü4", "luu4.mp3"),
        ("lu:4", "luu4.mp3"),
        ("lv4", "luu4.mp3"),
        ("nüè", "nuue4.mp3"),
        ("nüe4", "nuue4.mp3"),
        ("nu:e4", "nuue4.mp3"),
        ("Tǔ", "tu3.mp3"),
        ("de5", "de5.mp3"),
        ("de", "de5.mp3"),
    ],
)
def test_pinyin_to_audio_file(syllable, expected):
    assert pinyin_to_audio_file(syllable) == expected


def test_neutral_tone_falls_back_from_5_to_no_digit_to_none():
    have = frozenset({"de5.mp3", "de.mp3", "ma.mp3", "zi.mp3", "tu3.mp3"})
    assert pinyin_to_audio_file("de", have) == "de5.mp3"  # X5 first
    assert pinyin_to_audio_file("ma5", have) == "ma.mp3"  # then X
    assert pinyin_to_audio_file("zi0", have) == "zi.mp3"  # 0 also means neutral
    assert pinyin_to_audio_file("le", have) is None  # then none
    assert pinyin_to_audio_file("tú", have) is None  # a toned syllable has no fallback
    assert pinyin_to_audio_file("not pinyin!", have) is None


def test_tone_mark_helpers():
    assert split_tone("lǜ") == ("lü", 4) and split_tone("Tu3") == ("tu", 3) and split_tone("ma") == ("ma", None)
    assert to_marked("lu:4") == "lǜ" and to_marked("gou3") == "gǒu" and to_marked("liu2") == "liú" and to_marked("gui4") == "guì"
    assert numbered("lǜ") == "lü4" and numbered("ma") == "ma5"
    assert check_pinyin_tone("tǔ", 3) is None and check_pinyin_tone("ma", 5) is None
    assert check_pinyin_tone("tu", 3) and check_pinyin_tone("tú", 3) and check_pinyin_tone("tu3", 3)


def test_the_pinyin_of_a_word_with_tone_numbers():
    assert word_to_marked("Bei3 jing1") == "Běijīng" and word_to_marked("ren2kou3") == "rénkǒu"


@pytest.mark.parametrize("read", [word_to_marked, split_tone])
@pytest.mark.parametrize("text", ["a1" + "b" * 29_998, "b" * 29_998 + "1x", "好" * 29_999 + "1"], ids=["a number first", "a letter last", "hanzi"])
def test_long_text_that_is_not_pinyin_is_refused_at_once(read, text):
    start = time.perf_counter()
    with pytest.raises(ValueError, match="pinyin"):
        read(text)
    assert time.perf_counter() - start < 0.5


# ------------------------------------------------------------------ CC-CEDICT parsing
def test_cedict_parsing(tmp_path):
    lines = (FIXTURES / "cedict_sample.u8").read_text(encoding="utf-8").splitlines()
    assert cedict.header(lines)["date"] == "2026-12-01T00:00:00Z"
    readings = cedict.single_char_readings(lines)
    assert list(readings["土"]) == ["tu3"]  # 'Tu3' (surname) and 'tu3' are one reading
    assert readings["土"]["tu3"][:2] == ["surname Tu", "earth"]
    assert list(readings["吐"]) == ["tu3", "tu4"] and list(readings["干"]) == ["gan1", "gan4"]
    assert "lu:4" in readings["绿"] and "綠" in readings  # traditional forms are indexed too
    assert "土地" not in readings  # single characters only
    info = cedict.build_db(FIXTURES / "cedict_sample.u8", tmp_path / "c.db")
    assert info["date"] == "2026-12-01T00:00:00Z"
    tu = cedict.lookup(tmp_path / "c.db", "土")
    assert len(tu) == 1 and tu[0]["marked"] == "tǔ" and tu[0]["tone"] == 3 and tu[0]["short_gloss"].startswith("earth")
    lv = {r["numbered"]: r for r in cedict.lookup(tmp_path / "c.db", "绿")}
    assert lv["lu:4"]["marked"] == "lǜ" and lv["lu:4"]["short_gloss"] == "green"
    assert cedict.short_gloss(["surname Gan", "dry", "to do"]) == "dry; to do"
    # pointers to other entries and references inside a gloss are dropped (feedback of 16 December)
    assert cedict.short_gloss(["erhua variant of 一點|一点[yi1 dian3]", "a bit"]) == "a bit"
    assert cedict.short_gloss(["also pr. [shang4 mian5]", "above; the aforementioned"]) == "above; the aforementioned"
    assert cedict.short_gloss(["see 上面|上面[shang4 mian4]", "variant of 跡|迹[ji4]", "CL:個|个[ge4]", "trace"]) == "trace"
    assert cedict.short_gloss(["a small amount (Taiwan pr. for 一點|一点[yi1 dian3])"]) == "a small amount"
    # only pointers: a reading's hint keeps them, a word's meaning stays empty
    assert cedict.short_gloss(["variant of 跡|迹[ji4]"]) == "variant of 跡|迹[ji4]"
    assert cedict.short_gloss(["variant of 跡|迹[ji4]", "see 跡[ji4]"], fallback=False) == ""


# ------------------------------------------------------------------ 7b. attaching audio in the editor
def test_dictionary_suggests_readings_with_their_recordings(client):
    install_fake_resources(client.home)
    tu = client.get("/api/dictionary/土").json()
    assert tu["dictionary_installed"] and not tu["several"]
    assert [(r["pinyin"], r["syllable"], r["audio_url"]) for r in tu["readings"]] == [("tǔ", "tu3", "/resources/audio/tu3.mp3")]
    assert tu["stroke_data_url"] == "/resources/strokes/土.json"
    for ch, expected in (("吐", ["tǔ", "tù"]), ("肚", ["dǔ", "dù"]), ("干", ["gān", "gàn"])):
        d = client.get(f"/api/dictionary/{ch}").json()
        assert d["several"] and [r["pinyin"] for r in d["readings"]] == expected  # 多音字: the user chooses
        assert all(r["audio_url"] for r in d["readings"]) and all(r["short_gloss"] for r in d["readings"])
    green = {r["pinyin"]: r for r in client.get("/api/dictionary/绿").json()["readings"]}
    assert green["lǜ"]["audio_url"] == "/resources/audio/luu4.mp3"  # ü is 'uu'; CC-CEDICT writes 'u:'
    assert client.get("/resources/audio/tu3.mp3").content == b"ID3tu3"
    # a pinyin typed by hand finds its recording
    assert client.get("/api/recording", params={"pinyin": "zuò", "tone": "4"}).json()["audio_url"] == "/resources/audio/zuo4.mp3"
    assert client.get("/api/recording", params={"pinyin": "lü", "tone": "4"}).json()["syllable"] == "lü4"
    assert client.get("/api/recording", params={"pinyin": "xyz", "tone": "1"}).json()["audio_url"] is None


def test_without_resources_everything_degrades_gracefully(loaded):
    d = loaded.get("/api/dictionary/土").json()
    assert not d["dictionary_installed"] and d["readings"] == [] and d["stroke_data_url"] is None
    cid = loaded.get("/api/content/characters").json()[0]["id"]
    r = loaded.put(f"/api/content/characters/{cid}", json={"audio_auto": "tu3"})  # no recording: saving still works
    assert r.status_code == 200 and r.json()["audio"] == []
    status = loaded.get("/api/resources").json()
    assert [x["installed"] for x in status["resources"]] == [False, False, False]


def make_tu(client, pinyin="tǔ", tone=3, **extra):
    post(client, "/api/content/guests", {"initial": "t-", "name": "Guest T"})
    p = post(client, "/api/content/places", {"final": "-u", "name": "Place U"})
    for t, n in ((3, "Spot three"), (4, "Spot four"), (1, "Spot one")):
        client.put(f"/api/content/places/{p['id']}/spots/{t}", json={"name": n})
    post(client, "/api/content/objects", {"glyph": "十", "meaning": "Crossing"})
    return post(
        client,
        "/api/content/characters",
        {"hanzi": "土", "keyword": "Clay", "pinyin": pinyin, "tone": tone, "level": 1, "guest": "t-", "place": "-u", "objects": ["十"], "scene": "S", **extra},
    )


def test_attached_recording_is_stored_on_save_and_follows_pinyin(client):
    install_fake_resources(client.home)
    ch = make_tu(client, audio_auto="tu3", reading="tu3")
    assert [(a["source"], a["path"]) for a in ch["audio"]] == [("auto", "audio/syllables/tu3.mp3")]
    assert (client.home / "media" / "audio" / "syllables" / "tu3.mp3").read_bytes() == b"ID3tu3"  # copied into media/
    assert ch["reading"] == "tu3"
    # pinyin changed by hand: the attached recording follows
    ch = client.put(f"/api/content/characters/{ch['id']}", json={"pinyin": "tù", "tone": 4}).json()
    assert [a["path"] for a in ch["audio"]] == ["audio/syllables/tu4.mp3"]
    # your own recording replaces it; removing it is possible
    r = client.post("/api/media", files={"file": ("mine.mp3", io.BytesIO(b"ID3mine"))}, data={"kind": "audio", "character_id": str(ch["id"])})
    assert [a["source"] for a in r.json()["audio"]] == ["user"]
    ch = client.put(f"/api/content/characters/{ch['id']}", json={"pinyin": "tǔ", "tone": 3}).json()
    assert [a["source"] for a in ch["audio"]] == ["user"]  # your own file is not replaced by a pinyin change
    ch = client.put(f"/api/content/characters/{ch['id']}", json={"audio_remove": True}).json()
    assert ch["audio"] == []


@pytest.mark.parametrize(
    "setting, by_state",
    [
        ("by_state", {"new": "guided", "learning": "guided", "relearning": "guided", "review": "free"}),
        ("guided", dict.fromkeys(["new", "learning", "relearning", "review"], "guided")),
        ("free", dict.fromkeys(["new", "learning", "relearning", "review"], "free")),
    ],
)
def test_the_drawing_mode_a_writing_card_starts_in(client, setting, by_state):
    """drawing_mode: by the card's state (the default), always guided or always free. The stroke data is served in
    both modes, for the check or for the correct character beside the drawing."""
    install_fake_resources(client.home)
    make_tu(client)
    assert client.get("/api/settings").json()["settings"]["drawing_mode"] == "by_state"
    assert client.put("/api/settings", json={"drawing_mode": setting}).status_code == 200
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["scene_write"]})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert (card["drawing"], card["strokes"]) == (by_state["new"], True)
    assert client.get(f"/api/cards/{card['card_id']}/strokes").json()["medians"]
    with closing(db.connect()) as c:
        row = dict(c.execute("SELECT * FROM card WHERE id = ?", (card["card_id"],)).fetchone())
        s = get_settings(c)
    assert {st: reviews.drawing_mode({**row, "state": st}, s, True) for st in by_state} == by_state
    # a mastered card is a card in review with a long interval; without stroke data there is nothing to guide
    assert reviews.drawing_mode({**row, "state": "review", "interval_days": 90}, s, True) == by_state["review"]
    assert {reviews.drawing_mode({**row, "state": st}, s, False) for st in by_state} == {"free"}


def test_drawing_mode_replaces_the_free_drawing_switch(client):
    put = lambda body: client.put("/api/settings", json=body)  # noqa: E731
    assert put({"drawing_mode": "never"}).status_code == 400
    # an older front end still sends the switch
    assert put({"free_drawing": True}).json()["settings"]["drawing_mode"] == "free"
    assert put({"free_drawing": False}).json()["settings"]["drawing_mode"] == "by_state"
    assert "free_drawing" not in client.get("/api/settings").json()["settings"]


@pytest.mark.parametrize("old, mode", [(True, "free"), (False, "by_state"), (None, "by_state")])
def test_the_migration_turns_free_drawing_into_drawing_mode(client, old, mode):
    with closing(db.connect()) as c:
        if old is not None:
            c.execute("INSERT INTO setting(key, value_json) VALUES ('free_drawing', ?)", (json.dumps(old),))
        for _ in range(2):
            c.execute("PRAGMA user_version = 13")
            db.init_db(c)
            assert db.schema_version(c) == db.SCHEMA_VERSION
            assert get_settings(c)["drawing_mode"] == mode
            assert not c.execute("SELECT 1 FROM setting WHERE key = 'free_drawing'").fetchone()


def test_a_full_export_with_free_drawing_restores_as_drawing_mode(client, tmp_path, monkeypatch):
    with closing(db.connect()) as c:
        data = importer.export_full(c)
    data["table_setting"] = [{"key": "free_drawing", "value_json": "true"}]
    monkeypatch.setenv("ZIYING_HOME", str(tmp_path / "copy"))
    db.ensure_layout()
    with closing(db.connect()) as c:
        db.init_db(c)
        importer.restore_full(c, data)
        assert get_settings(c)["drawing_mode"] == "free"


def test_answer_payload_has_media_and_the_prompt_never_does(client):
    install_fake_resources(client.home)
    ch = make_tu(client, audio_auto="tu3")
    gif = b"GIF89a\x01\x00\x01\x00\x00\x00\x00;"
    client.post("/api/media", files={"file": ("tu.gif", io.BytesIO(gif))}, data={"kind": "stroke", "character_id": str(ch["id"])})
    sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["scene_read", "scene_write"]})["session_id"]
    seen = []
    for _ in range(2):
        n = client.get(f"/api/sessions/{sid}/next")
        body = n.text
        card = n.json()["card"]
        assert "/media/" not in body and "/resources/" not in body and "tu3" not in body  # prompt side: no media
        if card["kind"] == "scene_write":
            assert "土" not in body and card["prompt"] == {"keyword": "Clay"} and card["drawing"] == "guided"
            assert client.get(f"/api/cards/{card['card_id']}/strokes").json()["strokes"]  # quiz data, character not in the URL
        else:
            assert card["prompt"] == {"hanzi": "土", "has_scene": True, "other_readings": []} and card["drawing"] is None
        ans = client.get(f"/api/cards/{card['card_id']}/answer").json()
        assert ans["media"]["audio"] == "/media/audio/syllables/tu3.mp3" and ans["media"]["gif"].startswith("/media/strokes/")
        assert ans["item"]["spot"]["name"] == "Spot three" and ans["item"]["guest"]["category"] is None
        seen.append(card["kind"])
        post(client, f"/api/sessions/{sid}/answer", {"card_id": card["card_id"], "rating": 3, "quiz_mistakes": 1})
    assert sorted(seen) == ["scene_read", "scene_write"]
    hist = client.get(f"/api/cards/{card['card_id']}/history").json()["history"]
    assert hist[0]["quiz_mistakes"] == 1  # stored in the review log
    # guest cards have no audio or GIF
    sid = post(client, "/api/sessions", {"kinds": ["guest"]})["session_id"]
    g = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert client.get(f"/api/cards/{g['card_id']}/answer").json()["media"] == {"audio": None, "gif": None}
    assert client.get(f"/api/cards/{g['card_id']}/strokes").status_code == 404


def test_playback_settings(client):
    s = client.get("/api/settings").json()["settings"]
    assert (s["autoplay_audio"], s["autoplay_gif"], s["loop_gif"]) == (True, True, True)  # the GIF loops by default
    assert (s["quiz_good_max_mistakes"], s["quiz_hard_max_mistakes"]) == (0, 2)
    s = client.put("/api/settings", json={"autoplay_audio": False, "autoplay_gif": False}).json()["settings"]
    assert not s["autoplay_audio"] and not s["autoplay_gif"]
    assert client.put("/api/settings", json={"quiz_hard_max_mistakes": -1}).status_code == 400
    assert client.put("/api/settings", json={"quiz_good_max_mistakes": 3}).status_code == 400  # above the Too hard limit


def add_rows(*rows):
    """Characters from before recordings were attached on saving: (hanzi, pinyin, tone)."""
    with closing(db.connect()) as c:
        c.executemany("INSERT INTO character(hanzi, keyword, pinyin, tone, level) VALUES (?, 'K', ?, ?, 1)", rows)


def audio_counts(client):
    return {c["hanzi"]: c["audio_count"] for c in client.get("/api/content/characters").json()}


def run_fill():
    with closing(db.connect()) as c:
        pronounce.FillJob().run(c)


def test_saving_a_character_adds_its_recording(client):
    install_fake_resources(client.home)
    ch = make_tu(client)  # nothing said about audio
    assert [(a["source"], a["path"]) for a in ch["audio"]] == [("auto", "audio/syllables/tu3.mp3")]
    put = lambda body: client.put(f"/api/content/characters/{ch['id']}", json=body).json()["audio"]  # noqa: E731
    assert put({"audio_remove": True}) == []
    assert put({"keyword": "Earth"}) == []  # removed, it stays removed ...
    assert [a["path"] for a in put({"pinyin": "tù", "tone": 4})] == ["audio/syllables/tu4.mp3"]  # ... until the pinyin changes
    assert put({"pinyin": "tū", "tone": 1}) == []  # no recording for it: never the old syllable's
    assert not list((client.home / "media").rglob("*.part"))


def test_importing_a_character_adds_its_recording(client):
    install_fake_resources(client.home)
    row = {"hanzi": "土", "keyword": "Clay", "pinyin": "tǔ", "tone": 3, "level": 1, "guest": "t-", "place": "-u", "objects": ["十"], "scene": "S"}
    data = {
        "guests": [{"initial": "t-", "name": "T"}],
        "objects": [{"glyph": "十", "meaning": "Crossing"}],
        "places": [{"final": "-u", "name": "U", "spots": [{"tone": t, "name": f"S{t}"} for t in (3, 4)]}],
        "characters": [row],
    }
    assert not upload(client, data, dry_run=True)["errors"]
    assert not (client.home / "media" / "audio" / "syllables").exists()  # a preview copies nothing
    assert upload(client, data, dry_run=False)["applied"]
    cid = client.get("/api/content/characters").json()[0]["id"]
    paths = lambda: [a["path"] for a in client.get(f"/api/content/characters/{cid}").json()["audio"]]  # noqa: E731
    assert paths() == ["audio/syllables/tu3.mp3"]
    client.put(f"/api/content/characters/{cid}", json={"audio_remove": True})
    upload(client, data, dry_run=False)
    assert paths() == []  # the same file again changes nothing
    upload(client, {"characters": [{**row, "pinyin": "tù", "tone": 4}]}, dry_run=False)
    assert paths() == ["audio/syllables/tu4.mp3"]


def test_the_one_time_fill_goes_on_after_an_interruption_and_then_never_runs_again(client, monkeypatch):
    add_rows(("土", "tǔ", 3), ("坐", "zuò", 4), ("㐀", "qiū", 1), ("吐", None, None))
    run_fill()  # no library yet: nothing to do, and not marked as done
    install_fake_resources(client.home)
    real, calls = pronounce.fill_recording, []

    def stops_at_the_second(conn, char_id):
        calls.append(char_id)
        if len(calls) == 2:
            raise KeyboardInterrupt
        return real(conn, char_id)

    monkeypatch.setattr(pronounce, "fill_recording", stops_at_the_second)
    with pytest.raises(KeyboardInterrupt):
        run_fill()
    assert audio_counts(client) == {"土": 1, "坐": 0, "㐀": 0, "吐": 0}
    monkeypatch.setattr(pronounce, "fill_recording", real)
    run_fill()  # the next start
    assert audio_counts(client) == {"土": 1, "坐": 1, "㐀": 0, "吐": 0}
    tu = next(c["id"] for c in client.get("/api/content/characters").json() if c["hanzi"] == "土")
    with closing(db.connect()) as c:
        c.execute("DELETE FROM audio WHERE character_id = ?", (tu,))
    run_fill()
    assert audio_counts(client)["土"] == 0  # removed by the user: it stays removed
    assert "recordings_filled" not in client.get("/api/settings").json()["settings"]


def test_the_fill_runs_in_the_background_and_never_replaces_audio(client):
    install_fake_resources(client.home)
    add_rows(("土", "tǔ", 3), ("坐", "zuò", 4))
    with closing(db.connect()) as c:
        c.execute("INSERT INTO audio(character_id, path, label, source) SELECT id, 'audio/mine.mp3', NULL, 'user' FROM character WHERE hanzi = '土'")
    job = pronounce.FillJob()
    assert job.start()
    job.thread.join(10)
    assert not job.thread.is_alive() and job.left == 0
    with closing(db.connect()) as c:
        assert sorted(r[0] for r in c.execute("SELECT path FROM audio")) == ["audio/mine.mp3", "audio/syllables/zuo4.mp3"]


def test_missing_media_lists_what_cannot_be_completed(client):
    get = lambda: client.get("/api/missing-media").json()  # noqa: E731
    add_rows(("土", "tǔ", 3), ("㐀", "qiū", 1))
    assert get() == {"audio_installed": False, "strokes_installed": False, "filling": 0, "gifs": [], "items": []}  # nothing downloaded yet
    install_fake_resources(client.home)
    run_fill()
    m = get()
    assert [(i["hanzi"], i["pinyin"], i["recording"], i["strokes"]) for i in m["items"]] == [("㐀", "qiū", True, True)]
    assert [g["glyph"] for g in m["gifs"]] == ["土"]  # the browser makes these
    with closing(db.connect()) as c:
        c.execute("DELETE FROM setting")
        c.execute("DELETE FROM audio")
        # while the job still adds 土's, only what will stay missing is listed
        assert [i["hanzi"] for i in pronounce.missing_media(c, filling=1)["items"]] == ["㐀"]
    # words have no recordings and are never listed
    post(client, "/api/content/words", {"text": "土土", "pinyin": "tǔtǔ", "meaning": "m", "level": 1})
    assert {i["hanzi"] for i in get()["items"]} == {"土", "㐀"}


# ------------------------------------------------------------------ 7a. setup (fake downloads)
def fake_downloads():
    audio = io.BytesIO()
    with zipfile.ZipFile(audio, "w") as z:
        for name in ("tu3.mp3", "luu4.mp3", "ma.mp3", "de5.mp3"):
            z.writestr(f"repo-abc/mp3/{name}", b"ID3" + name.encode())
        z.writestr("repo-abc/LICENSE", "This is free and unencumbered software released into the public domain.")
    strokes = io.BytesIO()
    with tarfile.open(fileobj=strokes, mode="w:gz") as t:
        for name, data in (
            ("package/土.json", b'{"strokes": [], "medians": []}'),
            ("package/ARPHICPL.TXT", b"ARPHIC PUBLIC LICENSE"),
            ("package/package.json", b"{}"),
            ("package/../evil.json", b"x"),
        ):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            t.addfile(info, io.BytesIO(data))
    dictionary = io.BytesIO()
    with zipfile.ZipFile(dictionary, "w") as z:
        z.writestr("cedict_ts.u8", (FIXTURES / "cedict_sample.u8").read_bytes())
    return {"audio": audio.getvalue(), "strokes": strokes.getvalue(), "cedict": dictionary.getvalue()}


def test_setup_verifies_downloads_and_installs_them(client, monkeypatch):
    from ziying import resources

    files = fake_downloads()
    pins = {
        "audio": resources.Resource(**{**resources.AUDIO.__dict__, "sha256": hashlib.sha256(files["audio"]).hexdigest()}),
        "strokes": resources.Resource(**{**resources.STROKES.__dict__, "sha256": hashlib.sha256(files["strokes"]).hexdigest(), "sha512_b64": None}),
        "cedict": resources.CEDICT,
    }
    by_url = {pins[k].url: files[k] for k in files}
    fetch = lambda url, progress=None: by_url[url]  # noqa: E731
    monkeypatch.setattr("shutil.which", lambda _: None)  # as if ffmpeg were not installed

    # a wrong checksum installs nothing
    monkeypatch.setattr(resources, "RESOURCES", (resources.Resource(**{**pins["audio"].__dict__, "sha256": "0" * 64}),))
    with pytest.raises(RuntimeError, match="Checksum mismatch"):
        resources.setup(fetch=fetch, log=lambda *_: None)
    assert not (client.home / "resources" / "audio").exists()

    monkeypatch.setattr(resources, "RESOURCES", tuple(pins.values()))
    logs = []
    done = resources.setup(fetch=fetch, log=logs.append)
    assert set(done) == {"audio", "strokes", "cedict"}
    assert any("keeping the MP3" in m for m in logs)  # no ffmpeg here
    assert sorted(p.name for p in (client.home / "resources" / "audio").iterdir()) == ["de5.mp3", "luu4.mp3", "ma.mp3", "tu3.mp3"]
    assert [p.name for p in (client.home / "resources" / "strokes").iterdir()] == ["土.json"]
    manifest = json.loads((client.home / "resources" / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["audio"]["sha256"] == hashlib.sha256(files["audio"]).hexdigest() and manifest["audio"]["format"] == "mp3"
    assert manifest["cedict"]["version"] == "2026-12-01T00:00:00Z"
    assert (client.home / "resources" / "licenses" / "stroke-data-ARPHICPL.txt").read_bytes() == b"ARPHIC PUBLIC LICENSE"
    assert client.get("/api/dictionary/土").json()["readings"][0]["audio_url"] == "/resources/audio/tu3.mp3"
    assert all(x["installed"] for x in client.get("/api/resources").json()["resources"])


def test_setup_converts_recordings_when_a_converter_is_available(client):
    from ziying import resources

    converted = []

    def convert(src, dst):
        converted.append(src.name)
        dst.write_bytes(b"OggS")
        return True

    info = resources.install_audio(fake_downloads()["audio"], log=lambda *_: None, convert=convert)
    assert info["format"] == "webm" and len(converted) == 4
    resources._write_manifest({"audio": info})
    assert resources.recording_name("tu3") == "tu3.webm" and resources.recording_name("ma5") == "ma.webm"


def test_setup_from_the_interface_needs_confirmation(client, monkeypatch):
    from ziying import resources

    assert client.post("/api/resources/setup", json={}).status_code == 400
    calls = []
    monkeypatch.setattr(resources.JOB, "start", lambda run=None: calls.append(1) or True)
    assert client.post("/api/resources/setup", json={"confirm": True}).json()["started"] and calls == [1]


def test_licences_page_lists_every_source(client):
    texts = client.get("/api/licenses").json()["texts"]
    assert "ARPHIC PUBLIC LICENSE" in texts["stroke-data-arphic-public-license"]
    assert "CC BY-SA 4.0" in texts["cc-cedict-attribution"]
    assert "public domain" in texts["recordings-unlicense"]
    assert "MIT License" in texts["ziying-mit"]
    for lib in ("hanzi-writer-mit", "gifenc-mit"):
        assert "MIT" in texts[lib] or "Permission is hereby granted" in texts[lib]


def test_audio_coverage_script_reports_missing_syllables(client, capsys):
    import importlib.util
    from pathlib import Path

    install_fake_resources(client.home)
    spec = importlib.util.spec_from_file_location("audio_coverage", Path(__file__).resolve().parents[1] / "scripts" / "audio_coverage.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.main(["--list"]) == 0
    out = capsys.readouterr().out
    assert "without a recording" in out


def test_a_syllable_points_to_its_guest_and_place():
    from ziying.pinyin import palace_candidates, split_initial

    assert split_initial("zhuang") == ("zh", "uang")
    assert split_initial("an") == ("", "an")
    assert palace_candidates("tǔ") == (["t"], ["u"])
    inits, finals = palace_candidates("shì")
    assert inits == ["sh"] and finals[0] == "ø" and finals[-1] == "i"
    inits, finals = palace_candidates("yuè")
    assert inits[0] == "y" and "ø" in inits and finals == ["ue"]  # üe folds to ue
    assert palace_candidates("ài")[0][0] == "ø"


def test_suggest_palace_only_picks_existing_items(client):
    for g in ({"initial": "t-", "name": "Thomas"}, {"initial": "Ø-", "name": "Oscar"}):
        assert client.post("/api/content/guests", json=g).status_code == 200
    for p in ({"final": "-u", "name": "Bakery"}, {"final": "-Ø", "name": "Meeting room"}):
        assert client.post("/api/content/places", json=p).status_code == 200
    r = client.get("/api/suggest/palace", params={"pinyin": "tǔ"}).json()
    assert r["guest"]["initial"] == "t-" and r["place"]["final"] == "-u"
    r = client.get("/api/suggest/palace", params={"pinyin": "shì"}).json()
    assert r["guest"] is None and r["place"]["final"] == "-Ø"  # no sh- guest yet: nothing is invented
    r = client.get("/api/suggest/palace", params={"pinyin": "ài"}).json()
    assert r["guest"]["initial"] == "Ø-" and r["place"] is None
    assert client.get("/api/suggest/palace", params={"pinyin": "x y"}).json() == {"guest": None, "place": None}


def test_suggest_palace_keeps_u_and_u_umlaut_apart(client):
    place = lambda py: (lambda p: p and p["final"])(client.get("/api/suggest/palace", params={"pinyin": py}).json()["place"])  # noqa: E731
    assert client.post("/api/content/places", json={"final": "-ü", "name": "Greenhouse"}).status_code == 200
    assert [place(p) for p in ("dù", "nǚ", "jū", "yú")] == [None, "-ü", "-ü", "-ü"]
    assert client.post("/api/content/places", json={"final": "-u", "name": "Flower shop"}).status_code == 200
    assert [place(p) for p in ("dù", "tǔ", "nǚ", "lǜ", "jū", "xǔ")] == ["-u", "-u", "-ü", "-ü", "-ü", "-ü"]


def test_suggest_palace_takes_the_longest_initial_among_your_guests(client):
    for g in ({"initial": "t-", "name": "Thomas"}, {"initial": "ti-", "name": "Tilda"}):
        assert client.post("/api/content/guests", json=g).status_code == 200
    for p in (
        {"final": "-Ø", "name": "Meeting room"},
        {"final": "-an", "name": "Bookshop"},
        {"final": "-a", "name": "Town hall"},
        {"final": "-i", "name": "Museum"},
        {"final": "-ian", "name": "Print shop"},
    ):
        assert client.post("/api/content/places", json=p).status_code == 200
    pair = lambda py: (lambda r: (r["guest"] and r["guest"]["initial"], r["place"] and r["place"]["final"]))(  # noqa: E731
        client.get("/api/suggest/palace", params={"pinyin": py}).json()
    )
    assert pair("tǐ") == ("ti-", "-Ø")  # ti- before t-, the empty rest is -Ø (not t- with -i)
    assert pair("tiān") == ("ti-", "-an")  # the rest, not the standard final -ian
    assert pair("tā") == ("t-", "-a")
    assert pair("ti3") == ("ti-", "-Ø")  # tone numbers too
