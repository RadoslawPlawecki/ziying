"""What a request must be before anything else sees it, and the headers of every answer: the app is for its own page on this computer.

The outermost layer of the app (`App` in api.py), before routing, the forms and the idempotency keys:
  * the host is this computer: 127.0.0.1 or localhost
  * a write comes from the app's own page, or from a program that is no browser (it says neither where it comes from nor for whom)
  * the data is not read by another site; the page itself may be linked to
  * a body has a limit, counted before the form parser writes anything to the disk
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
from pathlib import Path

from starlette.types import ASGIApp, Message, Receive, Scope, Send

HOST = re.compile(r"(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?")
READS = ("GET", "HEAD", "OPTIONS")
PRIVATE = ("/api/", "/media/", "/resources/")  # what another site may not read
MIB = 1 << 20
LIMITS = {"/api/media": 20 * MIB, "/api/import": 50 * MIB}
LIMIT = 2 * MIB  # every other write
INLINE_SCRIPT = re.compile(r"<script(?![^>]*\ssrc\s*=)[^>]*>(.*?)</script[^>]*>", re.S | re.I)


def content_security_policy(page: Path) -> str:
    """Only the app's own files. The one script inside the page is allowed by its checksum, taken from the file as it is now."""
    html = page.read_bytes().decode("utf-8").replace("\r\n", "\n") if page.is_file() else ""
    sums = [base64.b64encode(hashlib.sha256(script.encode()).digest()).decode() for script in INLINE_SCRIPT.findall(html)]
    return "; ".join(
        (
            "default-src 'none'",
            " ".join(("script-src 'self'", *(f"'sha256-{s}'" for s in sums))),
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob:",
            "media-src 'self' blob:",
            "font-src 'self' data:",  # data: for the rare components, a font inside the stylesheet
            "connect-src 'self'",
            "worker-src 'self'",
            "base-uri 'none'",
            "form-action 'none'",
            "frame-ancestors 'none'",
        )
    )


class Refused(Exception):
    def __init__(self, status: int, detail: str) -> None:
        self.status, self.detail = status, detail


class RequestLayer:
    def __init__(self, app: ASGIApp, page: Path) -> None:
        self.app = app
        self.headers = [
            (name.encode(), value.encode())
            for name, value in {
                "content-security-policy": content_security_policy(page),
                "x-content-type-options": "nosniff",
                "x-frame-options": "DENY",
                "referrer-policy": "no-referrer",
                "cross-origin-resource-policy": "same-origin",
            }.items()
        ]

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "websocket":  # the app has none
            await send({"type": "websocket.close", "code": 1008, "reason": ""})
            return
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        ours = {name for name, _ in self.headers}

        async def answer(message: Message) -> None:
            if message["type"] == "http.response.start":
                message = {**message, "headers": [*(h for h in message.get("headers", ()) if h[0].lower() not in ours), *self.headers]}
            await send(message)

        try:
            check(scope)
            if scope["method"] not in READS:
                receive = await counted(scope, receive)
        except Refused as e:
            body = json.dumps({"detail": e.detail}).encode()
            head = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
            await answer({"type": "http.response.start", "status": e.status, "headers": head})
            await answer({"type": "http.response.body", "body": b"" if scope["method"] == "HEAD" else body})
            return
        await self.app(scope, receive, answer)


def values(scope: Scope, name: bytes) -> list[str]:
    return [v.decode("latin-1") for k, v in scope["headers"] if k.lower() == name]


def check(scope: Scope) -> None:
    hosts, origins, sites = (values(scope, name) for name in (b"host", b"origin", b"sec-fetch-site"))
    if len(hosts) != 1 or not HOST.fullmatch(hosts[0]):
        raise Refused(400, "Ziying answers only on this computer, at http://127.0.0.1 or http://localhost")
    if scope["method"] not in READS:
        if (origins and origins != [f"http://{hosts[0]}"]) or (sites and sites != ["same-origin"]):
            raise Refused(403, "Only Ziying's own page can change something")
    elif scope["path"].startswith(PRIVATE) and any(s in ("cross-site", "same-site") for s in sites):
        raise Refused(403, "Only Ziying's own page can read this")


async def counted(scope: Scope, receive: Receive) -> Receive:
    """The body, read here up to its limit, and then given on as it came: nothing behind this layer starts before all of it is there."""
    path = scope["path"]
    limit = LIMITS.get(path, LIMIT)
    what = "This file is" if path in LIMITS else "This is"
    too_large = Refused(413, f"{what} too large. The limit is {limit // MIB} MiB")
    lengths = values(scope, b"content-length")
    if lengths:
        if len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,18}", lengths[0]):
            raise Refused(400, "The length of the request is not a number")
        if int(lengths[0]) > limit:
            raise too_large
    messages: list[Message] = []
    size = 0
    while True:
        message = await receive()
        messages.append(message)
        if message["type"] != "http.request":  # the browser went away
            break
        size += len(message.get("body", b""))
        if size > limit:
            raise too_large
        if not message.get("more_body", False):
            break
    messages.reverse()

    async def again() -> Message:
        return messages.pop() if messages else await receive()

    return again
