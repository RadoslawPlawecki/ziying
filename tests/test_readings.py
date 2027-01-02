"""The main reading of a character and the meaning that belongs to it, for the tiles of missing characters and the form."""

import re
import sqlite3
from contextlib import closing

import pytest
from conftest import CONTENT, upload

from ziying import cedict, db, hsk, readings, resources
from ziying.pinyin import word_to_marked
from ziying.word_choices import choices

#: entries as in CC-CEDICT, shortened; the words let 听 and 好 vote, 打 and 得 have theirs in main_readings.tsv or no vote
CEDICT = """# CC-CEDICT
聽 听 [yin3] /smile/
聽 听 [ting1] /to listen to; to hear/to obey/
好 好 [hao4] /to be fond of/
好 好 [hao3] /good/appropriate; proper/
打 打 [da2] /(loanword) dozen/
打 打 [da3] /to hit; to strike/to fight/
號 号 [hao2] /to wail/
號 号 [hao4] /(literary) to call out; to command/(bound form) mark; sign/number/
得 得 [de2] /to obtain/
得 得 [de5] /structural particle: used after a verb/
麼 么 [yao1] /youngest/
麼 么 [me5] /suffix, used to form interrogative 什麼|什么[shen2 me5]/
第 第 [di4] /(prefix indicating ordinal number)/(literary) grades/
水 水 [shui3] /surname Shui/Shui ethnic group/water/
玩 玩 [wan2] /to play (a game)/
聽見 听见 [ting1 jian4] /to hear/
好看 好看 [hao3 kan4] /good-looking/
愛好 爱好 [ai4 hao4] /to like/
打開 打开 [da3 kai1] /to open/
"""


@pytest.fixture()
def dictionary(tmp_path):
    src, path = tmp_path / "c.u8", tmp_path / "c.db"
    src.write_text(CEDICT, encoding="utf-8")
    cedict.build_db(src, path)
    return path


def test_the_main_reading_is_the_one_most_hsk_words_use(dictionary):
    m = readings.main_readings(dictionary, list("听好打号得么第水玩弋"))
    assert {h: x["pinyin"] for h, x in m.items()} == {
        "听": "tīng",
        "好": "hǎo",
        "打": "dǎ",
        "号": "hào",
        "得": "de",
        "么": "me",
        "第": "dì",
        "水": "shuǐ",
        "玩": "wán",
    }


def test_the_meaning_belongs_to_that_reading_only_the_first_without_notes(dictionary):
    m = readings.main_readings(dictionary, list("听打号水玩第"))
    assert [m[h]["meaning"] for h in "听打号水玩第"] == ["to listen to", "to hit", "number", "water", "to play", "prefix indicating ordinal number"]
    assert readings.first_meaning("(phonetic)") == "phonetic" and readings.first_meaning("") == ""
    assert readings.first_meaning("(literary) to call out; to command") == "to call out"
    assert readings.first_meaning("foo (x), bar; z") == "foo, bar"


def test_the_side_panel_leads_with_the_main_reading_and_its_meaning(dictionary):
    main, other = readings.common_readings(dictionary, "号")
    assert main["pinyin"] == "hào" and main["meaning"].startswith("number; ") and main["meaning"].count("number") == 1
    assert other == {"pinyin": "háo", "meaning": "to wail"}
    assert [r["pinyin"] for r in readings.common_readings(dictionary, "得")] == ["de", "dé"]
    assert readings.common_readings(dictionary, "弋") == []


def test_without_the_dictionary(tmp_path):
    assert readings.main_readings(tmp_path / "none.db", ["听"]) == {}


def test_the_file_of_fixed_readings():
    fixed = readings.fixed()
    assert set(fixed) <= set(hsk.characters())
    lines = [x for x in readings.FIXED.read_text(encoding="utf-8").splitlines() if not x.startswith("#")]
    assert lines[0] == "hanzi\tpinyin\tmeaning" and len(lines) - 1 == len(fixed)  # no character twice
    for hanzi, (pinyin, meaning) in fixed.items():
        assert pinyin and re.fullmatch(r"[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+", pinyin), hanzi
        assert ";" not in meaning and "(" not in meaning, hanzi
    assert [fixed[h][0] for h in "得号累教"] == ["de", "hào", "lèi", "jiāo"]


