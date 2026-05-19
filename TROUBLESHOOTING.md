# Troubleshooting

## "Slash commands aren't available in a new session"

Claude Code only reads MCP registrations and slash-command files at session
start. After running `claude mcp add` or `npx -y @ofrusch/cadence install-skill`,
you must **open a fresh `claude` session** — restarting tabs isn't enough on
all platforms. Verify with:

```bash
claude mcp list | grep cadence    # should show "✓ Connected"
ls ~/.claude/commands             # should include plan-today.md, checkin.md, etc.
```

## Claude Desktop doesn't see the MCP server

Full-quit Claude Desktop (not just close the window — Cmd+Q on macOS) and
relaunch. Claude Desktop only re-reads MCP configs at full process start.

## "Cannot find module" after running install.sh

```bash
cd /path/to/cadence
pnpm install
pnpm --filter @ofrusch/cadence build
```

## A `cadence_*` tool errors with "not implemented"

That's expected. The scaffold ships stub handlers — implement the tool in
`packages/server/src/tools/<tool_name>.ts` and rebuild (`pnpm --filter
@ofrusch/cadence build`), then restart Claude Desktop.

## `seed` fails with "not implemented"

Same situation: `packages/server/seed/seed.ts` is a stub. The install
script warns and continues. Implement the seed script and re-run
`pnpm --filter @ofrusch/cadence seed` when you want test data.

## `cadence_start_day` returns the wrong date

Timezone misconfigured. Check:

```bash
echo $TZ
```

If empty, set it in your shell startup file:

```bash
export TZ=America/New_York   # or your zone
```

Or set `CADENCE_TZ` explicitly in `.env`.

## Permission denied on scripts/install.sh

```bash
chmod +x scripts/install.sh scripts/uninstall.sh packages/skill/install.sh packages/skill/uninstall.sh
```

## pnpm version too old

```bash
corepack prepare pnpm@latest --activate
pnpm --version   # should now be 9.x+
```

## MCP config not found on Linux

The install script targets `~/.config/Claude/claude_desktop_config.json` on
Linux. If your Claude Desktop install uses a different path, add the entry
manually:

```json
{
  "mcpServers": {
    "cadence": {
      "command": "node",
      "args": ["/absolute/path/to/cadence/packages/server/dist/index.js"],
      "env": { "CADENCE_DB_PATH": "/home/you/.cadence/cadence.db" }
    }
  }
}
```

## Stale prompts after editing CADENCE-CLAUDE.md

The snippet is read on every Claude Desktop / Claude Code start. After
editing `packages/skill/CADENCE-CLAUDE.md`, re-run
`bash packages/skill/install.sh` (it updates the injected block) and restart
Claude.

## Reset the DB

```bash
rm ~/.cadence/cadence.db
bash scripts/install.sh
```

Or run without seed: `bash scripts/install.sh --no-seed`.
