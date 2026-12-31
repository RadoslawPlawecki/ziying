"""Nothing private leaves this computer: the checks of the git hooks (`install` puts them in place, once per clone).

    uv run python scripts/guard.py install         the hooks of .pre-commit-config.yaml and the check of a push
    ... guard.py staged | message FILE | push      what the hooks run
    ... guard.py text FILE...                      a release, an issue or a pull request, before it is published ("-": from a pipe)
    ... guard.py tree | history                    every file | and every commit, without my database (for CI, which must not know it)

It stops for my own words (private_data.py, against the real database, read only), databases, backups, exports, recordings, pictures,
feedback, keys, e-mail addresses, local paths with a user name and names of courses. It says where and of what kind, never the text.
A check that can't run stops too: exit code 0 only means that everything was looked at.
"""

from __future__ import annotations

import importlib.util
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import private_data as mine_  # noqa: E402

NONE = "0" * 40
TAG = re.compile(r"refs/tags/(v\d+\.\d+\.\d+)")
PLACES = [
    (re.compile(r"(^|/)(feedback/|FEEDBACK\.md$)", re.I), "a feedback note", re.compile(r"^\.claude/skills/feedback/")),
    (re.compile(r"\.(db|sqlite3?|db3)([-.].*)?$", re.I), "a database", None),
    (re.compile(r"\.(zip|bak|tar|t?gz|7z|rar)$", re.I), "a backup or an archive", None),
    (re.compile(r"(ziying-export[^/]*|-export|(^|/)export[^/]*)\.(json|csv)$", re.I), "an export", None),
    (re.compile(r"\.(mp3|wav|ogg|opus|m4a|aac|flac|webm|mp4|mov|mkv)$", re.I), "a recording", None),
    (re.compile(r"\.(png|jpe?g|gif|webp|bmp|tiff?|heic|avif|pdf)$", re.I), "a picture or a screenshot", None),
    (re.compile(r"(^|/)(\.env[^/]*|id_(rsa|ed25519|ecdsa)[^/]*|credentials[^/]*\.json)$|\.(pem|key|p12|pfx|kdbx)$", re.I), "a key", None),
]
CONTENT = [  # the first bytes of a file, whatever it is called
    (re.compile(rb"SQLite format 3\0"), "a database"),
    (re.compile(rb"PK\x03\x04|\x1f\x8b|7z\xbc\xaf"), "a backup or an archive"),
    (re.compile(rb"ID3|\xff[\xfb\xf3\xf2]|OggS|fLaC|RIFF....WAVE", re.S), "a recording"),
    (re.compile(rb"\x89PNG|\xff\xd8\xff|GIF8|RIFF....WEBP|BM.{4}\0\0\0\0|%PDF", re.S), "a picture or a screenshot"),
]
SECRET = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{40,}|\bsk-[A-Za-z0-9_-]{24,}"
    r"|\b(AKIA|ASIA)[A-Z0-9]{16}\b|\bxox[abprs]-[\w-]{10,}|\bAIza[\w-]{35}|\bnpm_[A-Za-z0-9]{36}|\bpypi-[\w-]{50,}"
)
# as a file has them: code that only names the format, or builds the rows, is no export
EXPORT = re.compile(r'\{\s*"format"\s*:\s*"ziying-full/\d+",?\s*"(exported_at|levels)"|"table_\w+"\s*:\s*\[\s*\{\s*"\w+"\s*:\s*["\d]')
EMAIL = re.compile(r"(?<![\w.+/-])[\w.+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b")
NO_ONE = re.compile(r"noreply|@(users\.)?example\.|@[\w.-]+\.(ts|js|mjs|css|py|test|invalid)$", re.I)
LOCAL = re.compile(r"(?i:[a-z]:[\\/]+(users|documents and settings)[\\/]+|(?<![\w.])/([a-z]/)?(home|users)/)(?!(public|you|user|runner|name)\b)[\w.-]+")
# the one line Dependabot signs its commits with, in a commit message and nowhere else
DEPENDABOT = re.compile(r"^Signed-off-by: dependabot\[bot\] <support@github\.com>$", re.M)
LICENCES = "src/ziying/licenses/"  # the authors' own notices, addresses included
BUILT = "src/ziying/static/"  # whole libraries, and the texts of files that are looked through themselves
OWN_BUILD = re.compile(r"^src/ziying/static/|^frontend/src/assets/fonts/")