def test_the_tile_and_the_form_say_the_same(client):
    assert upload(client, {**CONTENT, "characters": []}, dry_run=False)["applied"]
    path = resources.cedict_db()
    path.parent.mkdir(parents=True, exist_ok=True)
    source = path.with_suffix(".u8")
    source.write_text(CEDICT, encoding="utf-8")
    cedict.build_db(source, path)
    tiles = {m["hanzi"]: m for m in client.get("/api/hsk/missing?levels=1").json()["missing"]}
    assert (tiles["得"]["pinyin"], tiles["得"]["meaning"]) == ("de", "structural particle")
    assert "dé to obtain" in tiles["得"]["search"]  # found by its other reading too
    for h in "听好打号得水":
        assert client.get(f"/api/dictionary/{h}").json()["main"] == {k: tiles[h][k] for k in ("pinyin", "meaning")}
        first = client.get(f"/api/hsk/missing/{h}").json()["readings"][0]
        assert first["pinyin"] == tiles[h]["pinyin"] and first["meaning"].startswith(tiles[h]["meaning"])
    assert client.get("/api/dictionary/弋").json()["main"] is None


# --------------------------------------------------------------------------- other readings
#: real HSK words: 爱好 and 校长 prove hào and zhǎng, 呕吐 tù, 朋友 only the neutral tone, 看好 and 播种 have two pinyin,
#: 暖和 has another syllable (huo), 提防 a reading that means nothing alone
WORDS = """# CC-CEDICT
愛 爱 [ai4] /to love/
好 好 [hao3] /good/
好 好 [hao4] /to be fond of; to have a tendency to/
看 看 [kan4] /to see/
看 看 [kan1] /to look after; to take care of/
看 看 [kan1] /to guard/
長 长 [chang2] /long/
長 长 [zhang3] /chief/head/
校 校 [xiao4] /school/
嘔 呕 [ou3] /vomit/
吐 吐 [tu3] /to spit/
吐 吐 [tu4] /to vomit/
友 友 [you3] /friend/
朋 朋 [peng2] /friend/
鳥 鸟 [diao3] /(vulgar) penis/
鳥 鸟 [niao3] /bird/
小 小 [xiao3] /small/
種 种 [zhong3] /seed/
種 种 [zhong4] /to plant/
播 播 [bo1] /to sow/
暖 暖 [nuan3] /warm/
和 和 [he2] /and/
提 提 [ti2] /to carry/
提 提 [di1] /used in 提防[di1 fang5]/
防 防 [fang2] /to guard against/
玩 玩 [wan2] /to play/
兒 儿 [er2] /child/
愛好 爱好 [ai4 hao4] /to like/hobby/
校長 校长 [xiao4 zhang3] /headmaster/
嘔吐 呕吐 [ou3 tu4] /to vomit/
朋友 朋友 [peng2 you5] /friend/
小鳥 小鸟 [xiao3 niao3] /little bird/
看好 看好 [kan1 hao3] /to keep an eye on/
看好 看好 [kan4 hao3] /to regard as having good prospects/
播種 播种 [bo1 zhong3] /to sow seeds/
播種 播种 [bo1 zhong4] /to plant/
暖和 暖和 [nuan3 huo5] /warm/nice and warm/
提防 提防 [di1 fang5] /to guard against/to be vigilant/
"""


@pytest.fixture()
def words(tmp_path):
    src, path = tmp_path / "w.u8", tmp_path / "w.db"
    src.write_text(WORDS, encoding="utf-8")
    cedict.build_db(src, path)
    return path


