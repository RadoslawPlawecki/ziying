"""sm2-steps: an SM-2 variant with learning steps.

Default behaviour:
  * a new card shows Incorrect 5 min / Too hard 1 day / Good 1 day / Too easy 6 days
  * pressing Good every time gives roughly 1 day, 6 days, 13 days and so on
Every number is a parameter.

Phases
  new        never reviewed
  learning   answered Incorrect before ever graduating; repeats after minutes
  review     graduated; intervals in days
  relearning a review card answered Incorrect; repeats after minutes, then returns
             to review with a shrunken interval

Review-card formulas (I = current interval, d = days late, E = ease before this review):
  Too hard:  max(I + 1, (I + d/4) * hard_multiplier)
  Good:      max(I + 1, (I + d/2) * E);  if I <= first Good interval: second_interval
  Too easy:  max(Good + 1, Good * easy_bonus)
  Incorrect: relearning steps, then max(minimum_lapse_interval, I * lapse_multiplier)
Then: optional slow-answer factor, cap, +/- fuzz (seeded by card id and review count,
so the button preview always equals the real outcome), round to whole days.
"""

from __future__ import annotations

import hashlib
import json
import random
from dataclasses import asdict, dataclass, field, fields
from datetime import timedelta
from typing import Any

from .base import CardState, Rating, ReviewContext


@dataclass(frozen=True)
class Sm2StepsParams:
    learning_steps_minutes: tuple[float, ...] = (5.0,)
    relearning_steps_minutes: tuple[float, ...] = (5.0,)
    graduating_interval_hard: float = 1.0
    graduating_interval_good: float = 1.0
    graduating_interval_easy: float = 6.0
    second_interval: float = 6.0
    starting_ease: float = 2.2
    ease_delta_incorrect: float = -0.20
    ease_delta_hard: float = -0.15
    ease_delta_good: float = 0.0
    ease_delta_easy: float = 0.15
    minimum_ease: float = 1.3
    hard_multiplier: float = 1.2
    easy_bonus: float = 1.3
    lapse_multiplier: float = 0.2
    minimum_lapse_interval: float = 1.0
    maximum_interval: float = 3650.0
    fuzz: float = 0.05
    fuzz_min_interval: float = 3.0
    slow_answer_seconds: float | None = None  # None = off
    slow_answer_factor: float = 0.85

    @classmethod
    def from_dict(cls, d: dict[str, Any] | None) -> "Sm2StepsParams":
        if not d:
            return cls()
        names = {f.name for f in fields(cls)}
        clean = {k: v for k, v in d.items() if k in names}
        for k in ("learning_steps_minutes", "relearning_steps_minutes"):
            if k in clean and clean[k] is not None:
                clean[k] = tuple(float(x) for x in clean[k])
        return cls(**clean)

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["learning_steps_minutes"] = list(self.learning_steps_minutes)
        d["relearning_steps_minutes"] = list(self.relearning_steps_minutes)
        return d


PARAM_DOCS: dict[str, str] = {
    "learning_steps_minutes": "Repeat delays (minutes) after Incorrect on a new or learning card",
    "relearning_steps_minutes": "Repeat delays (minutes) after Incorrect on a review card",
    "graduating_interval_hard": "First interval (days) when a new card is answered Too hard",
    "graduating_interval_good": "First interval (days) when a new card is answered Good",
    "graduating_interval_easy": "First interval (days) when a new card is answered Too easy",
    "second_interval": "Interval (days) for Good when the current interval is still the first one",
    "starting_ease": "Ease given to a card when it graduates; Good multiplies the interval by it",
    "ease_delta_incorrect": "Ease change on Incorrect (review cards only)",
    "ease_delta_hard": "Ease change on Too hard",
    "ease_delta_good": "Ease change on Good",
    "ease_delta_easy": "Ease change on Too easy",
    "minimum_ease": "Ease never drops below this",
    "hard_multiplier": "Growth factor for Too hard",
    "easy_bonus": "How much further Too easy goes than Good",
    "lapse_multiplier": "Share of the old interval kept after Incorrect (0 = full reset)",
    "minimum_lapse_interval": "Shortest interval (days) after relearning",
    "maximum_interval": "Upper cap on any interval (days)",
    "fuzz": "Random spread (± share) applied to intervals; shorter ones (see Fuzz min interval) are not randomised",
    "fuzz_min_interval": "Intervals shorter than this (days) are not randomised",
    "slow_answer_seconds": "If set: thinking longer than this shortens Good/Too easy intervals",
    "slow_answer_factor": "Multiplier used by the slow-answer adjustment",
}


