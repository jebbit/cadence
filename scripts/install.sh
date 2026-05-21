#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_PATH="${CADENCE_DB_PATH:-$HOME/.cadence/cadence.db}"
SERVER_ENTRY="$REPO_ROOT/packages/server/dist/index.js"

step() { printf "\n→ %s\n" "$*"; }
fail() { printf "\n✗ %s\n" "$*" >&2; exit 1; }
warn() { printf "\n! %s\n" "$*" >&2; }

step "Verifying prerequisites"
command -v node >/dev/null || fail "node not found. See SETUP.md."
command -v pnpm >/dev/null || fail "pnpm not found. Run 'corepack enable && corepack prepare pnpm@latest --activate'."

NODE_MAJOR=$(node -e "console.log(process.versions.node.split('.')[0])")
if [[ "$NODE_MAJOR" -lt 20 ]]; then
  fail "Node 20+ required (found $NODE_MAJOR). See SETUP.md."
fi

step "Installing dependencies (pnpm install)"
cd "$REPO_ROOT"
pnpm install --frozen-lockfile 2>/dev/null || pnpm install

step "Building server"
pnpm --filter @ofrusch/cadence build

step "Running migrations against $DB_PATH"
mkdir -p "$(dirname "$DB_PATH")"
CADENCE_DB_PATH="$DB_PATH" pnpm --filter @ofrusch/cadence db:migrate

if [[ "${1:-}" != "--no-seed" ]]; then
  step "Seeding fake history"
  if CADENCE_DB_PATH="$DB_PATH" pnpm --filter @ofrusch/cadence seed; then
    : # seed succeeded
  else
    warn "Seed failed — the scaffold ships an unimplemented stub at packages/server/seed/seed.ts."
    warn "Builder: implement the seed script and re-run 'pnpm --filter @ofrusch/cadence seed'."
    warn "Continuing install without seeded data."
  fi
else
  step "Skipping seed (--no-seed)"
fi

step "Registering MCP server with Claude Desktop and Claude Code"
node "$REPO_ROOT/scripts/_register-mcp.mjs" "$SERVER_ENTRY" "$DB_PATH"

step "Installing CLAUDE.md snippet"
bash "$REPO_ROOT/packages/skill/install.sh"

cat <<EOF

✓ Cadence installed.

  DB:           $DB_PATH
  Server entry: $SERVER_ENTRY

Restart Claude Desktop and any open \`claude\` sessions, then try:
  /cadence-plan-today
or just open a new session and Cadence will greet you about any forgotten tasks.

NOTE: this is a scaffold. The MCP tools are stubs that throw 'not implemented'
until you implement them. See BUILDERS-DAY.md for the punch list.

To uninstall: bash scripts/uninstall.sh
EOF