@pytest.fixture()
def mine():
    """A database with only the user's words: mine(("爱好", "àihào", "hobby"), …)."""
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript("CREATE TABLE word (id INTEGER PRIMARY KEY, text, pinyin, meaning, level); CREATE TABLE word_char (word_id, hanzi)")

    def add(*rows):
        for i, (text, pinyin, meaning) in enumerate(rows, 1):
            conn.execute("INSERT INTO word VALUES (?, ?, ?, ?, 1)", (i, text, pinyin, meaning))
            conn.executemany("INSERT INTO word_char VALUES (?, ?)", [(i, h) for h in text])
        return conn

    yield add
    conn.close()


def others(conn, db_file, hanzi, main):
    return [(r["pinyin"], r["meaning"], r["word"]["text"]) for r in readings.other_readings(conn, db_file, hanzi, main)]


def test_a_reading_counts_only_when_a_word_uses_it(words, mine):
    none = mine()
    assert others(none, words, "好", "hǎo") == [("hào", "to be fond of", "爱好")]
    assert others(none, words, "长", "cháng") == [("zhǎng", "head", "校长")]
    assert others(none, words, "吐", "tǔ") == [("tù", "to vomit", "呕吐")]
    assert others(none, words, "鸟", "niǎo") == []  # never diǎo
    assert others(none, words, "友", "yǒu") == []  # the neutral tone of the same syllable
    assert others(none, words, "儿", "ér") == []
    # the other way round: the character learned as tù
    assert others(none, words, "吐", "tù") == []  # no HSK word of this dictionary has tǔ


def test_another_syllable_in_the_neutral_tone_counts(words, mine):
    assert others(mine(), words, "和", "hé") == [("huo", "warm", "暖和")]


def test_a_word_with_two_pinyin_proves_nothing(words, mine):
    none = mine()
    assert others(none, words, "种", "zhǒng") == []
    assert others(none, words, "看", "kàn") == []
    # with the pinyin the user saved it does, and it is the example
    own = mine(("播种", "bōzhòng", "to plant"))
    [r] = readings.other_readings(own, words, "种", "zhǒng")
    assert r == {"pinyin": "zhòng", "meaning": "to plant", "word": {"text": "播种", "id": 1}}


def test_a_word_of_ones_own_is_the_example_first(words, mine):
    assert others(mine(("好好", "hǎohào", "a test")), words, "好", "hǎo") == [("hào", "to be fond of", "好好")]


def test_a_reading_without_a_meaning_of_its_own_has_the_words(words, mine):
    assert others(mine(), words, "提", "tí") == [("dī", "to guard against", "提防")]


def test_without_a_dictionary_or_a_pinyin_no_other_readings(words, mine, tmp_path):
    assert others(mine(), tmp_path / "none.db", "好", "hǎo") == [] == others(mine(), words, "好", None)


@pytest.mark.parametrize(
    "text, pinyin, expected",
    [
        ("爱好", "àihào", ["ai4", "hao4"]),
        ("爱好", "ai4 hao4", ["ai4", "hao4"]),
        ("朋友", "péngyou", ["peng2", "you5"]),
        ("暖和", "nuǎnhuo", ["nuan3", "huo5"]),
        ("玩儿", "wánr", ["wan2", "r5"]),
        ("一看", "yí kàn", ["yi1", "kan4"]),
        ("爱好", "xǐhuan", None),
    ],
)
def test_a_words_pinyin_is_split_by_its_characters(words, text, pinyin, expected):
    known = {
        "爱": ["ai4"],
        "好": ["hao3", "hao4"],
        "朋": ["peng2"],
        "友": ["you3"],
        "暖": ["nuan3"],
        "和": ["he2", "huo5"],
        "玩": ["wan2"],
        "儿": ["er2"],
        "一": ["yi1"],
        "看": ["kan4", "kan1"],
    }
    assert readings.syllables(text, pinyin, known) == expected


