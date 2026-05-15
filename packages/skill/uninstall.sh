#!/usr/bin/env bash
set -euo pipefail

TARGET="${HOME}/.claude/CLAUDE.md"
BEGIN="<!-- BEGIN cadence -->"
END="<!-- END cadence -->"

if [[ ! -f "$TARGET" ]]; then
  echo "Cadence: nothing to remove (no $TARGET)"
  exit 0
fi

if ! grep -qF "$BEGIN" "$TARGET"; then
  echo "Cadence: no Cadence block in $TARGET"
  exit 0
fi

awk -v begin="$BEGIN" -v end="$END" '
  $0 == begin { skip = 1; next }
  $0 == end   { skip = 0; next }
  !skip
' "$TARGET" > "$TARGET.tmp" && mv "$TARGET.tmp" "$TARGET"

echo "Cadence: removed block from $TARGET"
