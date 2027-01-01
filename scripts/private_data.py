"""Is anything of my own in the repository? Run it before a push, on the computer that has the data:

    uv run python scripts/private_data.py [--data DIR] [--since REF] [--words]

It reads the names, keywords, meanings, scenes, notes, source links and labels of the data folder and what was typed in reviews (read
only, and those in its backups) and looks for them in every file git knows, the built ones too, and in every commit since REF
(default: those not pushed yet): the lines a commit adds, the names of its files and its message. It says only where a match is and
of what kind, never the text; it saves nothing. Exit code 1 when something was found.

Not private: hanzi, pinyin, what the dictionary says about the item itself, and the app's own terms ("Scene"). An ordinary word
that is also one of mine counts too: anywhere it stands alone as a value, in quotes or in a cell, and anywhere it is written
like a name in test data, a comment or a commit message. What is left is prose and code: --words lists that.

`public-words.txt` in the data folder holds the ordinary words that may be public all the same, one a line. It stays there: the
list itself says what is in the database. guard.py runs this check before every commit and push.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import subprocess
import sys
import unicodedata
import zipfile
from collections import defaultdict
from contextlib import closing
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
# (table, key, the column with my own words): what the dictionary says about the key is not mine
NAMES = [
    ("guest", "initial", "name"),
    ("place", "final", "name"),
    ("spot", "id", "name"),
    ("object", "glyph", "meaning"),
    ("character", "hanzi", "keyword"),
    ("word", "text", "meaning"),
    ("level", "number", "title"),
    ("guest_category", "id", "name"),
]
# every column of the database: compared with the repository, or known to hold nothing of my own words. Any other one stops the
# check (`Changed`): a new table must be looked at before anything more becomes public
TEXTS = {
    "guest": {"name", "notes"},
    "place": {"name", "notes"},
    "spot": {"name", "notes"},
    "object": {"meaning", "notes"},
    "character": {"keyword", "scene", "notes", "source_url"},
    "word": {"meaning", "notes"},
    "level": {"title", "notes"},
    "audio": {"path"},
    "guest_category": {"name"},
    "review_log": {"typed_answer", "typed_keyword"},
    "setting": {"value_json"},
}
# the settings that hold no words of mine; of the others, only numbers pass. A new one with text in it stops the check
SETTINGS = set(
    "scheduler new_per_day new_words_per_day word_unlock introduce_lowest_level_first labels_preset appearance_mode light_theme dark_theme "
    "sidebar_library_open ui_font scene_font background_patterns day_start_hour mastered_interval_days autoplay_audio autoplay_gif loop_gif "
    "rating_sounds rating_sound_volume quiz_good_max_mistakes quiz_hard_max_mistakes drawing_mode recordings_filled".split()
)
FORMER = {"Male", "Female", "Fictional", "Custom"}  # the fixed categories of 0.9 and before: the app's words, not mine
HARMLESS = {
    "guest": "id initial category category_id image_path level missing",
    "guest_category": "id position",
    "place": "id final level missing",
    "spot": "id place_id tone",
    "object": "id glyph image_path level stroke_gif_path missing character_id unlinked",
    "character": "id hanzi pinyin tone reading guest_id place_id level lesson_order sketch_path stroke_gif_path missing",
    "word": "id text pinyin level lesson_order created_at",
    "level": "number",
    "audio": "id character_id label source",
    "review_log": "id card_id session_id reviewed_at rating typed_pinyin think_ms state_before_json state_after_json state_before interval_before "
    "ease_before state_after interval_after ease_after due_after scheduler scheduler_version params_hash quiz_mistakes drawing session_phase source replaces changed_at",
    "setting": "key",
    **dict.fromkeys(("card", "character_object", "hidden_word", "idempotency", "mastery", "milestone", "session", "word_char"), "*"),
}
APPROVED = "public-words.txt"
RUN = 5  # words in a row that make a scene or a note recognisable
TEST_DATA = re.compile(r"^(tests|examples|frontend/tools)/|\.test\.tsx?$|\.(md|json)$")  # here a word like a name is one
COMMENT = re.compile(r"^\s*(//|/?\*|#)|/\*|\s(//|#)\s|^.*?\"\"\"")
LOCK_FILES = re.compile(r"(^|/)(package-lock\.json|uv\.lock)$")
SMALL = frozenset("a an the to of in on at by for with and or it is be one one's my your his her".split())
WORD = re.compile(r"[^\W\d_]+(?:'[^\W\d_]+)*")


def tokens(text: str) -> list[tuple[str, int, int]]:
    """(word, start, end) of every word, without regard to capitals, punctuation or line ends."""
    return [(m[0].casefold(), m.start(), m.end()) for m in WORD.finditer(text.replace("’", "'"))]


def split(text: str) -> tuple[str, ...]:
    return tuple(w for w, _, _ in tokens(text))


class Changed(Exception):
    """The database is not as this script knows it: it can't say that nothing is mine."""


