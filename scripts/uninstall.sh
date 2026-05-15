#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_PATH="${CADENCE_DB_PATH:-$HOME/.cadence/cadence.db}"

echo "→ Removing CLAUDE.md snippet"
bash "$REPO_ROOT/packages/skill/uninstall.sh"

echo "→ Unregistering MCP server"
node "$REPO_ROOT/scripts/_unregister-mcp.mjs"

if [[ -f "$DB_PATH" ]]; then
  read -p "Delete the Cadence database at $DB_PATH? [y/N] " ans
  if [[ "${ans:-N}" =~ ^[Yy]$ ]]; then
    rm -f "$DB_PATH"
    echo "  ✓ removed $DB_PATH"
  else
    echo "  · kept $DB_PATH"
  fi
fi

echo "Done. Node, pnpm, and nvm are not touched."
