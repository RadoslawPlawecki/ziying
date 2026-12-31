"""Scheduler registry. Add a new algorithm by registering a factory here."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from .base import CardState, Rating, ReviewContext, Scheduler
from .sm2_steps import PARAM_DOCS as SM2_STEPS_PARAM_DOCS
from .sm2_steps import Sm2Steps, Sm2StepsParams

_FACTORIES: dict[str, Callable[[dict[str, Any] | None], Scheduler]] = {
    "sm2-steps": lambda params: Sm2Steps(Sm2StepsParams.from_dict(params)),
}

PARAM_DOCS: dict[str, dict[str, str]] = {"sm2-steps": SM2_STEPS_PARAM_DOCS}
DEFAULT_PARAMS: dict[str, dict[str, Any]] = {"sm2-steps": Sm2StepsParams().to_dict()}


def make_scheduler(name: str = "sm2-steps", params: dict[str, Any] | None = None) -> Scheduler:
    try:
        return _FACTORIES[name](params)
    except KeyError:
        raise ValueError(f"Unknown scheduler {name!r}. Available: {', '.join(_FACTORIES)}") from None


def available() -> list[str]:
    return list(_FACTORIES)


__all__ = [
    "CardState",
    "Rating",
    "ReviewContext",
    "Scheduler",
    "make_scheduler",
    "available",
    "PARAM_DOCS",
    "DEFAULT_PARAMS",
]
