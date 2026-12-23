"""Pinyin -> recording file names, CC-CEDICT parsing, automatic audio, stroke data, playback payloads,
the bulk action and `ziying setup` (with fake downloads)."""

import hashlib
import io
import json
import tarfile
import zipfile

import pytest

from conftest import FIXTURES, install_fake_resources, post
from ziying import cedict
from ziying.pinyin import check_pinyin_tone, numbered, pinyin_to_audio_file, split_tone, to_marked


# ------------------------------------------------------------------ 7a. syllable file mapping
@pytest.mark.parametrize("syllable,expected", [
    ("tǔ", "tu3.mp3"), ("tu3", "tu3.mp3"), ("zuò", "zuo4.mp3"), ("zuo4", "zuo4.mp3"), ("shí", "shi2.mp3"),
    ("lǜ", "luu4.mp3"), ("lü4", "luu4.mp3"), ("lu:4", "luu4.mp3"), ("lv4", "luu4.mp3"), ("nüè", "nuue4.mp3"),
    ("nüe4", "nuue4.mp3"), ("nu:e4", "nuue4.mp3"), ("Tǔ", "tu3.mp3"), ("de5", "de5.mp3"), ("de", "de5.mp3"),
])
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
    assert cedict.short_gloss(["a little (Taiwan pr. for 一點|一点[yi1 dian3])"]) == "a little"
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
    post(client, "/api/content/guests", {"initial": "t-", "name": "Guest T", "category": "male"})
    p = post(client, "/api/content/places", {"final": "-u", "name": "Place U"})
    for t, n in ((3, "Spot three"), (4, "Spot four"), (1, "Spot one")):
        client.put(f"/api/content/places/{p['id']}/spots/{t}", json={"name": n})
    post(client, "/api/content/objects", {"glyph": "十", "meaning": "Cross"})
    return post(client, "/api/content/characters", {
        "hanzi": "土", "keyword": "Soil", "pinyin": pinyin, "tone": tone, "level": 1, "guest": "t-", "place": "-u",
        "objects": ["十"], "scene": "S", **extra})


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
    r = client.post("/api/media", files={"file": ("mine.mp3", io.BytesIO(b"ID3mine"))},
                    data={"kind": "audio", "character_id": str(ch["id"])})
    assert [a["source"] for a in r.json()["audio"]] == ["user"]
    ch = client.put(f"/api/content/characters/{ch['id']}", json={"pinyin": "tǔ", "tone": 3}).json()
    assert [a["source"] for a in ch["audio"]] == ["user"]  # your own file is not replaced by a pinyin change
    ch = client.put(f"/api/content/characters/{ch['id']}", json={"audio_remove": True}).json()
    assert ch["audio"] == []


def test_free_drawing_turns_the_writing_quiz_into_a_free_drawing(client):
    """The free_drawing setting: a writing card with stroke data is drawn freely (free) instead of checked stroke by
    stroke (quiz); the stroke data is still served, for the numbered strokes beside the drawing. Off by default."""
    install_fake_resources(client.home)
    make_tu(client)
    assert client.get("/api/settings").json()["settings"]["free_drawing"] is False

    def write_card():
        sid = post(client, "/api/sessions", {"mode": "new", "kinds": ["scene_write"]})["session_id"]
        return client.get(f"/api/sessions/{sid}/next").json()["card"]
    card = write_card()
    assert (card["quiz"], card["free"]) == (True, False)
    assert client.put("/api/settings", json={"free_drawing": True}).status_code == 200
    card = write_card()
    assert (card["quiz"], card["free"]) == (False, True)
    assert client.get(f"/api/cards/{card['card_id']}/strokes").json()["medians"]
    assert client.put("/api/settings", json={"free_drawing": "yes"}).status_code == 400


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
            assert "土" not in body and card["prompt"] == {"keyword": "Soil"} and card["quiz"] is True
            assert client.get(f"/api/cards/{card['card_id']}/strokes").json()["strokes"]  # quiz data, character not in the URL
        else:
            assert card["prompt"] == {"hanzi": "土"} and card["quiz"] is False
        ans = client.get(f"/api/cards/{card['card_id']}/answer").json()
        assert ans["media"]["audio"] == "/media/audio/syllables/tu3.mp3" and ans["media"]["gif"].startswith("/media/strokes/")
        assert ans["item"]["spot"]["name"] == "Spot three" and ans["item"]["guest"]["category_label"] == "Male"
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