class Mine:
    """What to look for: runs of words, by their first word."""

    def __init__(self, meanings, own_terms: set[str]) -> None:
        self.meanings, self.own_terms = meanings, own_terms
        self.approved: set[tuple[str, ...]] = set()
        self.runs: dict[str, dict[tuple[str, ...], tuple[str, bool]]] = defaultdict(dict)
        self.links: dict[str, str] = {}

    def add(self, run: tuple[str, ...], kind: str, capital: bool = False) -> None:
        if sum(map(len, run)) >= 3 and run not in self.approved and not (len(run) == 1 and run[0] in self.own_terms):
            self.runs[run[0]].setdefault(run, (kind, capital))

    def in_dictionary(self, key, text: str) -> bool:
        known = self.meanings(str(key))
        parts = [split(p) for p in re.split(r"[;/,]", re.sub(r"\([^)]*\)", "", text))]
        return all(any(p == g[i : i + len(p)] for g in known for i in range(len(g))) for p in parts if p)

    def add_link(self, text: str, kind: str) -> None:
        """A whole address, without regard to capitals; only the name of a site is not mine. Anything else there is a text."""
        address = re.match(r"(?i)https?://(.+)$", text.strip())
        if not address:
            return self.add_text(text, kind)
        for link in {address[1].casefold().rstrip("/"), unquote(address[1]).casefold().rstrip("/")}:
            if re.search(r"[/?#]", link) and split(link) not in self.approved:
                self.links[link] = kind

    def add_typed(self, text: str, key, pinyin: str | None, old: str) -> None:
        """Two words or more, except the item's own pinyin. Up to 0.4 a keyword and its pinyin were one answer, with a dot between them."""
        kind = f"{old}something typed in a review"
        for part in re.split(r"\s*\u00b7\s*", text):
            w = split(part)
            if pinyin and letters(part) == letters(pinyin):
                continue
            if len(w) >= 2 and not all(x in SMALL for x in w) and not (key and self.in_dictionary(key, part)):
                self.add_text(part, kind) if len(w) > RUN else self.add(w, kind)

    def add_labels(self, stored: str, old: str) -> None:
        for label in json.loads(stored).values():
            if not set(split(str(label))) <= self.own_terms:
                self.add(split(str(label)), f"{old}label", capital=str(label)[:1].isupper())

    def add_name(self, key, text: str, table: str, field: str, old: str) -> None:
        if table in ("object", "character", "word") and self.in_dictionary(key, text):
            return
        kind = f"{old}{table}'s {field}"
        for v in {split(text), split(re.sub(r"\([^)]*\)", "", text))} - {()}:
            self.add(v, kind, capital=text[:1].isupper())
        if table == "guest":  # the first name or the last name alone
            for w in split(text) if " " in text else ():
                if len(w) > 2 and w not in SMALL:
                    self.add((w,), f"{old}part of a guest's name", capital=True)

    def add_text(self, text: str, kind: str) -> None:
        w = split(re.sub(r"\{\w+:([^{}]*)\}", r"\1", text).replace("*", ""))
        for i in range(max(1, len(w) - RUN + 1)):
            if len(w[i : i + RUN]) >= 3:
                self.add(w[i : i + RUN], kind)

    def read(self, conn: sqlite3.Connection, old: str = "") -> None:
        columns = {
            t: {r[1] for r in conn.execute(f'PRAGMA table_info("{t}")')}
            for (t,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
        }
        if not old:
            for t, has in columns.items():
                if t.startswith("sqlite_"):
                    continue
                known = HARMLESS.get(t)
                if known != "*" and (known is None or has - TEXTS[t] - set(known.split())):
                    raise Changed(f"the table {t} has a column that scripts/private_data.py does not know")
            if gone := [t for t, want in TEXTS.items() if want - columns.get(t, set()) and t != "guest_category"]:  # new in 0.10
                raise Changed(f"the table {gone[0]} is not as scripts/private_data.py knows it")
        for table, key, field in NAMES:
            if {key, field} <= columns.get(table, set()):
                for k, v in conn.execute(f"SELECT {key}, {field} FROM {table} WHERE COALESCE({field}, '') != ''").fetchall():
                    if table != "guest_category" or v not in FORMER:
                        self.add_name(k, v, table, field, old)
            for f in columns.get(table, set()) & {"notes", "scene"}:
                for (v,) in conn.execute(f"SELECT {f} FROM {table} WHERE COALESCE({f}, '') != ''"):
                    self.add_text(v, f"{old}{table}'s {f}")
        if "source_url" in columns.get("character", set()):
            for (link,) in conn.execute("SELECT source_url FROM character WHERE COALESCE(source_url, '') != ''"):
                self.add_link(link, f"{old}character's source_url")
        for f in sorted(columns.get("review_log", set()) & TEXTS["review_log"]):
            per_item = lambda fields: ", ".join(  # noqa: E731
                f"(SELECT {k} FROM {t} WHERE id = c.{t}_id)" for t, k in fields.items() if f"{t}_id" in columns.get("card", set())
            )
            key = f"COALESCE({per_item({'character': 'hanzi', 'object': 'glyph', 'word': 'text'})}, NULL)"
            read = f"COALESCE({per_item({'character': 'pinyin', 'word': 'pinyin'})}, NULL)"
            for v, item, pinyin in conn.execute(
                f"SELECT DISTINCT l.{f}, {key}, {read} FROM review_log l LEFT JOIN card c ON c.id = l.card_id WHERE l.{f} != ''"
            ):
                self.add_typed(v, item, pinyin, old)
        if "setting" in columns:
            for key, value in conn.execute("SELECT key, value_json FROM setting").fetchall():
                if key == "labels":
                    self.add_labels(value, old)
                elif not old and key not in SETTINGS and not re.fullmatch(r"-?[\d.]+|true|false|null", value or ""):
                    raise Changed(f"the setting {key} can hold text, and scripts/private_data.py does not know it")
        if "source" in columns.get("audio", set()):
            for (p,) in conn.execute("SELECT path FROM audio WHERE source != 'auto'"):
                self.add(split(Path(p).stem.replace("_", " ")), f"{old}name of a recording")

    def find(self, text: str, every_word: bool = False, names: bool | None = None):
        """(line, kind) of every match. `names`: a word written like a name counts (None: only in a comment)."""
        text = text.replace("’", "'")
        folded = text.lower()
        for link, kind in self.links.items():
            for m in re.finditer(re.escape(link) + r"(?![\w%-])", folded):
                yield text.count("\n", 0, m.start()) + 1, kind
        words = tokens(text)
        for i, (first, start, _) in enumerate(words):
            for run, (kind, capital) in self.runs.get(first, {}).items():
                here = words[i : i + len(run)]
                if tuple(w for w, _, _ in here) != run:
                    continue
                gaps = [text[a[2] : b[1]] for a, b in zip(here, here[1:])]
                if any(len(g) > 4 if len(run) >= RUN else not re.fullmatch(r"[\s-]+|, |; ", g) for g in gaps):
                    continue  # words of code: `opened()['box']`
                end = here[-1][2]
                if sum(w not in SMALL for w in run) <= 1:
                    if capital and not text[start].isupper():
                        continue  # a word of the code, not a name
                    before, after = text[max(0, start - 1) : start], text[end : end + 1]
                    if not ((before and before in "'\"`>|:*" and after and after in "'\"`<|}*") or (before == "," and after in ("", ",", "\n", "\r"))):
                        if not (every_word or like_a_name(text, start, names)):
                            continue
                        kind += ", within a text"
                yield text.count("\n", 0, start) + 1, kind


def like_a_name(text: str, start: int, names: bool | None) -> bool:
    """A capital that no start of a sentence explains, in test data (`names`) or in a comment (None)."""
    line = text[text.rfind("\n", 0, start) + 1 : start]
    if not text[start].isupper() or names is False or (names is None and not COMMENT.search(line)):
        return False
    before = re.sub(r"[\s\"'`*_(\[]+$", "", line)
    return bool(before) and before[-1] not in ".!?#-/*" and not re.search(r"(//|\bimport\b.*|\bfrom)$", before)


def dictionary(path: Path):
    """The meanings of a hanzi or a word, each as words; none when the dictionary is not installed."""
    if not path.is_file():
        return lambda key: set()
    conn, kept = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True), {}

    def meanings(key: str) -> set[tuple[str, ...]]:
        if key not in kept:
            rows = [*conn.execute("SELECT gloss FROM reading WHERE hanzi = ?", (key,)), *conn.execute("SELECT gloss FROM word_entry WHERE text = ?", (key,))]
            kept[key] = {split(g.replace("-", " ")) for (gloss,) in rows for g in re.split(r"[;/,]", gloss or "")} - {()}
        return kept[key]

    return meanings


