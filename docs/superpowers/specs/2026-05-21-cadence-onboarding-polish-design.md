# Cadence — onboarding polish (0.5.0)

**Status:** Approved design, ready for implementation planning
**Author:** Owen Carpenter
**Date:** 2026-05-21
**Context:** Cadence currently installs in two `npx` commands plus a Claude restart. That's fine for engineers comfortable with the terminal but a real obstacle for the Claude-Desktop-leaning user the project also wants to serve. This design closes the onboarding gap with three additions and a hostname-rename bundled into the same release.

---

## 1. Goals and non-goals

### Goals

- A single one-line install command that handles everything end-to-end.
- A diagnostic command (`cadence-mcp doctor`) that gives the user (and anyone helping them) a clear "what works, what doesn't" snapshot — no Claude session required.
- A first-class path to register Cadence with Claude Desktop without hand-editing JSON.
- Update the `github.com/ofrusch/cadence` → `github.com/jebbit/cadence` URL across the repo and the next-published package metadata.

### Non-goals

- Auto-update / self-upgrade logic. `npx -y` already pulls the latest tag on every spawn; explicit versioning belongs in `claude mcp add`'s args list, not in Cadence itself.
- A `cadence-mcp uninstall` mega-command. Each subcommand has its own paired removal; documenting them is sufficient.
- A browser-based or GUI first-run wizard. Cadence is stdio-only; no HTTP server. Conversational setup via `/cadence-setup` already covers the same ground for users already inside Claude.
- Republishing the npm package under a different scope. `@ofrusch/cadence` stays; only GitHub URLs change.

---

## 2. Architecture

Three new pieces working together. None require schema or database changes; all live inside the existing server package.

```
┌────────────────────────────────────────────────────────────────┐
│  install.sh (curl-pipe-bash, hosted at GitHub raw)             │
│  Verifies Node 20+, detects clients, runs the right registers, │
│  invokes install-skill, prints next steps.                     │
└──────────────────────────┬─────────────────────────────────────┘
                           │ shells out
            ┌──────────────┼──────────────────────────┐
            ▼              ▼                          ▼
   ┌────────────────┐ ┌────────────────────┐ ┌────────────────────┐
   │ claude mcp add │ │ cadence-mcp        │ │ cadence-mcp        │
   │ (Claude Code)  │ │ install-desktop    │ │ install-skill      │
   │                │ │ (Claude Desktop    │ │ (slash commands +  │
   │                │ │  JSON config)      │ │  CLAUDE.md snippet)│
   └────────────────┘ └────────────────────┘ └────────────────────┘

After install, anywhere:
   cadence-mcp doctor   →  prints a multi-section health report
```

Key choices:

- **`install.sh` is a thin shim.** All real work lives in `cadence-mcp` subcommands so behavior is consistent whether the user ran the one-liner or invoked subcommands manually.
- **No new state, no new credentials.** Doctor reads what already exists — config.json, the DB, env vars, gh status. Install-desktop writes to a known well-defined location with idempotent markers, like the snippet injection does today.
- **Failures degrade gracefully.** If Claude Code isn't installed, the script registers only for Desktop, and vice versa. Doctor reports `not installed` rather than erroring.

---

## 3. `install.sh`

Hosted at `https://raw.githubusercontent.com/jebbit/cadence/main/install.sh`. ~60 lines, plain bash, no third-party deps beyond `node` and `npx` (both of which Cadence requires to run at all).

### Behavior

```bash
#!/usr/bin/env bash
set -euo pipefail

# 1. Verify Node 20+. Print download URL and exit if missing/old.
# 2. Detect which clients are installed:
#    - `which claude`            → register via `claude mcp add cadence --scope user -- npx -y @ofrusch/cadence`
#    - Claude Desktop config dir → invoke `npx -y -p @ofrusch/cadence cadence-mcp install-desktop`
# 3. Run `npx -y -p @ofrusch/cadence cadence-mcp install-skill` for the snippet and slash commands.
# 4. Print a single "Done. Open Claude Code/Desktop and try /cadence-plan-today" block listing exactly what was registered.
```

### Client detection rules

- **Claude Code:** `command -v claude` returns 0 → register via `claude mcp add`.
- **Claude Desktop (macOS):** `~/Library/Application Support/Claude/` exists → register via `install-desktop`.
- **Claude Desktop (Linux):** `~/.config/Claude/` exists → register via `install-desktop`.
- **Claude Desktop (Windows):** documented manually; the script prints the manual path. WSL2 users follow the Linux branch.

Both branches run independently. If both clients are present, both get registered. If neither is present, the script exits 1 with a message pointing at <https://claude.com/claude-code>.

