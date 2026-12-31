"""The checks that keep private data on this computer: what guard.py finds without a database, and what Claude Code may run.
The hooks themselves (a commit, a push, a missing database) are tried out in a scratch copy, never against a real one."""

import importlib.util
import sqlite3
from pathlib import Path

import pytest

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
    ],
)
def test_a_file_that_never_belongs_here_is_named(name):
    assert list(guard.by_place(name))


@pytest.mark.parametrize(
    "name", ["src/ziying/db.py", ".claude/skills/feedback/SKILL.md", "examples/example-content.json", "src/ziying/backup.py", "frontend/src/keyboard.ts"]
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
    ],
)
def test_what_claude_may_run(command, want):
    got = claude.decide(command)
    assert (got and got[0]) == want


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
