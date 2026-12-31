#!/bin/sh
# Inserts a new batch heading at the top of FEEDBACK.md, under the comment.
set -e
f=FEEDBACK.md
[ -f "$f" ] || { echo "FEEDBACK.md not found"; exit 1; }
h="## Batch $(date +%F), branch $(git branch --show-current), commit $(git rev-parse --short HEAD)"
awk -v h="$h" '{print} !d && /--[>]/ {print ""; print h; print ""; d=1}' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
echo "Added: $h"