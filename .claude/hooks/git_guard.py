"""Before Claude runs a command: a push asks the user each time; forcing a push, skipping the hooks and every `gh` command that
is not known to only look is refused. The rules in settings.json say the same for the plain forms; this also sees `git -C folder push`,
several commands in one line and the settings that switch the hooks off."""

import json
import re
import sys

GIT = r"\bgit(?:\.exe)?[\"']?(?:\s+(?:-[Cc]\s+(?:\"[^\"]*\"|'[^']*'|\S+)|--?[\w-]+(?:=\S+)?))*\s+"
REST = r"[^\n;|&]*?"
# what `gh` may do: look. Everything else is refused, a command it learns later too
GH = r"\bgh(?:\.exe)?[\"']?\s+"
GH_GROUPS = (
    "agent-task|alias|api|attestation|auth|browse|cache|codespace|config|copilot|extension|gist|gpg-key|issue|label|org|pr|preview|project|release|repo|"
    "ruleset|run|search|secret|ssh-key|status|variable|workflow"
)
GH_LOOKS = (
    r"(?:(?!api\b)[\w-]+\s+(?:list|ls|view|checks|check|diff|status|watch|download|verify)\b|search\b|status\b"
    r"|api\b(?!" + REST + r"\s(?:-X|--method|-[fF]|--(?:raw-)?field|--input)))"
)
DENY = [
    (GH + rf"(?=(?:{GH_GROUPS})\b)(?!{GH_LOOKS})", "changing something on GitHub with gh; the user does it on the page"),
    (
        GIT + r"push\b" + REST + r"\s(--force[\w-]*|-[a-zA-Z]*f[a-zA-Z]*|--mirror|--all|--branches|--delete|-d|--prune|--no-verify)\b",
        "forcing, mirroring or deleting with a push",
    ),
    (GIT + r"push\b" + REST + r"\s[\"']?(\+|:)[\w/]", "a push that rewrites or deletes"),
    (GIT + r"\w[\w-]*\b" + REST + r"\s--no-verify\b", "skipping the hooks"),
    (GIT + r"commit\b" + REST + r"\s-[a-zA-Z]*n[a-zA-Z]*(?=\s|$)", "skipping the hooks"),
    (r"core\.hooksPath", "another folder for the hooks"),
    (r"\b(SKIP|PRE_COMMIT_ALLOW_NO_CONFIG)\s*=", "skipping a hook"),
    (r"\bpre[-_]commit\s+uninstall\b", "removing the hooks"),
]
ASK = [
    (GIT + r"(push|send-pack)\b", "This makes something public. Only after the user's OK in this conversation."),
]


def decide(command: str) -> tuple[str, str] | None:
    # what is only quoted, such as the text of a commit message, is no command
    bare = re.sub(r"<<-?\s*(['\"]?)(\w+)\1.*?\n\s*\2\b", " ", command, flags=re.S)
    bare = re.sub(r"@'\n.*?\n'@|@\"\n.*?\n\"@", " ", bare, flags=re.S)
    bare = re.sub(r"(\s(?:-[a-z]*m|--message))[\s=]*(\"(?:[^\"\\]|\\.)*\"|'[^']*')", r"\1 text", bare, flags=re.S)
    bare = re.sub(r"\\\n|`\n", " ", bare)
    for pattern, why in DENY:
        if re.search(pattern, bare):
            return "deny", f"Not allowed in this project: {why} (CLAUDE.md, Hard rules)."
    for pattern, why in ASK:
        if re.search(pattern, bare):
            return "ask", why
    return None


if __name__ == "__main__":
    got = decide(json.load(sys.stdin).get("tool_input", {}).get("command", ""))
    if got:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": got[0], "permissionDecisionReason": got[1]}}))
