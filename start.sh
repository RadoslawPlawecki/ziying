#!/bin/sh
# macOS / Linux: start Ziying (double-click on macOS after `chmod +x start.sh`, or run ./start.sh)
cd "$(dirname "$0")" && exec uv run ziying "$@"