def test_a_words_characters_have_their_reading_in_it(words):
    chips = [{"hanzi": "爱", "pinyin": "ài", "keyword": "love"}, {"hanzi": "好", "pinyin": "hǎo", "keyword": "good; well"}]
    readings.add_word_readings(words, {"text": "爱好", "pinyin": "àihào", "meaning": "hobby", "chars": chips})
    assert [(c["reading"], c["reading_meaning"], c["other"]) for c in chips] == [("ài", "love", False), ("hào", "to be fond of", True)]
    # a character not added yet: read as in the word, nothing to compare with; one that does not fit is left alone
    chips = [{"hanzi": "朋", "pinyin": None, "keyword": None}, {"hanzi": "友", "pinyin": "yǒu", "keyword": "friend"}]
    readings.add_word_readings(words, {"text": "朋友", "pinyin": "péngyou", "chars": chips})
    assert [(c["reading"], c["reading_meaning"], c["other"]) for c in chips] == [("péng", "friend", False), ("you", "friend", False)]
    chips = [{"hanzi": "好", "pinyin": "hǎo", "keyword": "good"}]
    readings.add_word_readings(words, {"text": "好", "pinyin": "xǐ", "chars": chips})
    assert "reading" not in chips[0]


def test_the_files_checked_by_hand():
    for (hanzi, pinyin), (word, meaning) in readings.fixed_others().items():
        assert hanzi in hsk.characters() and hanzi in word and word in hsk.words(), hanzi
        assert re.fullmatch(r"[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+", pinyin) and meaning and ";" not in meaning, hanzi
    rows = [x for x in readings.OTHERS.read_text(encoding="utf-8").splitlines() if not x.startswith("#")]
    assert rows[0] == "hanzi\tpinyin\tword\tmeaning" and len(rows) - 1 == len(readings.fixed_others())
    assert readings.fixed_others()[("和", "huo")] == ("暖和", "warm") and readings.fixed_others()[("看", "kān")] == ("看护", "to look after")
    assert readings.checked_words() == {"便宜": "pian2 yi5", "大夫": "dai4 fu5", "恶心": "e3 xin1", "看好": "kan4 hao3", "结实": "jie1 shi5"}


def test_the_word_choices_file():
    assert len(choices()) == 93
    for word, c in choices().items():
        assert word in hsk.words() and len(c.entry.split()) == len(word) and c.source, word
        assert re.fullmatch(r"([a-z:]+[1-5] ?)+", c.entry) and not (c.pinyin and c.pinyin == word_to_marked(c.entry)), word
    assert {w: c.pinyin for w, c in choices().items() if c.pinyin} == {
        "好处": "hǎochù",
        "说法": "shuōfǎ",
        "下场": "xiàchǎng",
        "口音": "kǒuyīn",
        "得罪": "dézuì",
        "标致": "biāozhì",
        "分量": "fènliàng",
    }
    assert {w: c.meaning for w, c in choices().items() if c.meaning} == {"分量": "quantity; weight", "媳妇": "wife; daughter-in-law"}


SEVERAL = """看好 看好 [kan1 hao3] /to keep an eye on/
看好 看好 [kan4 hao3] /to regard as having good prospects/
好處 好处 [hao3 chu3] /easy to get along with/
好處 好处 [hao3 chu5] /benefit; advantage; merit/also pr. [hao3chu4]/
份量 分量 [fen4 liang4] /(food) portion size/
份量 分量 [fen4 liang5] /quantity; weight; measure/
惡心 恶心 [e3 xin1] /variant of 噁心|恶心[e3 xin1]/
噁心 恶心 [e3 xin1] /nausea/to feel sick/
惡心 恶心 [e4 xin1] /bad habit/
大人 大人 [da4 ren2] /Your Excellency/
大人 大人 [da4 ren5] /adult/
"""