class Stop(Exception):
    """The check can't run, so nothing goes through."""


def courses():
    """course_names(file, text) of tests/test_names.py, the one list."""
    spec = importlib.util.spec_from_file_location("names_test", ROOT / "tests" / "test_names.py")
    module = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module.course_names


def by_place(name: str):
    yield from (kind for pattern, kind, but in PLACES if pattern.search(name) and not (but and but.search(name)))


def by_content(raw: bytes):
    yield from (kind for pattern, kind in CONTENT if pattern.match(raw))


def by_rule(name: str, text: str):
    """(line, kind) of everything in a text that anyone could tell is not for the public, without my database."""
    if name and mine_.LOCK_FILES.search(name):
        return
    rules = [(SECRET, "a key or a token"), (EXPORT, "an export"), (LOCAL, "a local path with a user name")]
    if not name.startswith(LICENCES):
        rules.append((EMAIL, "an e-mail address"))
    for pattern, kind in rules:
        for m in pattern.finditer(text):
            if not (pattern is EMAIL and NO_ONE.search(m[0])):
                yield text.count("\n", 0, m.start()) + 1, kind


class Check:
    def __init__(self, own: bool = True) -> None:
        self.found: list[str] = []
        self.own = None
        self.courses = courses()
        if own:
            data = Path(os.environ.get("ZIYING_HOME") or "~/Ziying").expanduser()
            if not (data / "ziying.db").is_file():
                raise Stop("there is no database to compare with (ZIYING_HOME, or Ziying in the home folder)")
            self.own = mine_.read_mine(data)

    def add(self, where: str, kind: str) -> None:
        line = f"  {where}  {kind}"
        if line not in self.found:
            self.found.append(line)

    def file(self, name: str, where: str = "") -> None:
        for kind in [*by_place(name), *(mine_.in_name(self.own, name) if self.own else ())]:
            self.add(f"{where}{name} (the file)", kind)

    def text(self, name: str, text: str, where: str, number=lambda n: n) -> None:
        for line, kind in by_rule(name, text):
            self.add(f"{where}{name}:{number(line)}", kind)
        if not mine_.LOCK_FILES.search(name) and not name.startswith(BUILT):
            for m in self.courses(name, text):
                self.add(f"{where}{name}:{number(text.count(chr(10), 0, m.start()) + 1)}", "the name of a course or an app")
        if self.own and not mine_.LOCK_FILES.search(name):
            for line, kind in mine_.in_text(self.own, name, text):
                self.add(f"{where}{name}:{number(line)}", kind)

    def message(self, text: str, where: str) -> None:
        text = DEPENDABOT.sub("", text)
        for line, kind in [
            *by_rule("", text),
            *(self.own.find(text, False, True) if self.own else ()),
            *((text.count("\n", 0, m.start()) + 1, "the name of a course or an app") for m in self.courses("", text)),
        ]:
            self.add(f"{where}, line {line}", kind)

    def changes(self, diff: str, where: str) -> None:
        for name, text, numbers in mine_.added(diff):
            self.file(name, where)
            self.text(name, text, where, lambda n: numbers[n - 1])

    def person(self, who: str, where: str) -> None:
        if "noreply" not in who:
            self.add(where, "an e-mail address other than noreply")

    def done(self, what: str) -> int:
        if not self.found:
            return 0
        print(f"Stopped: {what} would make this public:", *self.found, sep="\n")
        print("Replace it, never skip the check. An ordinary word that may be public goes into public-words.txt in the data folder.")
        return 1


def git(*args: str, stdin: bytes | None = None) -> bytes:
    done = subprocess.run(["git", "-C", str(ROOT), "-c", "core.quotepath=off", *args], capture_output=True, input=stdin)
    if done.returncode:
        raise Stop(f"git {args[0]} failed: {done.stderr.decode('utf-8', 'replace').strip()[:200]}")
    return done.stdout


