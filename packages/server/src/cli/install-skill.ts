import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

import { claudeSettingsPath, ensureSessionStartHook } from './install-hooks.js';

const BEGIN = '<!-- BEGIN cadence -->';
const END = '<!-- END cadence -->';

/**
 * Slash command files shipped by pre-0.4.1 versions of Cadence, before the
 * `cadence-` prefix convention. Cleaned up on install so upgraders don't end
 * up with both the old and the new commands.
 */
const LEGACY_COMMAND_FILES = ['checkin.md', 'checkoff.md', 'plan-today.md', 'wrap-up.md'];

function bundledSkillRoot(): string {
  // dist/cli/install-skill.js → ../../skill/
  const here = dirname(fileURLToPath(import.meta.url));

  return resolve(here, '..', '..', 'skill');
}

function injectSnippet(targetPath: string, snippetPath: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });

  const snippet = readFileSync(snippetPath, 'utf8');

  if (!existsSync(targetPath)) {
    writeFileSync(targetPath, '\n' + snippet);
    console.log(`Cadence: created ${targetPath} with snippet`);
    return;
  }

  const current = readFileSync(targetPath, 'utf8');

  if (!current.includes(BEGIN)) {
    writeFileSync(targetPath, current + '\n' + snippet);
    console.log(`Cadence: appended snippet to ${targetPath}`);
    return;
  }

  // Replace the block between markers.
  const before = current.slice(0, current.indexOf(BEGIN));
  const afterIdx = current.indexOf(END);
  const after = afterIdx >= 0 ? current.slice(afterIdx + END.length) : '';
  // Snippet already contains its BEGIN/END markers.
  writeFileSync(targetPath, before + snippet + after);

  console.log(`Cadence: refreshed snippet in ${targetPath}`);
}

function removeLegacyCommands(commandsDst: string): void {
  LEGACY_COMMAND_FILES.forEach((name) => {
    const path = join(commandsDst, name);
    if (!existsSync(path)) return;

    rmSync(path);
    console.log(`Cadence: removed legacy /${name.replace(/\.md$/, '')} (renamed to /cadence-${name.replace(/\.md$/, '')})`);
  });
}

function copyCommands(commandsSrc: string, commandsDst: string): void {
  mkdirSync(commandsDst, { recursive: true });

  const files = readdirSync(commandsSrc).filter((f) => f.endsWith('.md'));

  files.forEach((name) => {
    copyFileSync(join(commandsSrc, name), join(commandsDst, name));
    console.log(`Cadence: installed slash command /${name.replace(/\.md$/, '')}`);
  });
}

export function installSkill(): void {
  const root = bundledSkillRoot();

  if (!existsSync(root)) {
    console.error(`Cadence: bundled skill directory missing at ${root}`);
    process.exit(1);
  }

  const claudeHome = join(homedir(), '.claude');

  injectSnippet(join(claudeHome, 'CLAUDE.md'), join(root, 'CADENCE-CLAUDE.md'));

  const cadenceDir = join(claudeHome, 'cadence');
  mkdirSync(cadenceDir, { recursive: true });
  copyFileSync(join(root, 'PROACTIVITY.md'), join(cadenceDir, 'PROACTIVITY.md'));
  console.log(`Cadence: installed PROACTIVITY.md to ${cadenceDir}`);

  const commandsDst = join(claudeHome, 'commands');
  removeLegacyCommands(commandsDst);
  copyCommands(join(root, 'commands'), commandsDst);

  const hookResult = ensureSessionStartHook();

  if (hookResult === 'added') {
    console.log('Cadence: installed SessionStart brief hook into Claude Code settings');
  } else if (hookResult === 'present') {
    console.log('Cadence: SessionStart brief hook already installed');
  } else {
    console.warn(
      `Cadence: could not parse ${claudeSettingsPath()} — add the SessionStart hook manually (see SETUP.md)`,
    );
  }

  console.log('Done. Restart Claude Code / Claude Desktop to pick up the change.');
}
