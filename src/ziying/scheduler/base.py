"""Scheduler interface shared by every algorithm.

A scheduler is a pure function of (card state, rating, context). It never touches
the database or reads the clock: the caller passes `now` in. That makes it easy to
unit-test and to swap algorithms later, and lets `rebuild` replay the review log.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field, replace
from datetime import datetime, timedelta, timezone
from enum import IntEnum
from typing import Any, Protocol


class Rating(IntEnum):
    INCORRECT = 1
    TOO_HARD = 2
    GOOD = 3
    TOO_EASY = 4

    @property
    def label(self) -> str:
        return {1: "Incorrect", 2: "Too hard", 3: "Good", 4: "Too easy"}[int(self)]


@dataclass(frozen=True)
class CardState:
    state: str = "new"  # new | learning | review | relearning
    due_at: datetime | None = None  # timezone-aware UTC
    interval_days: float | None = None
    prev_interval_days: float | None = None
    ease: float | None = None
    step: int | None = None
    reps: int = 0
    successes: int = 0
    lapses: int = 0
    consecutive_failures: int = 0
    last_reviewed_at: datetime | None = None

    def to_json(self) -> dict[str, Any]:
        d = asdict(self)
        for k in ("due_at", "last_reviewed_at"):
            d[k] = d[k].isoformat() if d[k] else None
        return d

    @classmethod
    def from_json(cls, d: dict[str, Any]) -> "CardState":
        d = dict(d)
        for k in ("due_at", "last_reviewed_at"):
            if d.get(k):
                d[k] = datetime.fromisoformat(d[k])
        known = {f for f in cls.__dataclass_fields__}
        return cls(**{k: v for k, v in d.items() if k in known})

    def with_(self, **changes: Any) -> "CardState":
        return replace(self, **changes)


@dataclass(frozen=True)
class ReviewContext:
    now: datetime  # timezone-aware
    card_id: int = 0  # seeds the interval fuzz so preview == apply
    think_ms: int | None = None
    day_start_hour: int = 4
    tz: Any = field(default=None)  # tzinfo for day boundaries; None = system local

    def local(self, dt: datetime) -> datetime:
        return dt.astimezone(self.tz) if self.tz else dt.astimezone()

    def day_start(self, dt: datetime) -> datetime:
        """Start of the study day containing `dt` (local `day_start_hour`), in UTC."""
        loc = self.local(dt)
        start = loc.replace(hour=self.day_start_hour, minute=0, second=0, microsecond=0)
        if loc < start:
            start -= timedelta(days=1)
        return start.astimezone(timezone.utc)


class Scheduler(Protocol):
    name: str
    version: str

    def params_dict(self) -> dict[str, Any]: ...

    def params_hash(self) -> str: ...

    def apply(self, card: CardState, rating: Rating, ctx: ReviewContext) -> CardState:
        """State after answering `card` with `rating` at ctx.now."""
        ...

    def preview(self, card: CardState, ctx: ReviewContext) -> dict[Rating, CardState]:
        """Next state for each rating; drives the 'Repeat in' button labels."""
        ...