def read_mine(data: Path) -> Mine:
    sys.path.insert(0, str(ROOT / "src"))
    from ziying.labels import PRESETS, RETIRED

    mine = Mine(dictionary(data / "resources" / "cedict.db"), {w for p in (*PRESETS.values(), *RETIRED.values()) for v in p.values() for w in split(str(v))})
    if (data / APPROVED).is_file():
        lines = (data / APPROVED).read_text(encoding="utf-8").splitlines()
        mine.approved = {split(x) for x in lines if x.strip() and not x.startswith("#")}
    with closing(sqlite3.connect(f"file:{(data / 'ziying.db').as_posix()}?mode=ro", uri=True)) as conn:
        mine.read(conn)
    for z in sorted((data / "backups").glob("*.zip")):  # what was renamed or deleted since
        with zipfile.ZipFile(z) as f:
            for name in (n for n in f.namelist() if n.endswith(".db")):
                raw = bytearray(f.read(name))
                raw[18:20] = b"\x01\x01"  # a database in memory has no WAL
                old = sqlite3.connect(":memory:")
                old.deserialize(bytes(raw))
                mine.read(old, "earlier ")
                old.close()
    return mine


def git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(ROOT), "-c", "core.quotepath=off", *args], capture_output=True, check=True).stdout.decode("utf-8", "replace")