### Curl-pipe-bash safety surface

- Script lives in the repo at the URL — anyone can read it before piping.
- README adds the standard "review the script first" note: `curl ... | less` first if you want to inspect.
- No `sudo` anywhere; everything writes to `~/.claude/`, `~/.cadence/`, and (for Desktop) `~/Library/Application Support/Claude/` — all user-owned paths.
- No auto-update logic. The script downloads via npx and exits.

### Idempotency

Re-running the script is safe: `claude mcp add` is wrapped in a `claude mcp remove --scope user cadence` + add (matching `_register-mcp.mjs`); `install-desktop` and `install-skill` are already idempotent.

---

## 4. `cadence-mcp install-desktop`

New subcommand wired into the existing dispatcher (`src/index.ts` currently routes `serve` / `install-skill` / `help`).

### Config location detection

| Platform | Path |
|---|---|
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Linux | `~/.config/Claude/claude_desktop_config.json` |
| Windows | `%APPDATA%/Claude/claude_desktop_config.json` (best-effort) |

The path is overridable via a new `CADENCE_DESKTOP_CONFIG_PATH` env var so tests can sandbox.

### Write behavior

Reads existing JSON, merges (or creates) the `mcpServers.cadence` entry, writes back atomically (write to `${path}.tmp`, then `rename`):

```jsonc
{
  "mcpServers": {
    "cadence": {
      "command": "npx",
      "args": ["-y", "@ofrusch/cadence"]
    }
  }
}
```

### Error handling

- File doesn't exist → create the parent directory (if missing) and write a new file containing only the `mcpServers.cadence` entry.
- File exists but is unparseable → print the file path and exit 1 without modifying. Better to fail loudly than silently clobber.
- Idempotent: running twice writes the same final state. Other entries under `mcpServers` are preserved.

### Reuses

The merge logic in `scripts/_register-mcp.mjs` already handles Claude Desktop config-file writing. We extract that into `src/cli/install-desktop.ts` so both `install.sh` and the subcommand share one code path.

### `uninstall-desktop` (paired subcommand)

Same shape, deletes `mcpServers.cadence` and writes back. Preserves other entries.

---

## 5. `cadence-mcp doctor`

Diagnostic subcommand. Output is plain text in four sections (~30 lines total). Designed to be copy-pasteable into a GitHub issue.

### Output format

```
Cadence doctor
──────────────────────────────────────────────────────────────
Environment
  Node:          v20.10.0 ✓
  Cadence:       @ofrusch/cadence@0.5.0 ✓
  Platform:      darwin (Apple Silicon)

MCP registration
  Claude Code:    ✓ registered (user scope, npx -y @ofrusch/cadence)
  Claude Desktop: ✓ registered (~/Library/.../claude_desktop_config.json)

Database
  Path:          ~/.cadence/cadence.db
  Size:          124 KB
  Counts:        156 tasks, 47 days, 8 patterns, 12 signals (today)
  Last activity: 2 hours ago

Integrations
  GitHub (gh):   ✓ authenticated as @ofrusch
  Jira:          ✗ CADENCE_JIRA_BASE_URL is set but /rest/api/3/myself returned 401
                 → token may be expired. Run /cadence-setup to refresh.

──────────────────────────────────────────────────────────────
3 of 4 systems healthy. See above for details.
```

### Internal structure

Each section is implemented as a small function that returns:

```ts
type Section = {
  name: string;
  status: 'ok' | 'warn' | 'fail' | 'n/a';
  lines: Array<{ label: string; value: string; ok?: boolean }>;
};
```

The formatter is a single pass over `Section[]`. Adding a check later is trivial.

### Specific checks

**Environment**
- Node version via `process.versions.node`.
- Cadence version via `import.meta` resolution of the package's own `package.json`.
- Platform via `process.platform` + `process.arch`.

**MCP registration**
- Claude Code: shell out to `claude mcp list`, grep for `cadence:`.
- Claude Desktop: read the platform's config-file path (same logic as `install-desktop`), check for `mcpServers.cadence`.

**Database**
- Path from `config.dbPath`.
- Existence + size from `statSync`.
- Counts from one query each: `SELECT count(*) FROM tasks`, etc.
- Last activity: most recent `recordedAt` in `task_signals` or `done_at` in `tasks`, whichever's newer.

**Integrations**
- GitHub: `gh auth status` exit code. If 0, parse the `Logged in to github.com account` line for the username.
- Jira: if `getJiraConfig()` returns non-null, fetch `<base_url>/rest/api/3/myself` with 3-second `AbortController` timeout. Report OK / 401 / 403 / timeout / network error. Token never appears in output.

### Performance

