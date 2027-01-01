"""The checks that keep private data on this computer: what guard.py finds without a database, and what Claude Code may run.
The hooks themselves (a commit, a push, a missing database) are tried out in a scratch copy, never against a real one."""

import importlib.util
import json
import sqlite3
import subprocess
from pathlib import Path

import pytest
from conftest import post

ROOT = Path(__file__).resolve().parents[1]


def load(path: str):
    spec = importlib.util.spec_from_file_location(Path(path).stem, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


guard, claude, private = load("scripts/guard.py"), load(".claude/hooks/git_guard.py"), load("scripts/private_data.py")


@pytest.mark.parametrize(
    "name",
    [
        "a/ziying.db",
        "x.db-wal",
        "ziying.db-before-restore-1",
        "b.zip",
        "ziying-export-2026.json",
        "a.mp3",
        "s.PNG",
        "feedback/x.md",
        "FEEDBACK.md",
        ".env",
        "k.pem",
        "words.csv",
        "examples/guests.CSV",
        "src/ziying/hsk2025/mine.tsv",
        "main_readings.tsv",
    ],
)
def test_a_file_that_never_belongs_here_is_named(name):
    assert list(guard.by_place(name))


@pytest.mark.parametrize(
    "name",
    [
        "src/ziying/db.py",
        ".claude/skills/feedback/SKILL.md",
        "examples/example-content.json",
        "src/ziying/backup.py",
        "frontend/src/keyboard.ts",
        "src/ziying/hsk2025/words.tsv",
    ],
)
def test_ordinary_files_pass(name):
    assert not list(guard.by_place(name))


def test_what_a_text_gives_away():
    user, mail, key = "C:" + "\\Users\\some" + "body\\x", "someone" + "@" + "mail.org", "gh" + "p_" + "a1B2" * 9
    text = f"first\n{user}\n/ho" + f"me/somebody/x\n{mail}\n{key}\n" + '{"for' + 'mat": "ziying-' + 'full/1", "exported_at": 1}'
    assert sorted(guard.by_rule("a.py", text)) == [
        (2, "a local path with a user name"),
        (3, "a local path with a user name"),
        (4, "an e-mail address"),
        (5, "a key or a token"),
        (6, "an export"),
    ]
    assert not list(guard.by_rule("a.py", "C:\\Users\\<you>\\Ziying\n1+me@users.noreply.github.com\n~/Ziying\na@b.test.ts"))


def test_dependabot_may_sign_its_commits_and_nothing_more():
    address = "support" + "@" + "github.com"
    signed = f"Signed-off-by: dependabot[bot] <{address}>"
    check = guard.Check(own=False)
    check.message(f"build(deps): newer actions\n\n{signed}\n", "the commit message")
    assert check.found == []
    for other in (address, f"Signed-off-by: Somebody <{address}>", f"{signed} and more", signed.replace("support", "someone")):
        check = guard.Check(own=False)
        check.message(f"build\n\n{other}\n", "the commit message")
        assert check.found == ["  the commit message, line 3  an e-mail address"], other
    check = guard.Check(own=False)
    check.text("README.md", signed, "")  # in a file it stays an address
    assert check.found == ["  README.md:1  an e-mail address"]


def test_the_name_of_a_course_is_stopped_in_a_file_and_in_a_message():
    check, name = guard.Check(own=False), "Skrit" + "ter"
    check.text("frontend/src/App.tsx", f"one\n{name}\n", "")
    check.message(f"fix: like {name}\n", "the commit message")
    check.text("README.md", "the Mari" + "lyn Method", "")  # credited there
    assert check.found == ["  frontend/src/App.tsx:2  the name of a course or an app", "  the commit message, line 1  the name of a course or an app"]


def test_a_file_is_known_by_its_first_bytes(tmp_path):
    with sqlite3.connect(tmp_path / "x") as c:
        c.execute("CREATE TABLE a(b)")
    c.close()
    assert [*guard.by_content((tmp_path / "x").read_bytes()[:32])] == ["a database"]
    assert [*guard.by_content(b"\x89PNG\r\n")] == ["a picture or a screenshot"] and not [*guard.by_content(b"wOF2....")]


@pytest.mark.parametrize(
    "command, want",
    [
        ("git push", "ask"),
        ("git -C C:/x push origin master", "ask"),
        ("cd a && git push origin v1.0.0", "ask"),
        ("gh release create v1", "deny"),
        ("cd a && gh pr merge 3", "deny"),
        ("gh.exe workflow run nightly.yml", "deny"),
        ("gh run rerun 1", "deny"),
        ("gh api -X DELETE repos/a/b", "deny"),
        ("gh api repos/a/b/issues -f title=x", "deny"),
        ("gh auth login", "deny"),
        ("gh pr list && gh pr close 3", "deny"),
        ("gh pr list", None),
        ("gh run view 1 --log-failed", None),
        ("gh api repos/a/b/actions/runs", None),
        ("git commit -m 'docs: gh pr create is refused'", None),
        ("git push --force", "deny"),
        ("git push -f origin master", "deny"),
        ("git push origin +master", "deny"),
        ("git push --mirror", "deny"),
        ("git push origin --all", "deny"),
        ("git push --force-with-lease", "deny"),
        ("git push origin :old", "deny"),
        ("git commit --no-verify -m 'x'", "deny"),
        ("git commit -nm 'x'", "deny"),
        ("SKIP=gitleaks git commit -m x", "deny"),
        ("git -c core.hooksPath=/x commit", "deny"),
        ("bash -c 'git push --force'", "deny"),
        ("git status", None),
        ("git log -n 5", None),
        ("git commit -m 'never use --no-verify or git push --force'", None),
        ("git commit -F - <<'E'\ngit push -f\nE\n", None),
        ("git stash push x", None),
        # gh with options before or inside the subcommand
        ("gh -R a/b release create v1", "deny"),
        ("gh --repo a/b release delete v1", "deny"),
        ("gh --repo=a/b pr merge 3", "deny"),
        ("gh pr -R a/b merge 3", "deny"),
        ("gh -R a/b api repos/a/b -X DELETE", "deny"),
        ("gh -R a/b pr list", None),
        ("gh pr -R a/b view 3", None),
        ("gh --repo release/x run list", None),
        ("gh --version", None),
        # what holds or shows a secret
        ("gh secret list", "deny"),
        ("gh secret set X", "deny"),
        ("gh auth token", "deny"),
        ("gh -R a/b auth token", "deny"),
        ("gh auth status --show-token", "deny"),
        ("gh auth status -t", "deny"),
        ("gh auth status", None),
        # the settings that switch the hooks off
        ("git config core.hookspath /x", "deny"),
        ("git config --global CORE.HOOKSPATH /x", "deny"),
        ("git -c Core.HooksPath=/x commit -m x", "deny"),
        ("git --config-env=core.hookspath=X commit", "deny"),
        ("GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hookspath GIT_CONFIG_VALUE_0=/x git commit", "deny"),
        ("GIT_CONFIG_GLOBAL=/x git commit -m x", "deny"),
        ("$env:GIT_CONFIG_GLOBAL = 'x'; git commit", "deny"),
        ("git -c include.path=/x commit", "deny"),
        ("git config include.path ../x", "deny"),
        ("git config user.name", None),
        ("git -c core.quotepath=off status", None),
        # an alias hides what runs
        ("git config alias.p 'push --force'", "deny"),
        ("git config --global Alias.p push", "deny"),
        ("git -c alias.p=push p", "deny"),
        ("git config --get alias.p", None),
        ("git config --get alias.p 2>/dev/null", None),
        # shortened options
        ("git commit --no-verif -m x", "deny"),
        ("git commit --no-v -m x", "deny"),
        ("git push --no-veri", "deny"),
        ("git merge --no-ver x", "deny"),
        ("git push --forc", "deny"),
        ("git push --for origin master", "deny"),
        ("git push --force-w", "deny"),
        ("git push --mirr", "deny"),
        ("git push --al origin", "deny"),
        ("git push origin --del old", "deny"),
        ("git push --pru", "deny"),
        ("git push --bran", "deny"),
        ("git push -ud origin x", "deny"),
        ("git am -n x.patch", "deny"),
        ("git push --follow-tags", "ask"),
        ("git push --progress --dry-run", "ask"),
        ("git commit --no-verbose -m x", None),
        # the hooks themselves
        ("rm .git/hooks/pre-push", "deny"),
        ("rm -rf .git/hooks", "deny"),
        ("rm -rf .git", "deny"),
        ("rm -f C:/x/.git/hooks/*", "deny"),
        ("cd .git/hooks && rm pre-commit", "deny"),
        ("cd .git; mv hooks x", "deny"),
        ("mv .git/hooks/pre-push /tmp", "deny"),
        ("echo 'exit 0' > .git/hooks/pre-push", "deny"),
        ("echo x >> .git\\hooks\\pre-push", "deny"),
        ("echo x | tee .git/hooks/pre-push", "deny"),
        ("chmod -x .git/hooks/pre-commit", "deny"),
        ("sed -i s/a/b/ .git/hooks/commit-msg", "deny"),
        ("cp /x .git/hooks/pre-push", "deny"),
        ("find .git/hooks -type f -delete", "deny"),
        ('rm "$(git rev-parse --git-path hooks)/pre-push"', "deny"),
        ("Remove-Item -Recurse .git\\hooks", "deny"),
        ("Set-Content .git\\hooks\\pre-push ''", "deny"),
        ("'x' | Out-File .git/hooks/pre-push", "deny"),
        ("ls -la .git/hooks", None),
        ("cat .git/hooks/pre-push", None),
        ("head .git/hooks/pre-push > x.txt", None),
        ("rm .git/index.lock", None),
        ("rm .gitignore.bak", None),
        # GitHub without gh
        ("curl -X POST https://api.github.com/repos/a/b/releases", "deny"),
        ("curl -sXDELETE https://api.github.com/repos/a/b", "deny"),
        ("curl https://api.github.com/repos/a/b/issues -d '{}'", "deny"),
        ("curl --json '{}' https://api.github.com/x", "deny"),
        ("curl.exe --request PATCH 'https://api.github.com/x?a=1&b=2'", "deny"),
        ("curl 'https://api.github.com/x?a=1&b=2' --request=PUT", "deny"),
        ("curl -T x.zip https://uploads.github.com/repos/a/b/releases/1/assets", "deny"),
        ("Invoke-RestMethod -Method Post https://api.github.com/x", "deny"),
        ("irm https://api.github.com/x -Body $b -Method:Patch", "deny"),
        ("Invoke-WebRequest -Uri https://api.github.com/x -Method DELETE", "deny"),
        ("wget --post-data=x https://api.github.com/x", "deny"),
        ("curl -s https://api.github.com/repos/a/b/releases", None),
        ("curl -X GET https://api.github.com/x", None),
        ("irm https://api.github.com/x", None),
        ("curl -X POST http://127.0.0.1:8714/api/backups", None),
    ],
)
def test_what_claude_may_run(command, want):
    got = claude.decide(command)
    assert (got and got[0]) == want


def test_the_plain_forms_are_refused_by_the_settings_too():
    deny = json.loads((ROOT / ".claude/settings.json").read_text(encoding="utf-8"))["permissions"]["deny"]
    for tool in ("Bash", "PowerShell"):
        assert {f"{tool}(gh secret *)", f"{tool}(gh auth token*)"} <= set(deny)
    assert "Edit(/.git/hooks/**)" in deny


# ------------------------------------------------------------------ the content of every file, whatever git takes it for
@pytest.fixture()
def repo(tmp_path, monkeypatch):
    """A repository of its own: nothing here touches the real one."""
    root = tmp_path / "repo"
    root.mkdir()

    def git(*args: str) -> str:
        who = ("-c", "user.name=x", "-c", "user.email=x@users.noreply.github.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false")
        return subprocess.run(["git", "-C", str(root), *who, *args], capture_output=True, check=True, text=True).stdout

    git("init", "-q", "-b", "master")
    (root / "first.txt").write_text("first\n")
    git("add", ".")
    git("commit", "-qm", "chore: first")
    monkeypatch.setattr(guard, "ROOT", root)
    monkeypatch.setattr(guard, "courses", lambda: lambda name, text: iter(()))
    for who in ("AUTHOR", "COMMITTER"):
        monkeypatch.setenv(f"GIT_{who}_EMAIL", "x@users.noreply.github.com")
        monkeypatch.setenv(f"GIT_{who}_NAME", "x")
    return type("Repo", (), {"root": root, "git": staticmethod(git)})


KEY = "gh" + "p_" + "a1B2" * 9
TEXT = f"a line\nanother, {KEY}\n"
ENCODED = {
    "utf-8": TEXT.encode(),
    "utf-8 with a mark": b"\xef\xbb\xbf" + TEXT.encode(),
    "utf-16 with a mark": TEXT.encode("utf-16"),
    "utf-16-be with a mark": b"\xfe\xff" + TEXT.encode("utf-16-be"),
    "utf-16-le": TEXT.encode("utf-16-le"),
    "utf-16-be": TEXT.encode("utf-16-be"),
    "utf-32 with a mark": TEXT.encode("utf-32"),
    "utf-32-le": TEXT.encode("utf-32-le"),
    "utf-32-be": TEXT.encode("utf-32-be"),
    "hanzi in utf-16-le": ("字影，" * 20 + TEXT).encode("utf-16-le"),
    "a NUL byte": TEXT.encode() + b"\0",
    "a NUL byte inside": TEXT.replace("a1B2", "a1\0B2", 1).encode(),
}


def ways(repo, capsys, files: dict[str, bytes]) -> dict[str, str]:
    """What each way of checking says about a commit with these files."""
    said = {}
    for name, raw in files.items():
        (repo.root / name).parent.mkdir(parents=True, exist_ok=True)
        (repo.root / name).write_bytes(raw)
    repo.git("add", "-A")
    before = repo.git("rev-parse", "HEAD").strip()
    for way in ("staged", "push", "tree", "history"):
        capsys.readouterr()
        if way == "staged":
            code = guard.staged()
            repo.git("commit", "-qm", "chore: more")
        elif way == "push":
            code = guard.push("origin", f"refs/heads/master {repo.git('rev-parse', 'HEAD').strip()} refs/heads/master {before}\n")
        else:
            code = guard.main([way])
        said[way] = capsys.readouterr().out
        assert code == bool(said[way]), (way, said[way])
    return said


@pytest.mark.parametrize("how", ENCODED)
def test_a_key_is_found_however_the_text_is_stored(client, repo, capsys, how):
    for way, said in ways(repo, capsys, {"note.txt": ENCODED[how]}).items():
        assert "note.txt:2  a key or a token" in said and KEY not in said, (way, said)


def test_a_byte_order_mark_says_how_to_read_a_file():
    """Also one with signs that an ordinary text does not have."""
    odd = "\x1b\ue000" + TEXT
    assert guard.mine_.texts(odd.encode("utf-16-le")) is None or TEXT not in "".join(guard.mine_.texts(odd.encode("utf-16-le")))
    for mark, encoding in (("\ufeff", "utf-16-le"), ("\ufeff", "utf-16-be"), ("\ufeff", "utf-32-le"), ("\ufeff", "utf-32-be")):
        assert guard.mine_.texts((mark + odd).encode(encoding)) == [odd], encoding


@pytest.mark.parametrize("how", ENCODED)
def test_the_text_of_a_release_is_read_the_same_way(client, tmp_path, capsys, how):
    (tmp_path / "release.md").write_bytes(ENCODED[how])
    assert guard.text([str(tmp_path / "release.md")]) == 1 and "line 2  a key" in capsys.readouterr().out
    (tmp_path / "release.md").write_bytes(b"\x93\xff\xfe\x01")
    with pytest.raises(guard.Stop):
        guard.text([str(tmp_path / "release.md")])


@pytest.mark.parametrize(
    "raw", [b"r\xe9sum\xe9\n", bytes(range(256)) * 20, b"\0\1\2\xff" * 99, b"wOF2" + bytes(range(256))], ids=["latin", "bytes", "more", "font"]
)
def test_a_file_that_cannot_be_read_stops_everything(client, repo, capsys, raw):
    for way, said in ways(repo, capsys, {"frontend/x.bin": raw}).items():
        assert "frontend/x.bin (the file)  something that cannot be read as text" in said, way


def test_the_fonts_pass_in_their_folders_only(client, repo, capsys):
    font = b"wOF2" + bytes(range(256))
    fine = {"frontend/src/assets/fonts/a/a.woff2": font, "src/ziying/static/assets/a-1.woff2": font}
    assert not any(ways(repo, capsys, fine).values())
    (repo.root / "x").write_bytes(b"")
    for name, raw in (("fonts/a.woff2", font), ("src/ziying/static/a.bin", font), ("src/ziying/static/assets/b.woff2", b"\xff\0" + font)):
        assert all(f"{name} (the file)" in said for said in ways(repo, capsys, {name: raw}).values()), name


def test_ordinary_files_go_through_every_way(client, repo, capsys):
    files = {"a.py": b"x = 1\n", "b.md": "字影 Zìyǐng\r\n".encode(), "empty": b"", "c.txt": "plain\n".encode("utf-16")}
    assert not any(ways(repo, capsys, files).values())


def test_my_own_words_are_found_in_such_a_file_too(client, repo, capsys):
    post(client, "/api/content/guests", {"initial": "l-", "name": "Linda", "notes": "She waits at the old stone bridge."})
    for way, said in ways(repo, capsys, {"n.txt": "x\nhe waits at the old stone bridge\n".encode("utf-16")}).items():
        assert ("n.txt:2  guest's notes" in said) == (way in ("staged", "push")), (way, said)  # the others run without my database


# ------------------------------------------------------------------ what is compared
def compared(client):
    return private.read_mine(client.home)


def test_my_sources_my_labels_and_what_i_typed(loaded):
    client = loaded
    page = "https://Example.com/Lessons/Some-Page?id=7"
    client.put("/api/content/characters/1", json={"source_url": page}).raise_for_status()
    client.put("/api/content/characters/2", json={"source_url": "https://example.org/"}).raise_for_status()
    client.put(
        "/api/settings", json={"labels_preset": "custom", "labels": {"guest": "Lodger", "place": "Stage", "review_guest": "Guest review"}}
    ).raise_for_status()
    sid = post(client, "/api/sessions", {"mode": "due"})["session_id"]
    card = client.get(f"/api/sessions/{sid}/next").json()["card"]["card_id"]
    post(client, f"/api/sessions/{sid}/answer", {"card_id": card, "rating": 1, "typed_answer": "Velvet Armchair", "typed_keyword": "marmalade"})
    with sqlite3.connect(client.home / "ziying.db") as c:  # an answer of 0.4: the keyword and the pinyin in one field
        c.execute("UPDATE review_log SET typed_pinyin = NULL, typed_keyword = 'Marmalade \u00b7 t\u01d4'")
    c.close()
    mine = compared(client)
    kinds = lambda text: [kind for _, kind in mine.find(text, names=True)]  # noqa: E731
    for shown in (page, page.lower(), page.upper(), "see example.com/lessons/some-page?id=7.", f'"{page}"'):
        assert kinds(shown) == ["character's source_url"], shown
    for other in ("https://example.com/", "example.com", "https://example.org/", "https://example.org/other", page + "8", "https://example.com/lessons"):
        assert kinds(other) == [], other
    assert kinds("'Lodger'") == ["label"] and kinds("the velvet armchair") == ["something typed in a review"]
    assert kinds("'Stage' 'Guest' 'Guest review' 'marmalade' 'Marmalade, t\u01d4'") == []  # the presets' words, and a single word typed


def test_what_the_dictionary_says_is_not_mine_when_it_is_typed(loaded, monkeypatch):
    sid = post(loaded, "/api/sessions", {"mode": "due", "kinds": ["scene_read"]})["session_id"]
    with sqlite3.connect(loaded.home / "ziying.db") as c:
        card = c.execute("SELECT id FROM card WHERE kind = 'scene_read' LIMIT 1").fetchone()[0]
    c.close()
    post(loaded, f"/api/sessions/{sid}/answer", {"card_id": card, "rating": 3, "typed_keyword": "armour plate"})
    assert [*compared(loaded).find("armour plate")]
    monkeypatch.setattr(private, "dictionary", lambda path: lambda key: {("armour", "plate")})
    assert not [*compared(loaded).find("armour plate")]


def test_pinyin_typed_for_its_own_item_is_not_mine(loaded):
    post(loaded, "/api/content/words", {"text": "好人", "pinyin": "hǎorén", "meaning": "Good person", "level": 3})
    sid = post(loaded, "/api/sessions", {"mode": "due", "kinds": ["scene_read"]})["session_id"]
    with sqlite3.connect(loaded.home / "ziying.db") as c:
        word = c.execute("SELECT id FROM card WHERE kind = 'word_read' LIMIT 1").fetchone()[0]
        other = c.execute("SELECT id FROM card WHERE kind = 'guest' LIMIT 1").fetchone()[0]
        for card, typed in ((word, "hao3 ren2"), (other, "ma ren")):
            c.execute(
                "INSERT INTO review_log(card_id, session_id, reviewed_at, rating, typed_answer, state_before_json, state_after_json, scheduler, "
                "scheduler_version, params_hash) VALUES (?, ?, 'x', 3, ?, '{}', '{}', 'x', '1', 'x')",
                (card, sid, typed),
            )
    c.close()
    mine = compared(loaded)
    assert not [*mine.find("'hao ren' 'hao3 ren2'")] and [*mine.find("'ma ren'")]


def test_a_new_setting_with_text_stops_the_check(loaded):
    from ziying.settings import DEFAULTS

    assert set(DEFAULTS) <= private.SETTINGS | {"labels"}, "look at the new setting: can it hold text of the user's own?"
    with sqlite3.connect(loaded.home / "ziying.db") as c:
        c.execute("INSERT INTO setting VALUES ('how_many', '5')")
    c.close()
    compared(loaded)  # a number tells nothing
    for value in ('"some text"', '""', '["x"]', '{"a": "b"}', "{}", "broken"):
        with sqlite3.connect(loaded.home / "ziying.db") as c:
            c.execute("INSERT OR REPLACE INTO setting VALUES ('greeting', ?)", (value,))
        c.close()
        with pytest.raises(private.Changed, match="greeting"):
            compared(loaded)


def test_every_text_of_the_database_is_known_to_the_check(client, tmp_path):
    """A new table or column stops the check until someone has looked at it: this fails first, before a commit does."""
    from ziying import db

    conn = db.connect(tmp_path / "new.db")
    db.init_db(conn)
    mine = private.Mine(lambda key: set(), set())
    mine.read(conn)
    conn.execute("CREATE TABLE diary(id INTEGER, text TEXT)")
    with pytest.raises(private.Changed, match="diary"):
        mine.read(conn)
    conn.close()


def test_approved_words_and_short_names(tmp_path):
    mine = private.Mine(lambda key: set(), set())
    mine.approved = {("harbour",)}
    mine.add_name("-a", "Harbour", "place", "name", "")
    first, last = "Una", "Zed"
    mine.add_name("u-", f"{first} {last}", "guest", "name", "")
    assert not list(mine.find("'Harbour'")) and len(list(mine.find("'Una'"))) == 1


def test_the_hooks_of_our_own_start_on_windows_too(monkeypatch, tmp_path):
    monkeypatch.setattr(guard, "lines", lambda *a: [str(tmp_path)])
    monkeypatch.setattr(guard.subprocess, "run", lambda *a, **k: type("Done", (), {"returncode": 0}))
    assert guard.install() == 0
    for file, what in (("pre-push.legacy", "push"), ("commit-msg", "message")):
        first, call = (tmp_path / file).read_text(encoding="utf-8").splitlines()
        assert first == "#!/usr/bin/env sh" and call.endswith(f'scripts/guard.py" {what} "$1"')  # pre-commit finds no /bin/sh there