def letters(text: str) -> str:
    """Pinyin without its tones and spaces."""
    return re.sub(r"[^a-z]", "", unicodedata.normalize("NFD", text.lower()))


UNREADABLE = "something that cannot be read as text"
FONTS = re.compile(r"^(src/ziying/static/assets|frontend/src/assets/fonts)/.+\.woff2$")
MARKS = ((b"\xff\xfe\0\0", "utf-32"), (b"\0\0\xfe\xff", "utf-32"), (b"\xff\xfe", "utf-16"), (b"\xfe\xff", "utf-16"), (b"\xef\xbb\xbf", "utf-8-sig"))


def is_font(name: str, raw: bytes) -> bool:
    return bool(FONTS.match(name)) and raw.startswith(b"wOF2")


def texts(raw: bytes) -> list[str] | None:
    """A file as text, each way it can be meant: UTF-8, UTF-16 or UTF-32, with a byte order mark or without. None: it is no text."""

    def read(encoding: str) -> str | None:
        try:
            return raw.decode(encoding)
        except UnicodeError:
            return None

    for mark, encoding in MARKS:
        if raw.startswith(mark) and (text := read(encoding)) is not None:
            return [text.replace("\0", "")]
    plain = read("utf-8")
    if plain is not None and "\0" not in plain:
        return [plain]
    found = [plain.replace("\0", "")] if plain is not None else []
    for encoding in ("utf-32-le", "utf-32-be", "utf-16-le", "utf-16-be"):
        text = read(encoding)
        # almost any bytes are some letters in UTF-16: a text has spaces, line ends or full stops, and nothing but letters and signs
        if text and re.search(r"[\n -~\u3000-\u303f]", text) and all(c in "\t\n\r\f" or unicodedata.category(c) not in ("Cc", "Cn", "Co", "Cs") for c in text):
            found.append(text)
    return found or None