Total wall-time budget: 5 seconds for the whole command. The Jira probe is the only thing that can block on network; everything else is local IO. The probe has a 3-second `AbortController` timeout, so even a misconfigured Jira returns within ~3.5 seconds end-to-end.

---

## 6. GitHub URL update

The repo currently lives at `github.com/jebbit/cadence`, not `github.com/ofrusch/cadence`. All in-repo references update:

- `README.md` — clone URL, badge links, issues link, contributing link
- `packages/server/README.md` — badge license link, tool reference deep link
- `packages/server/package.json` — `homepage`, `repository.url`, `bugs.url`
- `CHANGELOG.md` — all `[Unreleased]` / `[X.Y.Z]` URL footer references

The npm package name `@ofrusch/cadence` does **not** change. npm scope is tied to publisher identity, not repo location, and republishing under a different scope is out of scope (see §1).

After this release, the npm package page's "Repository" link will resolve correctly (currently 404s).

---

## 7. Testing

### `install-desktop` (highest risk — writes to a JSON file outside Cadence's own directory)

- Set `CADENCE_DESKTOP_CONFIG_PATH` to a tmpdir path in each test.
- Assertions:
  - First run creates the file with only `mcpServers.cadence`.
  - Second run is a no-op (same file content).
  - Pre-existing `mcpServers.other` entry survives.
  - Malformed JSON → exit 1, file unchanged.
  - Directory doesn't exist → created via `mkdirSync({ recursive: true })`.
- Test file: `test/install_desktop.test.ts`.

### `doctor`

- Each check function is exported and tested independently.
- Mock `fetch` via `vi.spyOn(globalThis, 'fetch')` for the Jira probe — cover success, 401, 403, timeout (via `signal.aborted`).
- Mock `spawnSync` results via injected helper for `gh auth status` and `claude mcp list`.
- Snapshot-test the formatter against synthetic `Section[]` input so output drift is visible.
- Test file: `test/doctor.test.ts`.

### `install.sh`

- Bash. Run manually in a clean Docker container as part of release verification.
- New `Makefile` target: `make verify-install` runs `docker run --rm -v $PWD:/src node:20 bash -c 'cd /src && ./install.sh'` and checks the expected file writes.

---

## 8. Security

- **Curl-pipe-bash:** the standard concerns. Script lives in the repo at the URL it's fetched from — anyone can read it before piping. The README adds a "review first" line; we don't insist. No `sudo`, no privilege escalation, no auto-update.
- **`install-desktop`:** same idempotency markers as the CLAUDE.md snippet injection. Hostile re-runs can only ever produce one `cadence` entry in `mcpServers`. We never read existing entries and re-execute them.
- **`doctor` Jira probe:** sends only the `Authorization: Basic <existing>` header from config, hits a fixed `/rest/api/3/myself` endpoint, prints `OK` or the HTTP status code. Token never appears in output. 3-second `AbortController` timeout.

---

## 9. Rollout

- 0.5.0 is the next release. Single bump from 0.4.1. Includes the GitHub URL fix bundled in.
- New tools and subcommands are pure additions — no breaking changes to existing API shapes or tool contracts.
- Existing users upgrade by re-running the new install script (or just letting `npx -y` pull the new version on the next session). `install-skill` is already idempotent, so re-running it during an upgrade is harmless.
- After publishing 0.5.0:
  ```bash
  rm -rf ~/.npm/_npx       # bust npx cache
  curl -fsSL https://raw.githubusercontent.com/jebbit/cadence/main/install.sh | bash
  ```
- Tag `v0.5.0` after `npm publish` succeeds. README front-page collapses to the one-liner; the existing two-step npx flow stays below as the "manual install" alternative.

---

## 10. Open questions deferred to implementation

- **Windows path handling.** Detecting Claude Desktop on Windows is best-effort because Cadence-on-Windows isn't a tested configuration. The script falls back to printing the manual config-file path and exits cleanly.
- **`doctor` color output.** The example shows `✓` / `✗` glyphs. Whether to colorize with ANSI codes (and detect TTY) is up to the implementation; either choice is fine.
- **Exit codes for `doctor`.** Default: exit 0 even if checks fail (the diagnostic is the value, not the exit code). Optional `--strict` flag could exit non-zero on any `fail` — punt to a follow-up release if anyone asks.

---

## 11. Out of scope (explicit non-goals)

- Auto-update / self-upgrade logic.
- A unified `cadence-mcp uninstall` super-command.
- Browser-based or GUI setup wizard.
- Republishing the npm package under a different scope (`@ofrusch/cadence` stays).
- A standalone CLI for daily use without Claude (separate feature, separate spec).
- Per-project / per-context configuration (separate feature).
