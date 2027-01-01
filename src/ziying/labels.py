"""Display labels for every visible term. They change only what the interface shows: never data,
API field names or file formats.

One preset ships ("Memory palace", the default); "Custom" lets the user rename every term, singular
and plural, the review-type names and the rating labels.
"""

from __future__ import annotations

from typing import Any

from .checks import text

TERMS = ("guest", "place", "spot", "object", "scene", "word")
KINDS = ("guest", "place", "object", "scene_read", "scene_write", "word_read")
KEYS = (
    *[k for t in TERMS for k in (t, f"{t}s")],
    *[f"review_{k}" for k in KINDS],
    "rating_1",
    "rating_2",
    "rating_3",
    "rating_4",
)

RATINGS = {"rating_1": "Incorrect", "rating_2": "Too hard", "rating_3": "Good", "rating_4": "Too easy"}


def _preset(guest: str, place: str, spot: str, obj: str, scene: str, word: str = "Word", plurals: dict[str, str] | None = None) -> dict[str, str]:
    plurals = plurals or {}
    words = {"guest": guest, "place": place, "spot": spot, "object": obj, "scene": scene, "word": word}
    out: dict[str, str] = {}
    for key, word in words.items():
        out[key] = word
        out[f"{key}s"] = plurals.get(key, word + "s")
    out["review_guest"] = f"{guest} review"
    out["review_place"] = f"{place} review"
    out["review_object"] = f"{obj} review"
    out["review_scene_read"] = f"{scene} (read)"
    out["review_scene_write"] = f"{scene} (write)"
    out["review_word_read"] = f"{word} review"
    return {**out, **RATINGS}


PRESETS: dict[str, dict[str, str]] = {
    "memory-palace": _preset("Guest", "Place", "Spot", "Object", "Scene"),
}
# presets of 0.9 and before: whoever used one has its words under Custom (db.migrate_labels)
RETIRED: dict[str, dict[str, str]] = {"theatre": _preset("Performer", "Stage", "Mark", "Prop", "Scene")}
PRESET_TITLES = {"memory-palace": "Memory palace", "custom": "Custom"}
PRESET_NAMES = tuple(PRESET_TITLES)


def clean_custom(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        raise ValueError("labels must be an object of label keys to text")
    unknown = set(value) - set(KEYS)
    if unknown:
        raise ValueError(f"Unknown label keys: {', '.join(sorted(unknown))}")
    return {k: str(v).strip() for k, v in value.items() if text(v, k) is not None and str(v).strip()}


def effective(settings: dict[str, Any]) -> dict[str, str]:
    """The labels the interface uses now."""
    preset = settings.get("labels_preset", "memory-palace")
    if preset == "custom":
        return {**PRESETS["memory-palace"], **(settings.get("labels") or {})}
    return dict(PRESETS.get(preset, PRESETS["memory-palace"]))


def payload(settings: dict[str, Any]) -> dict[str, Any]:
    return {
        "preset": settings.get("labels_preset", "memory-palace"),
        "labels": effective(settings),
        "presets": PRESETS,
        "preset_titles": PRESET_TITLES,
        "keys": list(KEYS),
    }
