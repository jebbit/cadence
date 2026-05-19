#!/usr/bin/env node
import { runServer } from './server.js';
import { installSkill } from './cli/install-skill.js';

const HELP = `cadence-mcp — Cadence personal daily planner

Usage:
  cadence-mcp                Run the MCP server over stdio (default).
  cadence-mcp serve          Same as above.
  cadence-mcp install-skill  Install slash commands and inject the
                             proactive-behavior snippet into ~/.claude/CLAUDE.md.
  cadence-mcp help           Show this message.

Environment:
  CADENCE_DB_PATH  Override the SQLite path. Default: ~/.cadence/cadence.db
  CADENCE_TZ       Override the timezone.   Default: system timezone

Registering with Claude Code:
  claude mcp add cadence --scope user -- npx -y @ofrusch/cadence
  npx -y -p @ofrusch/cadence cadence-mcp install-skill
`;

async function dispatch(argv: string[]): Promise<void> {
  const [cmd] = argv;

  switch (cmd) {
    case undefined:
    case 'serve':
      await runServer();
      return;

    case 'install-skill':
      installSkill();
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
