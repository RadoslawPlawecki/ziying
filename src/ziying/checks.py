"""What a value from outside must be before the app works with it: text, a whole number SQLite can hold, a web address. Used where data
comes in (the bodies of requests, imports, settings), so a wrong value is refused with a message and everything behind it can rely on
the type. A TypeError deeper down stays what it is: a fault of our own.
"""

from __future__ import annotations

import math
from collections.abc import Collection
from typing import Any

SMALLEST, LARGEST = -(2**63), 2**63 - 1  # what an INTEGER of SQLite holds
DEEPEST = 32  # lists and objects inside each other; the app's own files have 5


class FieldError(ValueError):
    """A value that cannot be saved, with the field it is in (shown under that field)."""

    def __init__(self, message: str, field: str):
        self.field = field
        super().__init__(message)


def plain(data: Any, what: str = "This request") -> Any:
    """`data` as it came from JSON, or ValueError: not too deep, every number one that SQLite and JSON can hold, every text readable."""
    left = [(data, 0)]
    while left:
        v, depth = left.pop()
        if isinstance(v, (dict, list)):
            if depth >= DEEPEST:
                raise ValueError(f"{what} has too many lists inside each other")
            left += ((x, depth + 1) for x in (v.values() if isinstance(v, dict) else v))
            if isinstance(v, dict):
                left += ((k, depth + 1) for k in v)
        elif isinstance(v, float) and not math.isfinite(v):
            raise ValueError(f"{what} has a number that is infinite or none at all")
        elif isinstance(v, int) and not SMALLEST <= v <= LARGEST:
            raise ValueError(f"{what} has a number that is too large")
        elif isinstance(v, str):
            try:
                v.encode("utf-8")
            except UnicodeEncodeError:
                raise ValueError(f"{what} has text that cannot be read") from None
    return data


def int64(v: int) -> int:
    if not SMALLEST <= v <= LARGEST:
        raise ValueError("is too large")
    return v


SAID = {"missing": "is missing", "int": "must be a whole number", "string": "must be text", "bool": "must be true or false", "list": "must be a list"}


def sentence(error: dict[str, Any]) -> str:
    """One problem that FastAPI found in a request, as a sentence: "rating must be a whole number"."""
    field = next((str(x) for x in reversed(error["loc"][1:]) if isinstance(x, str)), "")
    own = error.get("ctx", {}).get("error")
    if error["type"] == "value_error" and own is not None:
        return f"{field} {own}" if str(own).startswith("is ") else str(own)
    return f"{field or 'The request'} {SAID.get(error['type'].split('_')[0], 'cannot be used')}"


def text(v: Any, field: str) -> Any:
    """Text, a number (a file may have one without quotes) or nothing."""
    if v is not None and (isinstance(v, bool) or not isinstance(v, (str, int, float))):
        raise FieldError(f"{field} must be text", field)
    return v


def whole(v: Any, field: str) -> int | None:
    """Empty -> None. 14, 14.0 and "14" are the same."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    try:
        if isinstance(v, bool) or not isinstance(v, (int, str)) and not (isinstance(v, float) and v.is_integer()):
            raise ValueError
        n = int(v)
    except ValueError:
        raise FieldError(f"{field} must be a whole number", field) from None
    if not SMALLEST <= n <= LARGEST:
        raise FieldError(f"{field} is too large", field)
    return n


def row(v: Any, lists: Collection[str] = (), flags: Collection[str] = ()) -> dict[str, Any]:
    """An item with its fields: each is text, a number or nothing, apart from `lists` and the true-or-false ones."""
    if not isinstance(v, dict):
        raise ValueError("must be an object with fields")
    for k, x in v.items():
        if k not in lists and not (k in flags and isinstance(x, bool)):
            text(x, k)
    return v


def rows(v: Any, field: str) -> list[dict[str, Any]]:
    """A list of objects, or nothing. What is in each is for row()."""
    if v is not None and not (isinstance(v, list) and all(isinstance(x, dict) for x in v)):
        raise FieldError(f"{field} must be a list of objects", field)
    return v or []


def link(v: Any, field: str) -> str | None:
    """A web address: nothing else may become a link on the page."""
    v = str(v).strip() if text(v, field) is not None else ""
    if v and not v.lower().startswith(("http://", "https://")):
        raise FieldError("Start the link with http:// or https://", field)
    return v or None