def test_a_word_with_several_pinyin_has_the_chosen_one_everywhere(tmp_path):
    src, path = tmp_path / "c.u8", tmp_path / "c.db"
    src.write_text(SEVERAL, encoding="utf-8")
    cedict.build_db(src, path)
    assert cedict.word_hints(path, ["看好", "好处", "分量", "恶心", "大人"]) == {
        "看好": {"pinyin": "kànhǎo", "meaning": "to regard as having good prospects"},
        "好处": {"pinyin": "hǎochù", "meaning": "benefit; advantage; merit"},
        "分量": {"pinyin": "fènliàng", "meaning": "quantity; weight"},
        "恶心": {"pinyin": "ěxīn", "meaning": "nausea; to feel sick"},
        "大人": {"pinyin": "dàrén", "meaning": "Your Excellency"},
    }  # no choice for it: the first entry
    found = {
        w: [(e["marked"], e["short_gloss"], e.get("chosen", False)) for e in cedict.lookup_word(path, w)["entries"]] for w in ("看好", "好处", "恶心", "大人")
    }
    assert found["看好"] == [("kànhǎo", "to regard as having good prospects", True), ("kānhǎo", "to keep an eye on", False)]
    assert found["好处"][0] == ("hǎochù", "benefit; advantage; merit", True) and len(found["好处"]) == 2
    assert found["恶心"][0] == ("ěxīn", "nausea; to feel sick", True) and len(found["恶心"]) == 3
    assert [c for *_, c in found["大人"]] == [False, False]


def test_a_chosen_pinyin_proves_no_reading(tmp_path, client):
    """处 chù in 好处 is only a choice; 看 kàn in 看好 was checked and does count."""
    src, path = tmp_path / "c.u8", tmp_path / "c.db"
    src.write_text(SEVERAL + "處 处 [chu3] /to reside/\n處 处 [chu4] /place/\n看 看 [kan1] /to look after/\n看 看 [kan4] /to look at/\n", encoding="utf-8")
    cedict.build_db(src, path)
    with closing(db.connect()) as conn:
        assert readings.other_readings(conn, path, "处", "chǔ") == []
        assert [r["pinyin"] for r in readings.other_readings(conn, path, "看", "kān")] == ["kàn"]


def test_the_api_gives_them_to_the_pages_and_the_reviews(client):
    path = resources.cedict_db()
    path.parent.mkdir(parents=True, exist_ok=True)
    src = path.with_suffix(".u8")
    src.write_text(WORDS, encoding="utf-8")
    cedict.build_db(src, path)
    good = {**CONTENT["characters"][0], "hanzi": "好", "keyword": "good", "pinyin": "hǎo"}
    assert upload(client, {**CONTENT, "characters": [good]}, dry_run=False)["applied"]
    cid = client.get("/api/content/characters").json()[0]["id"]
    assert [r["pinyin"] for r in client.get(f"/api/content/characters/{cid}").json()["other_readings"]] == ["hào"]
    w = client.post("/api/content/words", json={"text": "爱好", "pinyin": "ai4hao4", "meaning": "hobby", "level": 1}).json()
    assert [(c.get("reading"), c.get("other"), c["scene"]) for c in w["chars"]] == [("ài", False, False), ("hào", True, True)]
    preview = client.get("/api/words/preview", params={"text": "爱好", "pinyin": "àihǎo"}).json()["chars"][1]
    assert (preview["reading"], preview["other"], preview["reading_meaning"]) == ("hǎo", False, "good")
    panel = client.get(f"/api/content/characters/{cid}").json()["other_readings"][0]
    assert panel["word"] == {"text": "爱好", "id": w["id"]}
    assert [r["pinyin"] for r in client.get("/api/hsk/missing/长").json()["other_readings"]] == ["zhǎng"]
    sid = client.post("/api/sessions", json={"mode": "new", "kinds": ["scene_read"]}).json()["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]
    assert card["kind"] == "scene_read" and card["prompt"] == {"hanzi": "好", "has_scene": True, "other_readings": ["hào"]}
    assert [x["reading"] for x in client.get(f"/api/cards/{w['card']['id']}/answer").json()["item"]["chars"]] == ["ài", "hào"]
