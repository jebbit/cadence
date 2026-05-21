#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET="${HOME}/.claude/CLAUDE.md"
SOURCE="${HERE}/CADENCE-CLAUDE.md"
COMMANDS_SRC="${HERE}/commands"
COMMANDS_DST="${HOME}/.claude/commands"
BEGIN="<!-- BEGIN cadence -->"
END="<!-- END cadence -->"

if [[ ! -f "$SOURCE" ]]; then
  echo "Cadence: missing snippet at $SOURCE" >&2
  exit 1
fi

mkdir -p "$(dirname "$TARGET")" "$COMMANDS_DST"
touch "$TARGET"

# 1) Inject (or refresh) the CLAUDE.md proactive-behavior snippet between markers.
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

# 2) Remove pre-0.4.1 unprefixed command files (renamed to cadence-*).
for name in checkin.md checkoff.md plan-today.md wrap-up.md; do
  if [[ -f "$COMMANDS_DST/$name" ]]; then
    rm "$COMMANDS_DST/$name"
    echo "Cadence: removed legacy /$(basename "$name" .md) (renamed to /cadence-$(basename "$name" .md))"
  fi
done

# 3) Install slash commands into ~/.claude/commands/ so Claude Code can see them.
#    Each cadence-plan-today.md becomes /cadence-plan-today, etc.
for f in "$COMMANDS_SRC"/*.md; do
  [[ -e "$f" ]] || continue
  name="$(basename "$f")"
  cp "$f" "$COMMANDS_DST/$name"
  echo "Cadence: installed slash command /$(basename "$name" .md)"
done

echo "Done. Restart Claude Code / Claude Desktop to pick up the change."
