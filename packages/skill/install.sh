#!/usr/bin/env bash
set -euo pipefail

TARGET="${HOME}/.claude/CLAUDE.md"
SOURCE="$(dirname "$0")/CADENCE-CLAUDE.md"
BEGIN="<!-- BEGIN cadence -->"
END="<!-- END cadence -->"

if [[ ! -f "$SOURCE" ]]; then
  echo "Cadence: missing snippet at $SOURCE" >&2
  exit 1
fi

mkdir -p "$(dirname "$TARGET")"
touch "$TARGET"

if grep -qF "$BEGIN" "$TARGET"; then
  awk -v begin="$BEGIN" -v end="$END" -v src="$SOURCE" '
    $0 == begin {
      print
      while ((getline line < src) > 0) {
        if (line != begin && line != end) print line
      }
      skip = 1
      next
    }
    $0 == end { skip = 0; next }
    !skip
  ' "$TARGET" > "$TARGET.tmp" && mv "$TARGET.tmp" "$TARGET"
  echo "Cadence: updated existing block in $TARGET"
else
  printf "\n" >> "$TARGET"
  cat "$SOURCE" >> "$TARGET"
  echo "Cadence: appended block to $TARGET"
fi

echo "Done. Restart Claude Code / Claude Desktop to pick up the change."
