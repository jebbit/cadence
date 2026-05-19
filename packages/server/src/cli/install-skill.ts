import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const BEGIN = '<!-- BEGIN cadence -->';
const END = '<!-- END cadence -->';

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
  copyCommands(join(root, 'commands'), join(claudeHome, 'commands'));

  console.log('Done. Restart Claude Code / Claude Desktop to pick up the change.');
}