def test_bulk_action_fills_missing_audio_and_lists_skipped(client):
    install_fake_resources(client.home)
    make_tu(client)
    from ziying import db

    conn = db.connect()
    # rows from before the upgrade: 吐 has no pinyin yet (a 多音字), 坐 has no stroke GIF and no audio
    conn.execute("INSERT INTO character(hanzi, keyword, level) VALUES ('吐', 'To spit', 1)")
    conn.execute("INSERT INTO character(hanzi, keyword, pinyin, tone, level) VALUES ('坐', 'To sit', 'zuò', 4, 1)")
    conn.execute("INSERT INTO character(hanzi, keyword, pinyin, tone, level) VALUES ('㐀', 'Rare', 'qiū', 1, 1)")
    conn.close()
    preview = post(client, "/api/bulk/missing-media", {"apply": False})
    assert {a["hanzi"] for a in preview["audio"]} == {"土", "坐"}
    assert [s["hanzi"] for s in preview["skipped_needs_reading"]] == ["吐"]
    assert preview["skipped_needs_reading"][0]["readings"] == ["tǔ", "tù"]
    assert [x["hanzi"] for x in preview["no_recording"]] == ["㐀"]
    assert {g["glyph"] for g in preview["gifs"]} >= {"土", "坐"}  # the browser makes these
    assert "㐀" in preview["no_stroke_data"]
    chars = {c["hanzi"]: c for c in client.get("/api/content/characters").json()}
    assert chars["土"]["audio_count"] == 0  # a preview changes nothing
    done = post(client, "/api/bulk/missing-media", {"apply": True})
    assert done["applied"]
    chars = {c["hanzi"]: c for c in client.get("/api/content/characters").json()}
    assert chars["土"]["audio_count"] == 1 and chars["坐"]["audio_count"] == 1 and chars["吐"]["audio_count"] == 0


# ------------------------------------------------------------------ 7a. setup (fake downloads)
def fake_downloads():
    audio = io.BytesIO()
    with zipfile.ZipFile(audio, "w") as z:
        for name in ("tu3.mp3", "luu4.mp3", "ma.mp3", "de5.mp3"):
            z.writestr(f"repo-abc/mp3/{name}", b"ID3" + name.encode())
        z.writestr("repo-abc/LICENSE", "This is free and unencumbered software released into the public domain.")
    strokes = io.BytesIO()
    with tarfile.open(fileobj=strokes, mode="w:gz") as t:
        for name, data in (("package/土.json", b'{"strokes": [], "medians": []}'), ("package/ARPHICPL.TXT", b"ARPHIC PUBLIC LICENSE"),
                           ("package/package.json", b"{}"), ("package/../evil.json", b"x")):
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
        "strokes": resources.Resource(**{**resources.STROKES.__dict__, "sha256": hashlib.sha256(files["strokes"]).hexdigest(),
                                         "sha512_b64": None}),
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
    for g in ({"initial": "t-", "name": "Tom", "category": "male"}, {"initial": "Ø-", "name": "Nobody", "category": "fictional"}):
        assert client.post("/api/content/guests", json=g).status_code == 200
    for p in ({"final": "-u", "name": "Bakery"}, {"final": "-Ø", "name": "Void"}):
        assert client.post("/api/content/places", json=p).status_code == 200
    r = client.get("/api/suggest/palace", params={"pinyin": "tǔ"}).json()
    assert r["guest"]["initial"] == "t-" and r["place"]["final"] == "-u"
    r = client.get("/api/suggest/palace", params={"pinyin": "shì"}).json()
    assert r["guest"] is None and r["place"]["final"] == "-Ø"  # no sh- guest yet: nothing is invented
    r = client.get("/api/suggest/palace", params={"pinyin": "ài"}).json()
    assert r["guest"]["initial"] == "Ø-" and r["place"] is None
    assert client.get("/api/suggest/palace", params={"pinyin": "x y"}).json() == {"guest": None, "place": None}


def test_suggest_palace_takes_the_longest_initial_among_your_guests(client):
    for g in ({"initial": "t-", "name": "Tom", "category": "male"}, {"initial": "ti-", "name": "Tina", "category": "female"}):
        assert client.post("/api/content/guests", json=g).status_code == 200
    for p in ({"final": "-Ø", "name": "Void"}, {"final": "-an", "name": "Bank"}, {"final": "-a", "name": "Attic"},
              {"final": "-i", "name": "Igloo"}, {"final": "-ian", "name": "Inn"}):
        assert client.post("/api/content/places", json=p).status_code == 200
    pair = lambda py: (lambda r: (r["guest"] and r["guest"]["initial"], r["place"] and r["place"]["final"]))(
        client.get("/api/suggest/palace", params={"pinyin": py}).json())
    assert pair("tǐ") == ("ti-", "-Ø")  # ti- before t-, the empty rest is -Ø (not t- with -i)
    assert pair("tiān") == ("ti-", "-an")  # the rest, not the standard final -ian
    assert pair("tā") == ("t-", "-a")
    assert pair("ti3") == ("ti-", "-Ø")  # tone numbers too
