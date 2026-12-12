"""How many single-character syllables of CC-CEDICT have no recording?

Run after `uv run ziying setup`:

    uv run python scripts/audio_coverage.py [--data DIR] [--list]

It reads the installed dictionary (resources/cedict.db) and the installed recordings
(resources/audio/) of the data folder and prints the coverage; --list prints every syllable
without a recording, with how many characters use it.
"""

from __future__ import annotations

import argparse
import os
import sqlite3
import sys
from collections import Counter
from pathlib import Path


def coverage(cedict_db: Path, has_recording) -> tuple[Counter, Counter]:
    """(characters per syllable, characters per syllable without a recording)."""
    conn = sqlite3.connect(f"file:{cedict_db.as_posix()}?mode=ro", uri=True)
    try:
        per_syllable = Counter(r[0].lower() for r in conn.execute("SELECT numbered FROM reading"))
    finally:
        conn.close()
    missing = Counter({s: n for s, n in per_syllable.items() if not has_recording(s)})
    return per_syllable, missing


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--data", help="data folder (default: ~/Ziying, or $ZIYING_HOME)")
    p.add_argument("--list", action="store_true", help="list the syllables without a recording")
    args = p.parse_args(argv)
    if args.data:
        os.environ["ZIYING_HOME"] = str(Path(args.data).expanduser().resolve())

    from ziying import resources

    db = resources.cedict_db()
    if not db.is_file() or not resources.audio_files():
        print("The dictionary or the recordings are not installed. Run `uv run ziying setup` first.")
        return 1
    syllables, missing = coverage(db, lambda s: resources.recording_name(s) is not None)
    chars = sum(syllables.values())
    chars_missing = sum(missing.values())
    print(f"Recordings: {len(resources.audio_files())} files in {resources.root() / 'audio'}")
    print(f"Distinct syllables in single-character readings: {len(syllables)}")
    print(f"  without a recording: {len(missing)} ({len(missing) / len(syllables):.1%})")
    print(f"Single-character readings: {chars}")
    print(f"  without a recording: {chars_missing} ({chars_missing / chars:.1%})")
    if args.list and missing:
        print("\nSyllable  readings")
        for s, n in sorted(missing.items(), key=lambda x: (-x[1], x[0])):
            print(f"{s:<9} {n}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
