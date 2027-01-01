"""Before Claude runs a command: a push asks the user each time; forcing a push, skipping the hooks and every `gh` command that
is not known to only look is refused. The rules in settings.json say the same for the plain forms; this also sees `git -C folder push`,
options before a subcommand, shortened options, several commands in one line, the settings that switch the hooks off, the hooks' own
files and GitHub's API without gh.

It catches mistakes, it is no security boundary: a command can be written in ways no pattern knows (a script, a variable, another
program). What must hold whatever is typed is checked by the git hooks (scripts/guard.py) and on GitHub."""

import json
import re
import sys

OPTION = r"(?:-[CcR]|--repo|--hostname|--git-dir|--work-tree|--namespace)(?:\s+|=)(?:\"[^\"]*\"|'[^']*'|\S+)|--?[\w-]+(?:=(?:\"[^\"]*\"|'[^']*'|\S+))?"
GIT = rf"\bgit(?:\.exe)?[\"']?(?:\s+(?:{OPTION}))*+\s+"
REST = r"[^\n;|&]*?"
# what `gh` may do: look. Everything else is refused, a command it learns later too; `gh secret` and what shows a token as well
OPTIONS = rf"(?:(?:{OPTION})\s+)*+"
GH = rf"\bgh(?:\.exe)?[\"']?\s+{OPTIONS}"
GH_GROUPS = (
    "agent-task|alias|api|attestation|auth|browse|cache|codespace|config|copilot|extension|gist|gpg-key|issue|label|org|pr|preview|project|release|repo|"
    "ruleset|run|search|secret|ssh-key|status|variable|workflow"
)
GH_LOOKS = (
    rf"(?:(?!(?:api|secret)\b)[\w-]+\s+{OPTIONS}(?:list|ls|view|checks|check|diff|status(?!{REST}\s(?:-t|--show-token)\b)|watch|download|verify)\b"
    rf"|search\b|status\b|api\b(?!{REST}\s(?:-X|--method|-[fF]|--(?:raw-)?field|--input)))"
)
# the folder of the hooks, or all of .git
HOOKS = r"(?:(?<![\w-])\.git[/\\]+hooks\b|(?<![\w-])\.git[/\\]*(?:\*|[\"']?(?=\s|$|[;|&)]))|--git-path[=\s\"']+hooks\b)"
CHANGES = (
    r"(?<![\w.-])(?:rm|rmdir|del|erase|rd|ri|mv|mi|move|ren|rni|rename|cp|cpi|copy|install|ln|tee|touch|truncate|chmod|dd|sed\s+(?:-\w+\s+)*-i|perl\s+-\w*i|"
    r"Remove-Item|Move-Item|Copy-Item|Rename-Item|New-Item|Set-Content|Add-Content|Clear-Content|Out-File|Tee-Object)\b"
)
# another program that asks GitHub's API for something else than a look; an address in quotes may hold a &
WEB = re.compile(r"\b(?:curl|wget|Invoke-RestMethod|irm|Invoke-WebRequest|iwr)(?:\.exe)?\b(?:\"[^\"]*\"|'[^']*'|[^\n;|&\"'])*+", re.I)
API = re.compile(r"(?:api|uploads)\.github\.com\b", re.I)
WRITES = re.compile(
    r"\s(?:-[a-zA-Z]*X\s*+(?![\"']?(?:GET|HEAD)\b)|--request[=\s]++(?![\"']?(?:GET|HEAD)\b)|-[a-zA-Z]*[dFT](?![a-z])"
    r"|--(?:data|form|json|upload-file|post|body|method)|(?i:-Me\w*[:\s]++(?![\"']?(?:GET|HEAD)\b)|-(?:Body|InFile|Form)\b))"
)
DENY = [
    (GH + rf"(?=(?:{GH_GROUPS})\b)(?!{GH_LOOKS})", "changing something on GitHub with gh, or showing a secret; the user does it on the page"),
    (
        GIT + rf"push\b{REST}\s(?:--f(?!o?l)[\w-]*|-[a-zA-Z]*[fd][a-zA-Z]*(?![\w-])|--m[\w-]*|--al[\w-]*|--b[\w-]*|--de[\w-]*|--pru[\w-]*)",
        "forcing, mirroring or deleting with a push",
    ),
    (GIT + rf"push\b{REST}\s[\"']?(\+|:)[\w/]", "a push that rewrites or deletes"),
    # git takes any beginning of an option that is clear enough
    (GIT + rf"\w[\w-]*\b{REST}\s--no-v(?!erb)[\w-]*", "skipping the hooks"),
    (GIT + rf"(?:commit|am)\b{REST}\s-[a-zA-Z]*n[a-zA-Z]*(?=\s|$)", "skipping the hooks"),
    (r"(?i:\bhookspath\b)", "another folder for the hooks"),
    (r"(?i:\bGIT_CONFIG(?:_\w+)?[\"'}]?\s*=)|(?i:\bgit(?:\.exe)?\b" + REST + r"\binclude(?:if)?\.\S*path\b)", "settings of git from elsewhere"),
    (rf"(?i:\bgit(?:\.exe)?\b{REST}\balias\.[\w-]+[\"']?(?:\s*=|\s+(?!\d*>)[^\s;|&]))", "an alias, which hides what runs"),
    (r"\b(SKIP|PRE_COMMIT_ALLOW_NO_CONFIG)\s*=", "skipping a hook"),
    (r"\bpre[-_]commit\s+uninstall\b", "removing the hooks"),
    (rf"(?i:{CHANGES}{REST}{HOOKS}|\bfind\b{REST}{HOOKS}{REST}\s-(?:delete|exec))", "changing the hooks"),
    (r"(?i:>\s*[\"']?[^\s;|&>]*\.git[/\\]+hooks\b)", "changing the hooks"),
    (rf"(?is:\b(?:cd|pushd|chdir|sl|Set-Location|Push-Location)\s+[\"']?[^\s;|&]*\.git(?:[/\\]\S*)?[\"']?\s*(?:&&|;|\n).*?{CHANGES})", "changing the hooks"),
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
    if any(API.search(m[0]) and WRITES.search(m[0]) for m in WEB.finditer(bare)):
        return "deny", "Not allowed in this project: changing something on GitHub; the user does it on the page (CLAUDE.md, Hard rules)."
    for pattern, why in ASK:
        if re.search(pattern, bare):
            return "ask", why
    return None


if __name__ == "__main__":
    got = decide(json.load(sys.stdin).get("tool_input", {}).get("command", ""))
    if got:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": got[0], "permissionDecisionReason": got[1]}}))