def lines(*args: str) -> list[str]:
    return [x for x in git(*args).decode("utf-8", "replace").split("\0" if "-z" in args else "\n") if x]


DIFF = ("--format=", "--unified=0", "--no-color", "--no-ext-diff", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/")


def blobs(check: Check, found: dict[str, tuple[str, str]]) -> None:
    """The first bytes of each file by its content's id: {id: (where, name)}."""
    out, at = git("cat-file", "--batch", stdin="".join(f"{b}\n" for b in found).encode()) if found else b"", 0
    for blob, (where, name) in found.items():
        head, _, _ = out[at : at + 200].partition(b"\n")
        if not re.fullmatch(rb"[0-9a-f]+ blob \d+", head):
            raise Stop("a file could not be read")
        size = int(head.split()[2])
        for kind in by_content(out[at + len(head) + 1 : at + len(head) + 33]):
            if not (OWN_BUILD.match(name) and name.endswith(".woff2")):
                check.add(f"{where}{name} (the file)", kind)
        at += len(head) + size + 2


def changed_blobs(raw: list[str], where: str) -> dict[str, tuple[str, str]]:
    """From the lines of `git diff --raw --no-abbrev`."""
    found = {}
    for line in raw:
        fields, _, name = line.partition("\t")
        mode, blob = fields.split()[1], fields.split()[3]
        if mode in ("100644", "100755", "120000") and set(blob) != {"0"}:
            found.setdefault(blob, (where, name))
    return found


def staged() -> int:
    check = Check()
    check.person(git("var", "GIT_AUTHOR_IDENT").decode(), "the author of the commit")
    check.person(git("var", "GIT_COMMITTER_IDENT").decode(), "the committer")
    check.changes(git("diff", "--cached", *DIFF[1:]).decode("utf-8", "replace"), "")
    blobs(check, changed_blobs(lines("diff", "--cached", "--raw", "--no-abbrev", "--no-renames"), ""))
    return check.done("this commit")


def message(path: str) -> int:
    text = Path(path).read_text(encoding="utf-8", errors="replace").split("# ------------------------ >8", 1)[0]
    check = Check()
    check.message("\n".join("" if x.startswith("#") else x for x in text.split("\n")), "the commit message")
    return check.done("this commit message")


def refused(refs: list[list[str]]) -> list[str]:
    """What a push may not do at all."""
    bad = []
    for local, sha, remote, public in refs:
        name = remote.removeprefix("refs/heads/").removeprefix("refs/tags/")
        tag = TAG.fullmatch(remote)
        if sha == NONE:
            bad.append(f"  {name}: would be deleted")
        elif remote != "refs/heads/master" and not tag:
            bad.append(f"  {name}: only master and tags like v0.10.0 become public")
        elif local != remote:
            bad.append(f"  {name}: is not pushed from {name} itself")
        elif tag and public != NONE:
            bad.append(f"  {name}: a public tag is never moved")
        elif (
            not tag and public != NONE and subprocess.run(["git", "-C", str(ROOT), "merge-base", "--is-ancestor", public, sha], capture_output=True).returncode
        ):
            bad.append(f"  {name}: would rewrite what is public already (or it was not fetched)")
        elif (
            tag
            and subprocess.run(
                ["git", "-C", str(ROOT), "merge-base", "--is-ancestor", f"{sha}^{{commit}}", "refs/heads/master"], capture_output=True
            ).returncode
        ):
            bad.append(f"  {name}: is not on master")
    return bad


def commits(check: Check, new: list[str]) -> None:
    """Authors, messages and changes of these commits."""
    found: dict[str, tuple[str, str]] = {}
    for c in new:
        where = f"{c[:7]} "
        author, committer, text = git("log", "-1", "--format=%ae%x00%ce%x00%B", c).decode("utf-8", "replace").split("\0", 2)
        check.person(author, f"{where}(its author)")
        check.person(committer, f"{where}(its committer)")
        check.message(text, f"{where}message")
        check.changes(git("show", "-m", "--first-parent", *DIFF, c).decode("utf-8", "replace"), where)
        for blob, place in changed_blobs(
            lines("show", "-m", "--first-parent", "--root", "--format=", "--raw", "--no-abbrev", "--no-renames", c), where
        ).items():
            found.setdefault(blob, place)
    blobs(check, found)


def push(remote: str, given: str) -> int:
    refs = [x.split() for x in given.splitlines() if x.strip()]
    if any(len(r) != 4 for r in refs):
        raise Stop("git's list of what is pushed was not understood")
    if bad := refused(refs):
        print("Stopped: this push is not allowed:", *bad, sep="\n")
        return 1
    if not refs:
        return 0
    check = Check()
    known = {r[3] for r in refs if r[3] != NONE}
    new = lines("rev-list", "--reverse", *(r[1] for r in refs), "--not", *known, f"--remotes={remote}")
    commits(check, new)
    for local, sha, _, _ in refs:
        if TAG.fullmatch(local) and lines("cat-file", "-t", sha) == ["tag"]:
            head, _, text = git("cat-file", "tag", sha).decode("utf-8", "replace").partition("\n\n")
            check.person(head.split("\ntagger ", 1)[-1], f"{local} (its author)")
            check.message(text, local)
    # the files as they will be, once more: a name could be in my data only since they were committed
    for sha in {r[1] for r in refs}:
        tree(check, f"{sha}^{{commit}}")
    return check.done("this push")


def tree(check: Check, commit: str) -> None:
    entries = [(x.split("\t", 1)[1], x.split()[2]) for x in lines("ls-tree", "-r", "-z", commit) if x.split()[1] == "blob"]
    out, at = git("cat-file", "--batch", stdin="".join(f"{b}\n" for _, b in entries).encode()), 0
    for name, blob in entries:
        head, _, _ = out[at : at + 200].partition(b"\n")
        size, start = int(head.split()[2]), at + len(head) + 1
        raw, at = out[start : start + size], start + size + 1
        check.file(name)
        for kind in by_content(raw[:32]):
            check.add(f"{name} (the file)", kind)
        try:
            check.text(name, raw.decode("utf-8"), "")
        except UnicodeDecodeError:
            continue


def text(paths: list[str]) -> int:
    check = Check()
    for p in paths:
        given = sys.stdin.buffer.read().decode("utf-8") if p == "-" else Path(p).read_text(encoding="utf-8")
        check.message(given, "the text" if p == "-" else Path(p).name)
    return check.done("this text")


def install() -> int:
    """pre-commit's own hooks; ours for the message, without pre-commit, which takes longer than the check; and, before pre-commit's
    (as its "legacy" hook), ours for a push: pre-commit looks only at the first branch of a push and not at all at a deletion."""
    hooks = Path(lines("rev-parse", "--path-format=absolute", "--git-path", "hooks")[0])
    hooks.mkdir(parents=True, exist_ok=True)
    python = Path(sys.executable).as_posix()
    # `env`: pre-commit starts the hook itself, and on Windows it finds no /bin/sh
    for file, what in (("pre-push.legacy", "push"), ("commit-msg", "message")):
        call = f'exec "{python}" -X utf8 "$(git rev-parse --show-toplevel)/scripts/guard.py" {what} "$1"'
        (hooks / file).write_text(f"#!/usr/bin/env sh\n{call}\n", encoding="utf-8", newline="\n")
        (hooks / file).chmod(0o755)
    return subprocess.run([sys.executable, "-m", "pre_commit", "install", "--install-hooks"], cwd=ROOT).returncode


def main(args: list[str]) -> int:
    match args:
        case ["install"]:
            return install()
        case ["staged"]:
            return staged()
        case ["message", path]:
            return message(path)
        case ["push", remote]:
            return push(remote, sys.stdin.read())
        case ["text", *paths] if paths:
            return text(paths)
        case ["tree"]:
            check = Check(own=False)
            tree(check, "HEAD")
            return check.done("the repository")
        case ["history"]:
            check = Check(own=False)
            commits(check, lines("rev-list", "--reverse", "HEAD"))
            tree(check, "HEAD")
            return check.done("the repository or one of its commits")
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    try:
        code = main(sys.argv[1:])
    except Exception as e:  # whatever it is: nothing goes through unchecked
        print(f"Stopped: the check could not run, so nothing was let through. {type(e).__name__}: {e}")
        code = 2
    sys.exit(code)
