#!/usr/bin/env bash
set -euo pipefail

# Cadence one-line installer.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/jebbit/cadence/main/install.sh | bash
#
# What this does:
#   1. Verifies Node 20+ is installed.
#   2. Registers the Cadence MCP server with whichever clients are present:
#      - Claude Code (via `claude mcp add`)
#      - Claude Desktop (via `cadence-mcp install-desktop`)
#   3. Installs slash commands and the proactive-behavior snippet
#      (via `cadence-mcp install-skill`).
#
# Everything writes to user-owned paths only. No sudo, no auto-update.

PKG="@ofrusch/cadence"

step()  { printf "\n→ %s\n" "$*"; }
fail()  { printf "\n✗ %s\n" "$*" >&2; exit 1; }
note()  { printf "  %s\n" "$*"; }

step "Verifying Node 20+"
command -v node >/dev/null || fail "node not found. Install Node 20+ from https://nodejs.org"
NODE_MAJOR=$(node -e "console.log(process.versions.node.split('.')[0])")
[[ "$NODE_MAJOR" -ge 20 ]] || fail "Node 20+ required (found v$NODE_MAJOR)."
note "node $(node --version)"

REGISTERED_ANY=0

# Claude Code
if command -v claude >/dev/null; then
  step "Registering Cadence with Claude Code"
  # `claude mcp add` errors if the name already exists, so remove first.
  claude mcp remove --scope user cadence >/dev/null 2>&1 || true
  if claude mcp add cadence --scope user -- npx -y "$PKG"; then
    note "✓ Claude Code (user scope)"
    REGISTERED_ANY=1
  else
    fail "claude mcp add failed"
  fi
else
  note "Claude Code CLI (\`claude\`) not on PATH — skipping that target."
fi

# Claude Desktop — detect by checking the platform config dir.
PLATFORM="$(uname -s)"
DESKTOP_DIR=""
if [[ "$PLATFORM" == "Darwin" ]]; then
  DESKTOP_DIR="$HOME/Library/Application Support/Claude"
elif [[ "$PLATFORM" == "Linux" ]]; then
  DESKTOP_DIR="$HOME/.config/Claude"
fi

if [[ -n "$DESKTOP_DIR" && -d "$DESKTOP_DIR" ]]; then
  step "Registering Cadence with Claude Desktop"
  if npx -y -p "$PKG" cadence-mcp install-desktop; then
    REGISTERED_ANY=1
  else
    fail "cadence-mcp install-desktop failed"
  fi
else
  note "Claude Desktop not detected at \"$DESKTOP_DIR\" — skipping that target."
fi

if [[ "$REGISTERED_ANY" -eq 0 ]]; then
  fail "Neither Claude Code nor Claude Desktop is installed. See https://claude.com/claude-code"
fi

step "Installing slash commands and the proactive-behavior snippet"
npx -y -p "$PKG" cadence-mcp install-skill

cat <<'EOF'

✓ Cadence is installed.

  Restart Claude Code (Cmd+Q on macOS, then reopen) or Claude Desktop, then
  in a new session try: /cadence-plan-today

  To verify what's wired up:  npx -y -p @ofrusch/cadence cadence-mcp doctor
  To remove Claude Desktop:   npx -y -p @ofrusch/cadence cadence-mcp uninstall-desktop
  Source:                     https://github.com/jebbit/cadence

EOF
