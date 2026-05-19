#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET="${HOME}/.claude/CLAUDE.md"
COMMANDS_SRC="${HERE}/commands"
COMMANDS_DST="${HOME}/.claude/commands"
BEGIN="<!-- BEGIN cadence -->"
END="<!-- END cadence -->"

# 1) Strip the CLAUDE.md snippet.
if [[ ! -f "$TARGET" ]]; then
  echo "Cadence: nothing to remove (no $TARGET)"
elif ! grep -qF "$BEGIN" "$TARGET"; then
  echo "Cadence: no Cadence block in $TARGET"
else
  awk -v begin="$BEGIN" -v end="$END" '
    $0 == begin { skip = 1; next }
    $0 == end   { skip = 0; next }
    !skip
  ' "$TARGET" > "$TARGET.tmp" && mv "$TARGET.tmp" "$TARGET"

  echo "Cadence: removed block from $TARGET"
fi

# 2) Remove installed slash commands (only the ones this skill owns).
if [[ -d "$COMMANDS_DST" ]]; then
  for f in "$COMMANDS_SRC"/*.md; do
    [[ -e "$f" ]] || continue
    name="$(basename "$f")"
    if [[ -f "$COMMANDS_DST/$name" ]]; then
      rm "$COMMANDS_DST/$name"
      echo "Cadence: removed slash command /$(basename "$name" .md)"
    fi
  done
fi
