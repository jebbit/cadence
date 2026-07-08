#!/usr/bin/env node
import { runServer } from './server.js';
import { installSkill } from './cli/install-skill.js';
import { installDesktop, uninstallDesktop } from './cli/install-desktop.js';
import { runDoctor } from './cli/doctor.js';
import { runBrief } from './cli/brief.js';

const HELP = `cadence-mcp — Cadence personal daily planner

Usage:
  cadence-mcp                     Run the MCP server over stdio (default).
  cadence-mcp serve               Same as above.
  cadence-mcp install-skill       Install slash commands + inject CLAUDE.md snippet.
  cadence-mcp install-desktop     Register the server in Claude Desktop's config.
  cadence-mcp uninstall-desktop   Remove the Claude Desktop registration.
  cadence-mcp doctor              Print a multi-section health/diagnostic report.
  cadence-mcp brief               Print the session-start brief (used by the SessionStart hook).
  cadence-mcp help                Show this message.

Environment:
  CADENCE_DB_PATH               Override the SQLite path. Default: ~/.cadence/cadence.db
  CADENCE_CONFIG_PATH           Override the integration-credentials file.
  CADENCE_DESKTOP_CONFIG_PATH   Override the Claude Desktop config path (tests).
  CADENCE_TZ                    Override the timezone. Default: system timezone

One-line install:
  curl -fsSL https://raw.githubusercontent.com/jebbit/cadence/main/install.sh | bash
`;

async function dispatch(argv: string[]): Promise<void> {
  const [cmd] = argv;

  switch (cmd) {
    case undefined:
    case 'serve':
      await runServer();
      return;

    case 'brief':
      await runBrief();
      return;

    case 'install-skill':
      installSkill();
      return;

    case 'install-desktop': {
      const result = installDesktop();
      process.exitCode = result.ok ? 0 : 1;
      return;
    }

    case 'uninstall-desktop': {
      const result = uninstallDesktop();
      process.exitCode = result.ok ? 0 : 1;
      return;
    }

    case 'doctor':
      await runDoctor();
      return;

    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      return;

    default:
      console.error(`unknown command: ${cmd}\n\n${HELP}`);
      process.exit(2);
  }
}

dispatch(process.argv.slice(2)).catch((err) => {
  console.error('cadence-mcp failed:', err);
  process.exit(1);
});