def _round_days(x: float) -> float:
    return float(int(x + 0.5))


class Sm2Steps:
    name = "sm2-steps"
    version = "1"

    def __init__(self, params: Sm2StepsParams | None = None):
        self.p = params or Sm2StepsParams()

    # -- metadata -----------------------------------------------------------
    def params_dict(self) -> dict[str, Any]:
        return self.p.to_dict()

    def params_hash(self) -> str:
        raw = json.dumps(self.params_dict(), sort_keys=True).encode()
        return hashlib.sha256(raw).hexdigest()[:12]

    # -- public API ---------------------------------------------------------
    def preview(self, card: CardState, ctx: ReviewContext) -> dict[Rating, CardState]:
        return {r: self.apply(card, r, ctx) for r in Rating}

    def apply(self, card: CardState, rating: Rating, ctx: ReviewContext) -> CardState:
        rating = Rating(rating)
        now = ctx.now
        base = card.with_(
            reps=card.reps + 1,
            last_reviewed_at=now,
            successes=card.successes + (1 if rating >= Rating.TOO_HARD else 0),
            consecutive_failures=(card.consecutive_failures + 1) if rating == Rating.INCORRECT else 0,
        )
        if card.state in ("new", "learning"):
            return self._learning(card, base, rating, ctx)
        if card.state == "relearning":
            return self._relearning(card, base, rating, ctx)
        return self._review(card, base, rating, ctx)

    # -- phases -------------------------------------------------------------
    def _learning(self, card: CardState, base: CardState, rating: Rating, ctx: ReviewContext) -> CardState:
        p = self.p
        steps = p.learning_steps_minutes
        if rating == Rating.INCORRECT and steps:
            return base.with_(state="learning", step=0, due_at=ctx.now + timedelta(minutes=steps[0]))
        if rating in (Rating.TOO_HARD, Rating.GOOD):
            nxt = (card.step if card.step is not None else 0) + 1
            if nxt < len(steps):
                return base.with_(state="learning", step=nxt, due_at=ctx.now + timedelta(minutes=steps[nxt]))
        # graduate (also Incorrect with no learning steps configured)
        grad = {
            Rating.INCORRECT: p.graduating_interval_hard,
            Rating.TOO_HARD: p.graduating_interval_hard,
            Rating.GOOD: p.graduating_interval_good,
            Rating.TOO_EASY: p.graduating_interval_easy,
        }[rating]
        ease = self._clamp_ease(p.starting_ease + self._ease_delta(rating, graduating=True))
        return self._to_review(base, grad, ease, ctx, prev=card.interval_days)

    def _relearning(self, card: CardState, base: CardState, rating: Rating, ctx: ReviewContext) -> CardState:
        p = self.p
        steps = p.relearning_steps_minutes
        if rating == Rating.INCORRECT and steps:
            return base.with_(step=0, due_at=ctx.now + timedelta(minutes=steps[0]))
        interval = card.interval_days or p.minimum_lapse_interval
        if rating in (Rating.TOO_HARD, Rating.GOOD):
            nxt = (card.step if card.step is not None else 0) + 1
            if nxt < len(steps):
                return base.with_(step=nxt, due_at=ctx.now + timedelta(minutes=steps[nxt]))
        if rating == Rating.TOO_EASY:
            interval = max(interval + 1, _round_days(interval * p.easy_bonus))
        ease = card.ease if card.ease is not None else p.starting_ease
        return self._to_review(base, interval, ease, ctx, prev=card.prev_interval_days)

    def _review(self, card: CardState, base: CardState, rating: Rating, ctx: ReviewContext) -> CardState:
        p = self.p
        ease = card.ease if card.ease is not None else p.starting_ease
        interval = card.interval_days or p.graduating_interval_good
        if rating == Rating.INCORRECT:
            new_ease = self._clamp_ease(ease + p.ease_delta_incorrect)
            lapse_interval = min(
                p.maximum_interval, max(p.minimum_lapse_interval, _round_days(interval * p.lapse_multiplier))
            )
            lapsed = base.with_(
                lapses=card.lapses + 1, ease=new_ease, prev_interval_days=interval, interval_days=lapse_interval
            )
            if p.relearning_steps_minutes:
                return lapsed.with_(
                    state="relearning",
                    step=0,
                    due_at=ctx.now + timedelta(minutes=p.relearning_steps_minutes[0]),
                )
            return self._to_review(lapsed, lapse_interval, new_ease, ctx, prev=interval)
        intervals = self.review_intervals(card, ctx)
        new_ease = self._clamp_ease(ease + self._ease_delta(rating, graduating=False))
        return self._to_review(base, intervals[rating], new_ease, ctx, prev=interval)

    def review_intervals(self, card: CardState, ctx: ReviewContext) -> dict[Rating, float]:
        """Whole-day intervals for Too hard / Good / Too easy on a review card."""
        p = self.p
        ease = card.ease if card.ease is not None else p.starting_ease
        interval = card.interval_days or p.graduating_interval_good
        late = self._days_late(card, ctx)

        hard = max(interval + 1, (interval + late / 4) * p.hard_multiplier)
        if interval <= p.graduating_interval_good:
            good = max(p.second_interval, (interval + late / 2) * ease)
        else:
            good = max(interval + 1, (interval + late / 2) * ease)
        easy = max(good + 1, good * p.easy_bonus)
        if (
            p.slow_answer_seconds is not None
            and ctx.think_ms is not None
            and ctx.think_ms > p.slow_answer_seconds * 1000
        ):
            good = max(interval + 1, good * p.slow_answer_factor)
            easy = max(good + 1, easy * p.slow_answer_factor)

        factor = self._fuzz_factor(ctx.card_id, card.reps)
        out: dict[Rating, float] = {}
        for r, raw in ((Rating.TOO_HARD, hard), (Rating.GOOD, good), (Rating.TOO_EASY, easy)):
            raw = min(raw, p.maximum_interval)
            if raw >= p.fuzz_min_interval:
                raw = min(raw * factor, p.maximum_interval)
            out[r] = max(1.0, _round_days(raw))
        # keep the buttons strictly ordered after rounding
        if out[Rating.GOOD] <= out[Rating.TOO_HARD] and out[Rating.GOOD] < p.maximum_interval:
            out[Rating.GOOD] = out[Rating.TOO_HARD] + 1
        if out[Rating.TOO_EASY] <= out[Rating.GOOD] and out[Rating.TOO_EASY] < p.maximum_interval:
            out[Rating.TOO_EASY] = out[Rating.GOOD] + 1
        return out

    # -- helpers ------------------------------------------------------------
    def _to_review(
        self, base: CardState, interval: float, ease: float, ctx: ReviewContext, prev: float | None
    ) -> CardState:
        interval = max(1.0, min(_round_days(interval), self.p.maximum_interval))
        due = ctx.day_start(ctx.now) + timedelta(days=interval)
        return base.with_(
            state="review", step=None, interval_days=interval, prev_interval_days=prev, ease=ease, due_at=due
        )

    def _ease_delta(self, rating: Rating, graduating: bool) -> float:
        p = self.p
        if rating == Rating.INCORRECT:
            return 0.0 if graduating else p.ease_delta_incorrect
        return {Rating.TOO_HARD: p.ease_delta_hard, Rating.GOOD: p.ease_delta_good, Rating.TOO_EASY: p.ease_delta_easy}[
            rating
        ]

    def _clamp_ease(self, ease: float) -> float:
        return round(max(self.p.minimum_ease, ease), 4)

    @staticmethod
    def _days_late(card: CardState, ctx: ReviewContext) -> float:
        if card.due_at is None:
            return 0.0
        delta = ctx.day_start(ctx.now) - ctx.day_start(card.due_at)
        return max(0.0, round(delta.total_seconds() / 86400))

    def _fuzz_factor(self, card_id: int, reps: int) -> float:
        if self.p.fuzz <= 0:
            return 1.0
        rng = random.Random(f"{card_id}:{reps}")
        return 1.0 + rng.uniform(-self.p.fuzz, self.p.fuzz)
