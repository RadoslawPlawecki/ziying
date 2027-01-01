"""The one check of every relative path that comes from outside: from a request, an import, a full export or a backup.

It only reads the text and never touches the disk. On Windows already looking at a path can reach another computer, so it comes before
anything that resolves a path or asks whether a file is there. That the file is inside its folder is the second check (`inside()`).
"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

LONGEST_PART = 255  # bytes: what common file systems take for one name
LONGEST = 1000
# names that Windows keeps for devices, in every folder and with any extension
DEVICE = re.compile(r"(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9\u00b9\u00b2\u00b3])[ ]*(?:\..*)?", re.I | re.S)


class BadPath(ValueError):
    """Not a path inside a folder of the app."""


def relative(path: str) -> str:
    """`path` as it came, or BadPath."""
    try:
        size = len(path.encode("utf-8"))
    except UnicodeEncodeError:  # half a character
        raise BadPath("This path cannot be read") from None
    if not path or size > LONGEST or re.search(r"[\\:]", path) or any(unicodedata.category(c) == "Cc" for c in path):
        raise BadPath("This path cannot be used")
    for part in path.split("/"):  # a slash at either end gives an empty part
        if not part or part[-1] in ". " or len(part.encode("utf-8")) > LONGEST_PART or DEVICE.fullmatch(part):
            raise BadPath("This path cannot be used")
    return path


def inside(root: Path, path: str) -> Path | None:
    """The file `path` of the folder `root`; None when the path is refused, leads out of the folder or has no file."""
    try:
        target = (root / relative(path)).resolve()
        return target if root.resolve() in target.parents and target.is_file() else None
    except (BadPath, OSError):  # OSError: longer than this computer takes, with the folder before it
        return None