def in_text(mine: Mine, name: str, text: str, every_word: bool = False):
    """(line, kind) of every match in the text of a file."""
    return mine.find(text, every_word, bool(TEST_DATA.search(name)) or None)


def in_name(mine: Mine, name: str):
    return [kind for _, kind in mine.find(re.sub(r"[/._-]", " ", name))]


def in_files(mine: Mine, every_word: bool):
    for f in filter(None, git("ls-files", "-z", "-c", "-o", "--exclude-standard").split("\0")):
        if LOCK_FILES.search(f):
            continue
        for kind in in_name(mine, f):
            yield f"{f} (its name)", kind
        try:
            raw = (ROOT / f).read_bytes()
        except OSError:  # deleted, and not committed yet
            continue
        if is_font(f, raw):
            continue
        found = texts(raw)
        if found is None:
            yield f"{f} (the file)", UNREADABLE
        for text in found or ():
            for line, kind in in_text(mine, f, text, every_word):
                yield f"{f}:{line}", kind


def added(diff: str):
    """(file, its added lines as one text, the number of each line in the file) for every file of `git diff --unified=0`."""
    for part in re.split(r"(?m)^diff --git ", diff)[1:]:
        head, *hunks = re.split(r"(?m)^(?=@@ )", part)
        name = m[1].rstrip("\t") if (m := re.search(r"(?m)^\+\+\+ b/(.*)$", head)) else head.split("\n", 1)[0].rsplit(" b/", 1)[-1]
        lines, numbers = [], []
        for h in hunks:
            first, *rest = h.split("\n")
            n = int(re.match(r"@@ -\S+ \+(\d+)", first)[1])  # type: ignore[index]
            new = [x[1:] for x in rest if x.startswith("+")]
            lines += new
            numbers += range(n, n + len(new))
        yield name, "\n".join(lines), numbers


def in_commits(mine: Mine, since: str, every_word: bool):
    for c in git("rev-list", "--reverse", f"{since}..HEAD").split():
        for line, kind in mine.find(git("log", "-1", "--format=%B", c), every_word, True):
            yield f"{c[:7]} message, line {line}", kind
        for name, text, numbers in added(git("show", "--format=", "--unified=0", c)):
            if not LOCK_FILES.search(name):
                for line, kind in in_text(mine, name, text, every_word):
                    yield f"{c[:7]} {name}:{numbers[line - 1]}", kind


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    p.add_argument("--data", help="data folder (default: ~/Ziying, or $ZIYING_HOME)")
    p.add_argument("--since", default="@{upstream}", help="look through the commits after this one (default: those not pushed yet)")
    p.add_argument("--words", action="store_true", help="list single words within longer texts too")
    args = p.parse_args(argv)
    data = Path(args.data or os.environ.get("ZIYING_HOME") or "~/Ziying").expanduser()
    if not (data / "ziying.db").is_file():
        print(f"No database in {data}.")
        return 2
    try:
        mine = read_mine(data)
    except (Changed, sqlite3.Error, zipfile.BadZipFile, OSError) as e:
        print(f"The check could not run: {e}")
        return 2
    code = 0
    for title, rows in (("Files", in_files(mine, args.words)), (f"Commits since {args.since}", in_commits(mine, args.since, args.words))):
        found = sorted(set(rows))
        code |= bool(found)
        print(f"{title}: {len(found) or 'no'} match{'' if len(found) == 1 else 'es'}")
        for place, kind in found:
            print(f"  {place}  {kind}")
    return code


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    sys.exit(main())
